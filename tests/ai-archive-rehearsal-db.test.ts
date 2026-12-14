import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const prerequisites = readFileSync('tests/fixtures/ai-control-center-prerequisites.sql', 'utf8');
const controlCenter = readFileSync('supabase/migrations/20261201120000_ai_control_center.sql', 'utf8');
const catalog = readFileSync('supabase/migrations/20261214080000_ai_model_catalog_categories.sql', 'utf8');
const catalogSync = readFileSync('supabase/functions/admin-ai-control/index.ts', 'utf8');

const ARCHIVE_CANDIDATES = [
  'mistralai/mistral-large-2',
  'openai/gpt-4.1',
  'openai/gpt-4.1-mini',
  'openai/gpt-5.6-luna',
  'openai/gpt-5.6-sol',
  'openai/gpt-5.6-terra',
] as const;

const archiveCandidateValues = ARCHIVE_CANDIDATES
  .map((modelId) => `('openrouter','${modelId}')`)
  .join(',');

const candidateCte = `candidate(provider, model_id) as (values ${archiveCandidateValues})`;

const legacyDependencyTables = `
  create table if not exists user_preferences (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null,
    preferred_model_id uuid references ai_models(id)
  );
  create table if not exists api_keys (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null,
    provider text not null,
    model_id text,
    is_active boolean not null default true
  );
`;

async function activeDependencyCount(db: PGlite): Promise<number> {
  const result = await db.query<{ count: number }>(`
    with ${candidateCte}, candidate_models as (
      select model.id
      from ai_models model
      join candidate on candidate.provider=model.provider and candidate.model_id=model.model_id
    ), dependencies as (
      select allowed.model_id
      from subscription_tier_ai_models allowed
      join candidate_models candidate on candidate.id=allowed.model_id
      where allowed.enabled
      union all
      select policy.primary_model_id
      from plan_ai_policies policy
      join candidate_models candidate on candidate.id=policy.primary_model_id
      where policy.enabled
      union all
      select policy.fallback_model_id
      from plan_ai_policies policy
      join candidate_models candidate on candidate.id=policy.fallback_model_id
      where policy.enabled
      union all
      select tier.ai_model_id
      from subscription_tiers tier
      join candidate_models candidate on candidate.id=tier.ai_model_id
      where tier.is_active
      union all
      select tier.ai_premium_model_id
      from subscription_tiers tier
      join candidate_models candidate on candidate.id=tier.ai_premium_model_id
      where tier.is_active
      union all
      select preference.preferred_model_id
      from ai_user_preferences preference
      join candidate_models candidate on candidate.id=preference.preferred_model_id
      union all
      select preference.preferred_model_id
      from user_preferences preference
      join candidate_models candidate on candidate.id=preference.preferred_model_id
      union all
      select model.id
      from ai_models model
      join candidate_models candidate on candidate.id=model.id
      where model.is_default
      union all
      select candidate.id
      from api_keys key
      join ai_models candidate on candidate.provider=key.provider and candidate.model_id=key.model_id
      join candidate_models selected on selected.id=candidate.id
      where key.is_active
      union all
      select reservation.model_id
      from ai_budget_reservations reservation
      join candidate_models candidate on candidate.id=reservation.model_id
      where reservation.status='reserved'
    )
    select count(*)::int as count from dependencies`);
  return result.rows[0].count;
}

async function archiveInsideOpenTransaction(db: PGlite) {
  await db.query(`
    with ${candidateCte}
    update ai_models model
    set is_active=false, catalog_category='archived'
    from candidate
    where model.provider=candidate.provider and model.model_id=candidate.model_id`);
}

