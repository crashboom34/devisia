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
      const servicePrivileges = await db.query<{
        can_read_key: boolean;
        can_read_name: boolean;
        can_insert_key: boolean;
        can_insert_name: boolean;
        can_update_key: boolean;
        can_update_name: boolean;
        can_delete_model: boolean;
        can_read_settings: boolean;
        can_read_policy: boolean;
        can_read_usage: boolean;
        can_read_monthly_limit: boolean;
        can_read_fair_use: boolean;
        can_count_estimates: boolean;
        can_read_estimate_payload: boolean;
        authenticated_can_read_admin_role: boolean;
        can_read_audit_metadata: boolean;
        can_read_audit_payload: boolean;
      }>(`select
          has_column_privilege('service_role', 'ai_models', 'api_key', 'select') as can_read_key,
          has_column_privilege('service_role', 'ai_models', 'display_name', 'select') as can_read_name,
          has_column_privilege('service_role', 'ai_models', 'api_key', 'insert') as can_insert_key,
          has_column_privilege('service_role', 'ai_models', 'display_name', 'insert') as can_insert_name,
          has_column_privilege('service_role', 'ai_models', 'api_key', 'update') as can_update_key,
          has_column_privilege('service_role', 'ai_models', 'display_name', 'update') as can_update_name,
          has_table_privilege('service_role', 'ai_models', 'delete') as can_delete_model,
          has_column_privilege('service_role', 'ai_system_settings', 'default_routing_mode', 'select') as can_read_settings,
          has_table_privilege('service_role', 'plan_ai_policies', 'select') as can_read_policy,
          has_column_privilege('service_role', 'ai_usage_events', 'status', 'select') as can_read_usage,
          has_column_privilege('service_role', 'subscription_tiers', 'max_projects_per_month', 'select') as can_read_monthly_limit,
          has_column_privilege('service_role', 'subscription_tiers', 'fair_use_limit', 'select') as can_read_fair_use,
          has_column_privilege('service_role', 'estimates', 'created_at', 'select') as can_count_estimates,
          has_column_privilege('service_role', 'estimates', 'estimate_data', 'select') as can_read_estimate_payload,
          has_column_privilege('authenticated', 'admin_users', 'role', 'select') as authenticated_can_read_admin_role,
          has_column_privilege('service_role', 'ai_config_audit_log', 'action', 'select') as can_read_audit_metadata,
          has_column_privilege('service_role', 'ai_config_audit_log', 'new_values', 'select') as can_read_audit_payload`);
      expect(servicePrivileges.rows[0]).toEqual({
        can_read_key: false,
        can_read_name: true,
        can_insert_key: false,
        can_insert_name: true,
        can_update_key: false,
        can_update_name: true,
        can_delete_model: false,
        can_read_settings: true,
        can_read_policy: true,
        can_read_usage: true,
        can_read_monthly_limit: true,
        can_read_fair_use: true,
        can_count_estimates: true,
        can_read_estimate_payload: false,
        authenticated_can_read_admin_role: true,
        can_read_audit_metadata: true,
        can_read_audit_payload: false,
      });
      expect((await db.query<{ can_read_name: boolean; can_read_key: boolean }>(`select
        has_column_privilege('anon', 'ai_models', 'display_name', 'select') as can_read_name,
        has_column_privilege('anon', 'ai_models', 'api_key', 'select') as can_read_key`)).rows[0])
        .toEqual({ can_read_name: false, can_read_key: false });

      await db.exec('set role service_role');
      expect((await db.query<{ model_id: string }>(
        "select model_id from ai_models where model_id='gpt-6-luna'",
      )).rows[0]).toEqual({ model_id: 'gpt-6-luna' });
      await db.query(`insert into ai_models(provider,model_id,display_name,is_active,availability)
        values ('openai','gpt-service-discovery-test','Service discovery test',false,'unknown')`);
      await db.query(`update ai_models set display_name='Service discovery updated'
        where model_id='gpt-service-discovery-test'`);
      expect((await db.query<{ count: number }>(`select count(*)::int as count from estimates
        where user_id='00000000-0000-0000-0000-000000000000' and created_at >= date_trunc('month', now())`)).rows[0])
        .toEqual({ count: 0 });
      await expect(db.query("select api_key from ai_models where model_id='gpt-6-luna'"))
        .rejects.toMatchObject({ code: '42501' });
      await expect(db.query(`insert into ai_models(provider,model_id,display_name,api_key)
        values ('openai','gpt-service-secret-insert','Rejected','secret')`))
        .rejects.toMatchObject({ code: '42501' });
      await expect(db.query("update ai_models set api_key='secret' where model_id='gpt-service-discovery-test'"))
        .rejects.toMatchObject({ code: '42501' });
      await db.exec('reset role');

      expect((await db.query("select monthly_limit_usd_micros from ai_budget_limits where scope_type='global'")).rows[0])
        .toEqual({ monthly_limit_usd_micros: 30_000_000 });

      const proTier = (await db.query<{ id: string }>("select id from subscription_tiers where name='pro'")).rows[0].id;
      const seededEligibility = await db.query<{ model_id: string; enabled: boolean }>(
        `select model.model_id, allowed.enabled
         from subscription_tier_ai_models allowed
         join ai_models model on model.id=allowed.model_id
         where allowed.tier_id=$1 and model.model_id in ('gpt-6.2-sol','gpt-6.2-astra')
         order by model.model_id`, [proTier],
      );
      expect(seededEligibility.rows).toEqual([
        { model_id: 'gpt-6.2-astra', enabled: true },
        { model_id: 'gpt-6.2-sol', enabled: true },
      ]);

      const replayAdmin = randomUUID();
      await db.query("insert into auth.users(id,email) values ($1,'replay-admin@example.test')", [replayAdmin]);
      await db.query("insert into admin_users(user_id,role) values ($1,'super_admin')", [replayAdmin]);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [replayAdmin]);
      await db.query("update ai_providers set display_name='OpenAI personnalisé' where key='openai'");
      await db.query(`update ai_models set display_name='Luna personnalisée',
        input_cost_usd_per_million=0.123456 where provider='openai' and model_id='gpt-6-luna'`);
      await db.query(`update subscription_tiers set ai_max_reasoning_effort='low', ai_allow_manual_model=false
        where id=$1`, [proTier]);
      await db.query(`update subscription_tier_ai_models set enabled=false
        where tier_id=$1 and model_id=(select id from ai_models where model_id='gpt-6.2-sol')`, [proTier]);
      await db.query(`delete from subscription_tier_ai_models
        where tier_id=$1 and model_id=(select id from ai_models where model_id='gpt-6.2-astra')`, [proTier]);
      await db.query("delete from feature_entitlements where tier_id=$1 and feature_key='quote_review'", [proTier]);

      await db.exec(migration);

      expect((await db.query("select display_name from ai_providers where key='openai'")).rows[0])
        .toEqual({ display_name: 'OpenAI personnalisé' });
      expect((await db.query(`select display_name,input_cost_usd_per_million
        from ai_models where provider='openai' and model_id='gpt-6-luna'`)).rows[0])
        .toEqual({ display_name: 'Luna personnalisée', input_cost_usd_per_million: '0.123456' });
      expect((await db.query(`select ai_max_reasoning_effort,ai_allow_manual_model
        from subscription_tiers where id=$1`, [proTier])).rows[0])
        .toEqual({ ai_max_reasoning_effort: 'low', ai_allow_manual_model: false });
      expect((await db.query<{ model_id: string; enabled: boolean }>(
        `select model.model_id, allowed.enabled
         from subscription_tier_ai_models allowed
         join ai_models model on model.id=allowed.model_id
         where allowed.tier_id=$1 and model.model_id in ('gpt-6.2-sol','gpt-6.2-astra')
         order by model.model_id`, [proTier],
      )).rows).toEqual([{ model_id: 'gpt-6.2-sol', enabled: false }]);
      expect((await db.query("select count(*)::int as count from feature_entitlements where tier_id=$1 and feature_key='quote_review'", [proTier])).rows[0])
        .toEqual({ count: 0 });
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
      expect(initial).toMatchObject({
        monthly_request_held: 0,
        monthly_request_finalized: 0,
        monthly_token_estimated_held: 0,
        monthly_token_actual_used: 0,
        monthly_estimated_hold_cost_usd_micros: 0,
        monthly_actual_cost_usd_micros: 0,
      });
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
      const reserve = (requestId: string, estimatedCostMicros = 60) => db.query<{ result: Record<string, unknown> }>(
        `select reserve_ai_budget($1,$2,$3,$4,'quote_generation',$5,$6,100,null,300) as result`,
        [requestId, organization, member, tier, model, estimatedCostMicros],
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
      await db.query(`update ai_budget_limits
        set monthly_limit_usd_micros=1000000, per_request_limit_usd_micros=null
        where scope_type='global'`);
      const scopeCases = ['global', 'organization', 'tier', 'user'] as const;
      for (const scope of scopeCases) {
        await db.exec('reset role');
        await db.query("update ai_budget_limits set enabled=false where scope_type<>'global'");
        if (scope === 'global') {
          await db.query("update ai_budget_limits set per_request_limit_usd_micros=100 where scope_type='global'");
        } else {
          await db.query("update ai_budget_limits set per_request_limit_usd_micros=null where scope_type='global'");
          const scopeColumn = scope === 'organization' ? 'organization_id' : scope === 'tier' ? 'tier_id' : 'user_id';
          const scopeId = scope === 'organization' ? organization : scope === 'tier' ? tier : member;
          await db.query(`insert into ai_budget_limits(
              scope_type,${scopeColumn},monthly_limit_usd_micros,per_request_limit_usd_micros,enabled
            ) values ($1,$2,1000000,100,true)
            on conflict (${scopeColumn}) where scope_type='${scope}' do update
              set per_request_limit_usd_micros=excluded.per_request_limit_usd_micros, enabled=true`,
          [scope, scopeId]);
        }

        await db.exec('set role service_role');
        const logicalRoot = randomUUID();
        const priorAttempt = (await reserve(`${logicalRoot}:classification:0`, 60)).rows[0].result;
        expect(priorAttempt).toMatchObject({ allowed: true, idempotent: false });
        if (scope === 'global') {
          const deniedWithHold = (await reserve(`${logicalRoot}:classification:1`, 50)).rows[0].result;
          expect(deniedWithHold).toMatchObject({
            allowed: false,
            code: 'AI_REQUEST_CAP',
            scope,
            logical_request_liability_usd_micros: 60,
          });
          await db.query("select release_ai_budget($1,'test cleanup')", [priorAttempt.reservation_id]);
        } else {
          await db.query(
            `select finalize_ai_usage($1,'error','openai',$2,20,10,5,3,55,120,'provider_error',null,'automatic')`,
            [priorAttempt.reservation_id, `provider-${scope}`],
          );
          const deniedAfterCharge = (await reserve(`${logicalRoot}:classification:1`, 50)).rows[0].result;
          expect(deniedAfterCharge).toMatchObject({
            allowed: false,
            code: 'AI_REQUEST_CAP',
            scope,
            logical_request_liability_usd_micros: 55,
          });
        }
      }
      await db.exec('reset role');
      expect((await db.query('select count(*)::int as count, max(total_tokens)::int as total_tokens from ai_usage_events')).rows[0])
        .toEqual({ count: 4, total_tokens: 30 });
    } finally {
      await db.close();
    }
  }, 30_000);

  it('requires a super-admin evidence trail to reconcile stale reservations', async () => {
    const db = new PGlite();
    const owner = randomUUID();
    const member = randomUUID();
    const ordinaryAdmin = randomUUID();
    const superAdmin = randomUUID();
    const organization = randomUUID();
    try {
      await db.exec(prerequisites);
      await db.exec(migration);
      await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4),($5,$6),($7,$8)', [
        owner, 'owner@example.test', member, 'member@example.test',
        ordinaryAdmin, 'admin@example.test', superAdmin, 'super@example.test',
      ]);
      await db.query("insert into admin_users(user_id,role) values ($1,'admin'),($2,'super_admin')", [ordinaryAdmin, superAdmin]);
      await db.query("insert into organizations(id,name,owner_user_id) values ($1,'Entreprise test',$2)", [organization, owner]);
      await db.query("insert into organization_members(organization_id,user_id,role) values ($1,$2,'owner'),($1,$3,'member')",
        [organization, owner, member]);
      const tier = (await db.query<{ id: string }>("select id from subscription_tiers where name='pro'")).rows[0].id;
      const model = (await db.query<{ id: string }>("select id from ai_models where model_id='gpt-6.2-sol'")).rows[0].id;
      const staleRelease = randomUUID();
      const staleObserved = randomUUID();
      const staleUnknown = randomUUID();
      const currentReservation = randomUUID();
      for (const [id, requestId, expires] of [
        [staleRelease, `request-${randomUUID()}`, "now() - interval '1 minute'"],
        [staleObserved, `request-${randomUUID()}`, "now() - interval '1 minute'"],
        [staleUnknown, `request-${randomUUID()}`, "now() - interval '1 minute'"],
        [currentReservation, `request-${randomUUID()}`, "now() + interval '1 minute'"],
      ] as const) {
        await db.query(`insert into ai_budget_reservations(
          id,request_id,organization_id,user_id,tier_id,feature_key,model_id,
          estimated_cost_usd_micros,estimated_tokens,period_start,expires_at
        ) values ($1,$2,$3,$4,$5,'quote_generation',$6,60,100,date_trunc('month',now())::date,${expires})`,
        [id, requestId, organization, member, tier, model]);
      }

      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [ordinaryAdmin]);
      await db.exec('set role authenticated');
      await expect(db.query(
        "select admin_reconcile_stale_ai_reservation($1,'confirmed_not_dispatched','ticket/QA-100')",
        [staleRelease],
      )).rejects.toMatchObject({ code: '42501' });

      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [superAdmin]);
      await db.exec('set role authenticated');
      await expect(db.query(
        "select admin_reconcile_stale_ai_reservation($1,'confirmed_not_dispatched','ticket/QA-101')",
        [currentReservation],
      )).rejects.toMatchObject({ code: '55000' });
      await expect(db.query(
        "select admin_reconcile_stale_ai_reservation($1,'unresolved','ticket/QA-102')",
        [staleUnknown],
      )).rejects.toMatchObject({ code: '22023' });

      const released = (await db.query<{ result: Record<string, unknown> }>(
        "select admin_reconcile_stale_ai_reservation($1,'confirmed_not_dispatched','ticket/QA-103') as result",
        [staleRelease],
      )).rows[0].result;
      expect(released).toMatchObject({ terminal_status: 'released', idempotent: false, usage_event_id: null });
      const replay = (await db.query<{ result: Record<string, unknown> }>(
        "select admin_reconcile_stale_ai_reservation($1,'confirmed_not_dispatched','ticket/QA-103') as result",
        [staleRelease],
      )).rows[0].result;
      expect(replay).toMatchObject({ reconciliation_id: released.reconciliation_id, terminal_status: 'released', idempotent: true });
      await expect(db.query(
        "select admin_reconcile_stale_ai_reservation($1,'confirmed_not_dispatched','ticket/CHANGED')",
        [staleRelease],
      )).rejects.toMatchObject({ code: '23505' });

      const observed = (await db.query<{ result: Record<string, unknown> }>(
        `select admin_reconcile_stale_ai_reservation(
          $1,'confirmed_observed','receipt/QA-200','error','economic',20,10,5,3,55
        ) as result`, [staleObserved],
      )).rows[0].result;
      expect(observed).toMatchObject({ terminal_status: 'finalized', idempotent: false });

      await db.exec('reset role');
      expect((await db.query('select id,status,actual_tokens,actual_cost_usd_micros from ai_budget_reservations where id=any($1::uuid[]) order by id',
        [[staleRelease, staleObserved]])).rows).toEqual(expect.arrayContaining([
          expect.objectContaining({ id: staleRelease, status: 'released', actual_tokens: 0, actual_cost_usd_micros: 0 }),
          expect.objectContaining({ id: staleObserved, status: 'finalized', actual_tokens: 30, actual_cost_usd_micros: 55 }),
        ]));
      expect((await db.query('select status from ai_budget_reservations where id=$1', [staleUnknown])).rows[0])
        .toEqual({ status: 'reserved' });
      expect((await db.query('select status,total_tokens,error_code from ai_usage_events where reservation_id=$1', [staleObserved])).rows[0])
        .toEqual({ status: 'error', total_tokens: 30, error_code: 'operator_reconciled' });
      expect((await db.query('select count(*)::int as count from ai_budget_reconciliations')).rows[0]).toEqual({ count: 2 });
    } finally {
      await db.close();
    }
  }, 30_000);
});
