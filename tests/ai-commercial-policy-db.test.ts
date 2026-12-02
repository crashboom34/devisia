import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

const prerequisites = readFileSync('tests/fixtures/ai-control-center-prerequisites.sql', 'utf8');
const controlCenter = readFileSync('supabase/migrations/20261201120000_ai_control_center.sql', 'utf8');
const commercialPolicy = readFileSync('supabase/migrations/20261202120000_ai_commercial_policy.sql', 'utf8');

describe('commercial AI policy migration', () => {
  it('seeds the owner matrix once and keeps Astra outside every commercial tier', async () => {
    const db = new PGlite();
    try {
      await db.exec(prerequisites);
      await db.exec(controlCenter);
      const disabledPolicy = (await db.query<{ id: string }>(`
        insert into plan_ai_policies (
          tier_id,task_type,complexity_min,complexity_max,primary_model_id,
          reasoning_effort,max_output_tokens,priority,enabled,routing_mode
        )
        select tier.id,'quote_generation',1,3,model.id,'low',6000,10,false,'performance'
        from subscription_tiers tier cross join ai_models model
        where tier.name='starter' and model.model_id='gpt-6-luna'
        returning id`)).rows[0].id;
      await db.exec(`
        alter table subscription_tiers disable trigger protect_subscription_tier_ai_fields;
        update subscription_tiers set ai_max_reasoning_effort='none' where name='pro';
        alter table subscription_tiers enable trigger protect_subscription_tier_ai_fields;
        insert into plan_ai_policies (
          tier_id,task_type,complexity_min,complexity_max,primary_model_id,
          reasoning_effort,max_output_tokens,priority,enabled,routing_mode
        )
        select tier.id,'quote_generation',1,3,model.id,'minimal',6000,10,true,'economic'
        from subscription_tiers tier cross join ai_models model
        where tier.name='pro' and model.model_id='gpt-6-luna';
      `);
      await db.exec(commercialPolicy);

      const allowed = await db.query<{ tier: string; models: string[] }>(`
        select tier.name as tier, array_agg(model.model_id order by model.model_id) as models
        from subscription_tiers tier
        join subscription_tier_ai_models allowed on allowed.tier_id=tier.id and allowed.enabled
        join ai_models model on model.id=allowed.model_id
        where tier.name in ('starter','business','pro')
        group by tier.name
        order by tier.name`);
      expect(allowed.rows).toEqual([
        { tier: 'business', models: ['gpt-6.1-terra'] },
        { tier: 'pro', models: ['gpt-6.2-sol'] },
        { tier: 'starter', models: ['gpt-6-luna'] },
      ]);

      const tiers = await db.query<{
        name: string;
        default_model: string;
        premium_model: string | null;
        manual: boolean;
      }>(`select tier.name, model.model_id as default_model,
          premium.model_id as premium_model, tier.ai_allow_manual_model as manual
        from subscription_tiers tier
        join ai_models model on model.id=tier.ai_model_id
        left join ai_models premium on premium.id=tier.ai_premium_model_id
        where tier.name in ('starter','business','pro')
        order by tier.name`);
      expect(tiers.rows).toEqual([
        { name: 'business', default_model: 'gpt-6.1-terra', premium_model: null, manual: true },
        { name: 'pro', default_model: 'gpt-6.2-sol', premium_model: null, manual: false },
        { name: 'starter', default_model: 'gpt-6-luna', premium_model: null, manual: false },
      ]);

      const invalidPolicies = await db.query<{ count: number }>(`
        select count(*)::int as count
        from plan_ai_policies policy
        join subscription_tiers tier on tier.id=policy.tier_id
        join ai_models primary_model on primary_model.id=policy.primary_model_id
        left join ai_models fallback_model on fallback_model.id=policy.fallback_model_id
        where tier.name in ('starter','business','pro') and (
          primary_model.model_id <> case tier.name
            when 'starter' then 'gpt-6-luna'
            when 'business' then 'gpt-6.1-terra'
            when 'pro' then 'gpt-6.2-sol'
          end
          or fallback_model.id is not null
        )`);
      expect(invalidPolicies.rows[0]).toEqual({ count: 0 });
      expect((await db.query<{ count: number }>(`
        select count(*)::int as count
        from subscription_tier_ai_models allowed
        join ai_models model on model.id=allowed.model_id
        where allowed.enabled and model.model_id='gpt-6.2-astra'`)).rows[0]).toEqual({ count: 0 });
      expect((await db.query<{ count: number }>(`
        select count(*)::int as count from private.ai_control_center_seed_versions
        where version='20261202120000'`)).rows[0]).toEqual({ count: 1 });
      expect((await db.query<{ enabled: boolean; routing_mode: string }>(`
        select enabled,routing_mode from plan_ai_policies where id=$1`, [disabledPolicy])).rows[0])
        .toEqual({ enabled: false, routing_mode: 'performance' });
      expect((await db.query<{ effort: string }>(`
        select ai_max_reasoning_effort as effort from subscription_tiers where name='pro'`)).rows[0])
        .toEqual({ effort: 'low' });
      expect((await db.query<{ effort: string; routing_mode: string }>(`
        select policy.reasoning_effort as effort,policy.routing_mode
        from plan_ai_policies policy
        join subscription_tiers tier on tier.id=policy.tier_id
        where tier.name='pro' and policy.task_type='quote_generation'`)).rows[0])
        .toEqual({ effort: 'low', routing_mode: 'economic' });

      // The budget RPC is the final server-side gate for direct Edge calls.
      const owner = randomUUID();
      const organization = randomUUID();
      const pro = (await db.query<{ id: string }>(
        "select id from subscription_tiers where name='pro'",
      )).rows[0].id;
      const luna = (await db.query<{ id: string }>(
        "select id from ai_models where model_id='gpt-6-luna'",
      )).rows[0].id;
      const sol = (await db.query<{ id: string }>(
        "select id from ai_models where model_id='gpt-6.2-sol'",
      )).rows[0].id;
      await db.query('insert into auth.users(id,email) values ($1,$2)', [owner, 'pro-owner@example.test']);
      await db.query("insert into organizations(id,name,owner_user_id) values ($1,'Pro test',$2)", [organization, owner]);
      await db.query("insert into organization_members(organization_id,user_id,role) values ($1,$2,'owner')", [organization, owner]);
      await db.query("insert into user_subscriptions(user_id,tier_id,status) values ($1,$2,'active')", [owner, pro]);
      await db.query("update ai_models set availability='available',is_active=true where id=any($1::uuid[])", [[luna, sol]]);
      await db.exec('set role service_role');
      const reserve = async (model: string) => (await db.query<{ result: Record<string, unknown> }>(
        "select reserve_ai_budget($1,$2,$3,$4,'quote_generation',$5,100,100,null,300) as result",
        [`request-${randomUUID()}`, organization, owner, pro, model],
      )).rows[0].result;
      expect(await reserve(luna)).toMatchObject({ allowed: false, code: 'AI_MODEL_NOT_ENTITLED' });
      expect(await reserve(sol)).toMatchObject({ allowed: true, idempotent: false });
      await db.exec('reset role');
    } finally {
      await db.close();
    }
  }, 30_000);

  it('rejects a policy outside the tier allowlist and preserves later admin changes on replay', async () => {
    const db = new PGlite();
    try {
      await db.exec(prerequisites);
      await db.exec(controlCenter);
      await db.exec(commercialPolicy);

      const proPolicy = (await db.query<{ id: string }>(`
        select policy.id
        from plan_ai_policies policy
        join subscription_tiers tier on tier.id=policy.tier_id
        where tier.name='pro' and policy.enabled limit 1`)).rows[0].id;
      const terra = (await db.query<{ id: string }>(`
        select id from ai_models where provider='openai' and model_id='gpt-6.1-terra'`)).rows[0].id;
      await expect(db.query(
        'update plan_ai_policies set fallback_model_id=$1 where id=$2',
        [terra, proPolicy],
      )).rejects.toMatchObject({ code: '23514' });

      const business = (await db.query<{ id: string }>(`
        select id from subscription_tiers where name='business'`)).rows[0].id;
      const sol = (await db.query<{ id: string }>(`
        select id from ai_models where provider='openai' and model_id='gpt-6.2-sol'`)).rows[0].id;
      const admin = randomUUID();
      await db.query("insert into auth.users(id,email) values ($1,'commercial-admin@example.test')", [admin]);
      await db.query("insert into admin_users(user_id,role) values ($1,'super_admin')", [admin]);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [admin]);
      await db.query(`insert into subscription_tier_ai_models(tier_id,model_id,is_premium,enabled)
        values ($1,$2,true,true)
        on conflict (tier_id,model_id) do update set enabled=true,is_premium=true`, [business, sol]);
      await db.query(`update subscription_tiers set ai_model_id=$1,ai_premium_model_id=$1,
        ai_allow_manual_model=true where id=$2`, [sol, business]);
      await db.query(`update plan_ai_policies set primary_model_id=$1,fallback_model_id=null
        where tier_id=$2`, [sol, business]);

      await db.exec(commercialPolicy);

      expect((await db.query<{ model_id: string }>(`
        select model.model_id
        from subscription_tiers tier join ai_models model on model.id=tier.ai_model_id
        where tier.id=$1`, [business])).rows[0]).toEqual({ model_id: 'gpt-6.2-sol' });
      expect((await db.query<{ count: number }>(`
        select count(*)::int as count from plan_ai_policies
        where tier_id=$1 and primary_model_id=$2 and fallback_model_id is null`,
        [business, sol])).rows[0].count).toBeGreaterThan(0);
      expect((await db.query<{ count: number }>(`
        select count(*)::int as count from private.ai_control_center_seed_versions
        where version='20261202120000'`)).rows[0]).toEqual({ count: 1 });
    } finally {
      await db.close();
    }
  }, 30_000);

  it('fails closed when a required commercial tier is absent', async () => {
    const db = new PGlite();
    try {
      await db.exec(prerequisites);
      await db.exec(controlCenter);
      await db.query("update subscription_tiers set name='business-missing' where name='business'");
      await expect(db.exec(commercialPolicy)).rejects.toMatchObject({ code: 'P0002' });
      expect((await db.query<{ count: number }>(`
        select count(*)::int as count from private.ai_control_center_seed_versions
        where version='20261202120000'`)).rows[0]).toEqual({ count: 0 });
      expect((await db.query<{ enabled: string }>(`
        select tgenabled as enabled from pg_trigger
        where tgname='protect_subscription_tier_ai_fields'`)).rows[0]).toEqual({ enabled: 'O' });
    } finally {
      await db.close();
    }
  }, 30_000);

  it('adds optional Business Sol through the super-admin RPC and rolls the change back atomically', async () => {
    const db = new PGlite();
    try {
      await db.exec(prerequisites);
      await db.exec(controlCenter);
      await db.exec(commercialPolicy);
      const business = (await db.query<{ id: string }>(
        "select id from subscription_tiers where name='business'",
      )).rows[0].id;
      const terra = (await db.query<{ id: string }>(
        "select id from ai_models where model_id='gpt-6.1-terra'",
      )).rows[0].id;
      const sol = (await db.query<{ id: string }>(
        "select id from ai_models where model_id='gpt-6.2-sol'",
      )).rows[0].id;
      const superAdmin = randomUUID();
      const regularUser = randomUUID();
      await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4)', [
        superAdmin, 'rpc-admin@example.test', regularUser, 'rpc-user@example.test',
      ]);
      await db.query("insert into admin_users(user_id,role) values ($1,'super_admin')", [superAdmin]);
      await db.query("update ai_models set availability='available',is_active=true where id=any($1::uuid[])", [[terra, sol]]);

      const updateEntitlements = () => db.query(`select admin_update_tier_ai_entitlements(
        $1,$2,$3,$4::uuid[],'high',1000,1000000,5000000,true
      )`, [business, terra, sol, [terra, sol]]);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [regularUser]);
      await expect(updateEntitlements()).rejects.toMatchObject({ code: '42501' });

      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [superAdmin]);
      await db.exec('begin');
      await updateEntitlements();
      expect((await db.query<{ models: string[] }>(`
        select array_agg(model.model_id order by model.model_id) as models
        from subscription_tier_ai_models allowed
        join ai_models model on model.id=allowed.model_id
        where allowed.tier_id=$1 and allowed.enabled`, [business])).rows[0].models)
        .toEqual(['gpt-6.1-terra', 'gpt-6.2-sol']);
      await db.exec('rollback');

      expect((await db.query<{ models: string[] }>(`
        select array_agg(model.model_id order by model.model_id) as models
        from subscription_tier_ai_models allowed
        join ai_models model on model.id=allowed.model_id
        where allowed.tier_id=$1 and allowed.enabled`, [business])).rows[0].models)
        .toEqual(['gpt-6.1-terra']);
    } finally {
      await db.close();
    }
  }, 30_000);
});
