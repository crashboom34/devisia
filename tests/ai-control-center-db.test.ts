import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const prerequisites = readFileSync('tests/fixtures/ai-control-center-prerequisites.sql', 'utf8');
const migration = readFileSync('supabase/migrations/20261201120000_ai_control_center.sql', 'utf8');

describe('AI Control Center database contracts', () => {
  it('installs an additive registry without exposing the legacy key column', async () => {
    const db = new PGlite();
    try {
      await db.exec(prerequisites);
      await db.exec(migration);
      const models = await db.query<{
        model_id: string;
        input_cost_usd_per_million: string;
        cached_input_cost_usd_per_million: string;
        output_cost_usd_per_million: string;
        is_active: boolean;
        availability: string;
      }>(`select model_id, input_cost_usd_per_million, cached_input_cost_usd_per_million,
          output_cost_usd_per_million, is_active, availability
        from ai_models where provider = 'openai' order by input_cost_usd_per_million`);
      expect(models.rows).toEqual([
        { model_id: 'gpt-6-luna', input_cost_usd_per_million: '0.100000', cached_input_cost_usd_per_million: '0.010000', output_cost_usd_per_million: '0.500000', is_active: false, availability: 'unknown' },
        { model_id: 'gpt-6.1-terra', input_cost_usd_per_million: '1.000000', cached_input_cost_usd_per_million: '0.050000', output_cost_usd_per_million: '5.000000', is_active: false, availability: 'unknown' },
        { model_id: 'gpt-6.2-sol', input_cost_usd_per_million: '2.000000', cached_input_cost_usd_per_million: '0.100000', output_cost_usd_per_million: '10.000000', is_active: false, availability: 'unknown' },
        { model_id: 'gpt-6.2-astra', input_cost_usd_per_million: '8.000000', cached_input_cost_usd_per_million: '0.400000', output_cost_usd_per_million: '40.000000', is_active: false, availability: 'unknown' },
      ]);
      const privileges = await db.query<{ can_read_key: boolean; can_read_name: boolean }>(
        `select has_column_privilege('authenticated', 'ai_models', 'api_key', 'select') as can_read_key,
                has_column_privilege('authenticated', 'ai_models', 'display_name', 'select') as can_read_name`,
      );
      expect(privileges.rows[0]).toEqual({ can_read_key: false, can_read_name: true });
      expect((await db.query("select monthly_limit_usd_micros from ai_budget_limits where scope_type='global'")).rows[0])
        .toEqual({ monthly_limit_usd_micros: 30_000_000 });
    } finally {
      await db.close();
    }
  }, 30_000);

  it('enforces tenant preferences, idempotency, budget caps and usage reconciliation', async () => {
    const db = new PGlite();
    const owner = randomUUID();
    const member = randomUUID();
    const outsider = randomUUID();
    const organization = randomUUID();
    const project = randomUUID();
    try {
      await db.exec(prerequisites);
      await db.exec(migration);
      await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4),($5,$6)',
        [owner, 'owner@example.test', member, 'member@example.test', outsider, 'outsider@example.test']);
      await db.query("insert into organizations(id,name,owner_user_id) values ($1,'Entreprise test',$2)", [organization, owner]);
      await db.query("insert into organization_members(organization_id,user_id,role) values ($1,$2,'owner'),($1,$3,'member')",
        [organization, owner, member]);
      await db.query('insert into projects(id,organization_id) values ($1,$2)', [project, organization]);
      await db.query("insert into estimates(project_id,organization_id,model_used,quote_title) values ($1,$2,'gpt-6.2-sol','Test')",
        [project, organization]);
      const tier = (await db.query<{ id: string }>("select id from subscription_tiers where name='pro'")).rows[0].id;
      await db.query("insert into user_subscriptions(user_id,tier_id,status) values ($1,$2,'active')", [owner, tier]);
      const model = (await db.query<{ id: string }>("select id from ai_models where model_id='gpt-6.2-sol'")).rows[0].id;
      await db.query("update ai_models set availability='available', is_active=true where id=$1", [model]);

      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [member]);
      await db.exec('set role authenticated');
      const initial = (await db.query<{ settings: Record<string, unknown> }>(
        'select get_ai_client_settings($1) as settings', [organization],
      )).rows[0].settings;
      expect(initial).toMatchObject({ allow_manual_model: true, preferred_profile: 'automatic', monthly_request_used: 0 });
      const saved = (await db.query<{ settings: Record<string, unknown> }>(
        "select set_ai_client_preferences($1,'economy',null,'balanced') as settings", [organization],
      )).rows[0].settings;
      expect(saved).toMatchObject({ preferred_mode: 'economic', preferred_profile: 'balanced' });
      const estimates = (await db.query<{ rows: Array<Record<string, unknown>> }>(
        'select get_project_estimates_for_client($1) as rows', [project],
      )).rows[0].rows;
      expect(estimates).toHaveLength(1);
      expect(estimates[0]).toMatchObject({ quote_title: 'Test', model_used: null });
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [outsider]);
      await expect(db.query('select get_ai_client_settings($1)', [organization])).rejects.toMatchObject({ code: '42501' });
      await expect(db.query('select get_project_estimates_for_client($1)', [project])).rejects.toMatchObject({ code: '42501' });

      await db.exec('reset role');
      await db.query("update ai_budget_limits set monthly_limit_usd_micros=100 where scope_type='global'");
      await db.exec('set role service_role');
      const reserve = (requestId: string) => db.query<{ result: Record<string, unknown> }>(
        `select reserve_ai_budget($1,$2,$3,$4,'quote_generation',$5,60,100,null,300) as result`,
        [requestId, organization, member, tier, model],
      );
      const firstId = `request-${randomUUID()}`;
      const secondId = `request-${randomUUID()}`;
      const [first, second] = await Promise.all([reserve(firstId), reserve(secondId)]);
      const results = [first.rows[0].result, second.rows[0].result];
      expect(results.filter(result => result.allowed)).toHaveLength(1);
      expect(results.filter(result => !result.allowed)[0]).toMatchObject({ code: 'AI_MONTHLY_BUDGET', scope: 'global' });
      const accepted = results.find(result => result.allowed)!;
      const duplicate = await reserve(String(accepted.request_id));
      expect(duplicate.rows[0].result).toMatchObject({ allowed: true, idempotent: true, reservation_id: accepted.reservation_id });
      const event = await db.query<{ id: string }>(
        `select finalize_ai_usage($1,'success','openai','provider-request',20,10,5,3,55,120,null,null,'economic') as id`,
        [accepted.reservation_id],
      );
      const repeated = await db.query<{ id: string }>(
        `select finalize_ai_usage($1,'success','openai','provider-request',20,10,5,3,55,120,null,null,'economic') as id`,
        [accepted.reservation_id],
      );
      expect(repeated.rows[0].id).toBe(event.rows[0].id);
      await db.exec('reset role');
      expect((await db.query('select count(*)::int as count, max(total_tokens)::int as total_tokens from ai_usage_events')).rows[0])
        .toEqual({ count: 1, total_tokens: 30 });
    } finally {
      await db.close();
    }
  }, 30_000);
});