describe('OpenRouter archive rehearsal', () => {
  it('blocks an active dependency and leaves every candidate unchanged', async () => {
    const db = new PGlite();
    try {
      await db.exec(prerequisites);
      await db.exec(legacyDependencyTables);
      await db.exec(controlCenter);
      await db.exec(`
        insert into ai_models(provider,model_id,display_name,is_active,availability)
        values ${ARCHIVE_CANDIDATES.map((modelId) =>
          `('openrouter','${modelId}','Archive rehearsal ${modelId}',true,'available')`
        ).join(',')};
      `);
      await db.exec(catalog);
      await db.exec(`
        insert into subscription_tier_ai_models(tier_id,model_id,is_premium,enabled)
        select tier.id,model.id,false,true
        from subscription_tiers tier cross join ai_models model
        where tier.name='starter'
          and model.provider='openrouter'
          and model.model_id='openai/gpt-4.1';

        update ai_models set is_default=true
        where provider='openrouter' and model_id='openai/gpt-4.1-mini';

        insert into user_preferences(user_id,preferred_model_id)
        select '13700000-0000-4000-8000-000000000001',model.id
        from ai_models model
        where model.provider='openrouter' and model.model_id='openai/gpt-5.6-luna';

        insert into api_keys(user_id,provider,model_id,is_active)
        values (
          '13700000-0000-4000-8000-000000000001',
          'openrouter',
          'openai/gpt-5.6-sol',
          true
        );
      `);

      await db.exec('begin');
      expect(await activeDependencyCount(db)).toBe(4);
      await db.exec('rollback');

      const unchanged = await db.query<{ active: number; operational: number }>(`
        with ${candidateCte}
        select
          count(*) filter (where model.is_active)::int as active,
          count(*) filter (where model.catalog_category='operational')::int as operational
        from ai_models model
        join candidate on candidate.provider=model.provider and candidate.model_id=model.model_id`);
      expect(unchanged.rows[0]).toEqual({ active: 6, operational: 6 });
    } finally {
      await db.close();
    }
  }, 30_000);

  it('archives exactly six candidates, preserves history, resists rediscovery, then rolls back', async () => {
    const db = new PGlite();
    try {
      await db.exec(prerequisites);
      await db.exec(legacyDependencyTables);
      await db.exec(controlCenter);
      await db.exec(`
        update ai_models
        set is_active=true,availability='available'
        where provider='openai' and model_id in ('gpt-6-luna','gpt-6.1-terra','gpt-6.2-sol');

        insert into ai_models(provider,model_id,display_name,is_active,availability)
        values ${ARCHIVE_CANDIDATES.map((modelId) =>
          `('openrouter','${modelId}','Archive rehearsal ${modelId}',true,'available')`
        ).join(',')};
      `);
      await db.exec(catalog);
      await db.exec(`
        insert into subscription_tier_ai_models(tier_id,model_id,is_premium,enabled)
        select tier.id,model.id,false,false
        from subscription_tiers tier cross join ai_models model
        where tier.name='starter'
          and model.provider='openrouter'
          and model.model_id='openai/gpt-4.1-mini';

        insert into ai_usage_events(
          request_id,feature_key,provider_key,model_id,status,input_tokens,output_tokens,total_tokens
        )
        select 'archive-history-0001','quote_review','openrouter',model.id,'success',12,4,16
        from ai_models model
        where model.provider='openrouter' and model.model_id='openai/gpt-5.6-terra';
      `);

      const before = (await db.query<{
        active: number;
        operational: number;
        inactive_lists: number;
        usage_events: number;
      }>(`
        with ${candidateCte}, candidate_models as (
          select model.id,model.is_active,model.catalog_category
          from ai_models model
          join candidate on candidate.provider=model.provider and candidate.model_id=model.model_id
        )
        select
          (select count(*)::int from candidate_models where is_active) as active,
          (select count(*)::int from candidate_models where catalog_category='operational') as operational,
          (select count(*)::int from subscription_tier_ai_models allowed
            join candidate_models candidate on candidate.id=allowed.model_id where not allowed.enabled) as inactive_lists,
          (select count(*)::int from ai_usage_events event
            join candidate_models candidate on candidate.id=event.model_id) as usage_events`)).rows[0];
      expect(before).toEqual({ active: 6, operational: 6, inactive_lists: 1, usage_events: 1 });
      expect(await activeDependencyCount(db)).toBe(0);

      await db.exec('begin');
      await archiveInsideOpenTransaction(db);

      const rehearsal = (await db.query<{
        archived: number;
        inactive: number;
        commercial_operational: number;
        inactive_lists: number;
        usage_events: number;
      }>(`
        with ${candidateCte}, candidate_models as (
          select model.id,model.is_active,model.catalog_category
          from ai_models model
          join candidate on candidate.provider=model.provider and candidate.model_id=model.model_id
        )
        select
          (select count(*)::int from candidate_models where catalog_category='archived') as archived,
          (select count(*)::int from candidate_models where not is_active) as inactive,
          (select count(*)::int from ai_models where provider='openai'
            and model_id in ('gpt-6-luna','gpt-6.1-terra','gpt-6.2-sol')
            and is_active and catalog_category='operational') as commercial_operational,
          (select count(*)::int from subscription_tier_ai_models allowed
            join candidate_models candidate on candidate.id=allowed.model_id where not allowed.enabled) as inactive_lists,
          (select count(*)::int from ai_usage_events event
            join candidate_models candidate on candidate.id=event.model_id) as usage_events`)).rows[0];
      expect(rehearsal).toEqual({
        archived: 6,
        inactive: 6,
        commercial_operational: 3,
        inactive_lists: 1,
        usage_events: 1,
      });

      await db.exec('set role service_role');
      await db.query(`update ai_models set availability='available',last_discovered_at=now()
        where provider='openrouter' and model_id='openai/gpt-5.6-luna'`);
      await db.exec('savepoint attempted_reactivation');
      await expect(db.query(`update ai_models set is_active=true
        where provider='openrouter' and model_id='openai/gpt-5.6-luna'`))
        .rejects.toMatchObject({ code: '23514' });
      await db.exec('rollback to savepoint attempted_reactivation');
      await db.exec('reset role');
      expect((await db.query(`select is_active,catalog_category from ai_models
        where provider='openrouter' and model_id='openai/gpt-5.6-luna'`)).rows[0])
        .toEqual({ is_active: false, catalog_category: 'archived' });

      await db.exec('rollback');

      const afterRollback = (await db.query<{
        active: number;
        operational: number;
        inactive_lists: number;
        usage_events: number;
      }>(`
        with ${candidateCte}, candidate_models as (
          select model.id,model.is_active,model.catalog_category
          from ai_models model
          join candidate on candidate.provider=model.provider and candidate.model_id=model.model_id
        )
        select
          (select count(*)::int from candidate_models where is_active) as active,
          (select count(*)::int from candidate_models where catalog_category='operational') as operational,
          (select count(*)::int from subscription_tier_ai_models allowed
            join candidate_models candidate on candidate.id=allowed.model_id where not allowed.enabled) as inactive_lists,
          (select count(*)::int from ai_usage_events event
            join candidate_models candidate on candidate.id=event.model_id) as usage_events`)).rows[0];
      expect(afterRollback).toEqual(before);

      expect(catalogSync).toContain('.eq("provider", "openai")');
      expect(catalogSync).toContain('is_active: false');
      expect(catalogSync).not.toMatch(/catalog_category:\s*["']archived["'][\s\S]{0,120}is_active:\s*true/);
    } finally {
      await db.close();
    }
  }, 30_000);
});
