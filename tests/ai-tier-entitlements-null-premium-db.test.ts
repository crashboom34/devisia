import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const baseSchema = readFileSync('tests/fixtures/ai-control-center-prerequisites.sql', 'utf8');
const controlCenter = readFileSync('supabase/migrations/20261201120000_ai_control_center.sql', 'utf8');
const commercialPolicy = readFileSync('supabase/migrations/20261202120000_ai_commercial_policy.sql', 'utf8');
const nullPremiumFix = readFileSync(
  'supabase/migrations/20261202130000_ai_tier_entitlements_null_premium.sql',
  'utf8',
);

describe('admin tier entitlements null premium correction', () => {
  it('reproduces 23502 before the correction and accepts null after it for every commercial tier', async () => {
    const db = new PGlite();
    try {
      await db.exec(baseSchema);
      await db.exec(controlCenter);
      await db.exec(commercialPolicy);
      const admin = randomUUID();
      await db.query('insert into auth.users(id,email) values ($1,$2)', [admin, 'null-premium@example.test']);
      await db.query("insert into admin_users(user_id,role) values ($1,'super_admin')", [admin]);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [admin]);
      await db.exec("update ai_models set availability='available',is_active=true where provider='openai'");

      const tiers = (await db.query<{ tier_id: string; name: string; model_id: string }>(`
        select tier.id as tier_id,tier.name,model.id as model_id
        from subscription_tiers tier join ai_models model on model.id=tier.ai_model_id
        where tier.name in ('starter','business','pro') order by tier.name
      `)).rows;
      const updateTier = (tierId: string, modelId: string) => db.query(`
        select admin_update_tier_ai_entitlements(
          $1,$2,null,array[$2]::uuid[],'low',1000,1000000,5000000,true
        )
      `, [tierId, modelId]);

      const business = tiers.find((tier) => tier.name === 'business')!;
      await expect(updateTier(business.tier_id, business.model_id)).rejects.toMatchObject({ code: '23502' });

      await db.exec(nullPremiumFix);
      for (const tier of tiers) {
        await updateTier(tier.tier_id, tier.model_id);
      }

      expect((await db.query<{
        name: string;
        premium_model: string | null;
        premium_rows: number;
      }>(`
        select tier.name, premium.model_id as premium_model,
          count(*) filter (where allowed.is_premium)::int as premium_rows
        from subscription_tiers tier
        left join ai_models premium on premium.id=tier.ai_premium_model_id
        join subscription_tier_ai_models allowed on allowed.tier_id=tier.id and allowed.enabled
        where tier.name in ('starter','business','pro')
        group by tier.name,premium.model_id order by tier.name
      `)).rows).toEqual([
        { name: 'business', premium_model: null, premium_rows: 0 },
        { name: 'pro', premium_model: null, premium_rows: 0 },
        { name: 'starter', premium_model: null, premium_rows: 0 },
      ]);
    } finally {
      await db.close();
    }
  }, 30_000);

  it('is transactionally reversible without changing the commercial baseline', async () => {
    const db = new PGlite();
    try {
      await db.exec(baseSchema);
      await db.exec(controlCenter);
      await db.exec(commercialPolicy);
      await db.exec(nullPremiumFix);
      const admin = randomUUID();
      await db.query('insert into auth.users(id,email) values ($1,$2)', [admin, 'rollback-premium@example.test']);
      await db.query("insert into admin_users(user_id,role) values ($1,'super_admin')", [admin]);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [admin]);
      await db.exec("update ai_models set availability='available',is_active=true where provider='openai'");
      const business = (await db.query<{ tier_id: string; terra: string; sol: string }>(`
        select tier.id as tier_id,
          max(model.id::text) filter(where model.model_id='gpt-6.1-terra') as terra,
          max(model.id::text) filter(where model.model_id='gpt-6.2-sol') as sol
        from subscription_tiers tier cross join ai_models model
        where tier.name='business' and model.model_id in ('gpt-6.1-terra','gpt-6.2-sol')
        group by tier.id
      `)).rows[0];

      await db.exec('begin');
      await db.query(`select admin_update_tier_ai_entitlements(
        $1,$2,null,$3::uuid[],'high',1000,1000000,5000000,true
      )`, [business.tier_id, business.terra, [business.terra, business.sol]]);
      expect((await db.query<{ count: number }>(`
        select count(*)::int as count from subscription_tier_ai_models
        where tier_id=$1 and enabled`, [business.tier_id])).rows[0]).toEqual({ count: 2 });
      await db.exec('rollback');

      expect((await db.query<{ models: string[] }>(`
        select array_agg(model.model_id order by model.model_id) as models
        from subscription_tier_ai_models allowed join ai_models model on model.id=allowed.model_id
        where allowed.tier_id=$1 and allowed.enabled`, [business.tier_id])).rows[0])
        .toEqual({ models: ['gpt-6.1-terra'] });
    } finally {
      await db.close();
    }
  }, 30_000);
});
