import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const hotfix = readFileSync('supabase/hotfixes/20261216_neutralize_switch_admin_plan.review.sql', 'utf8');
const historicalMigration = readFileSync('supabase/migrations/20260922065831_make_admin_plan_switch_atomic.sql', 'utf8').replace(/\r\n/g, '\n');
const historicalFunction = historicalMigration.slice(
  historicalMigration.indexOf('CREATE OR REPLACE FUNCTION public.switch_admin_plan'),
  historicalMigration.indexOf('REVOKE ALL ON FUNCTION public.switch_admin_plan'),
);
const expectedProductionHash = '748e0f0b3adb20c7822fb889fc0b6432f49994895d9436980020bf03ff89096c';

async function applyToSyntheticPostgres(db: PGlite): Promise<void> {
  const identity = await db.query<{ definition_sha256: string }>(`
    select encode(sha256(convert_to(pg_get_functiondef(
      'public.switch_admin_plan(uuid,text)'::regprocedure
    ),'UTF8')),'hex') as definition_sha256
  `);
  expect(identity.rows[0].definition_sha256).toBe(expectedProductionHash);
  await db.exec(hotfix);
}

describe('neutralisation SQL de switch_admin_plan', () => {
  let db: PGlite;

  beforeEach(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create function public.is_admin() returns boolean language sql stable as $$ select true $$;
      create table public.ai_models (id uuid primary key, display_name text not null);
      create table public.subscription_tiers (
        id uuid primary key, name text not null, is_active boolean not null, ai_model_id uuid
      );
      create table public.user_subscriptions (
        id uuid primary key default gen_random_uuid(),
        user_id uuid not null,
        tier_id uuid not null,
        status text not null,
        current_period_start timestamptz not null,
        current_period_end timestamptz not null,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      create unique index idx_user_subscriptions_one_active_per_user
        on public.user_subscriptions(user_id) where status='active';
      insert into public.ai_models values ('00000000-0000-4000-8000-000000000010','Modèle synthétique');
      insert into public.subscription_tiers values
        ('00000000-0000-4000-8000-000000000020','starter',true,'00000000-0000-4000-8000-000000000010'),
        ('00000000-0000-4000-8000-000000000021','business',true,'00000000-0000-4000-8000-000000000010'),
        ('00000000-0000-4000-8000-000000000022','pro',true,'00000000-0000-4000-8000-000000000010');
      ${historicalFunction}
      -- 20260922173408_harden_exposed_database_surface.sql
      alter function public.switch_admin_plan(uuid, text) set search_path = public, pg_temp;
      revoke execute on function public.switch_admin_plan(uuid, text) from public, anon;
      grant execute on function public.switch_admin_plan(uuid,text) to authenticated, service_role;
      insert into public.user_subscriptions(user_id,tier_id,status,current_period_start,current_period_end) values (
        '00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000020','active',
        '2026-01-01T00:00:00Z','2026-02-01T00:00:00Z'
      );
    `);
  });

  afterEach(async () => db.close());

  it('refuse une autre définition, même si elle copie le commentaire du refus officiel', async () => {
    await db.exec(`
      create table public.synthetic_event(id integer);
      create or replace function public.switch_admin_plan(p_user_id uuid, p_tier_name text)
      returns jsonb language plpgsql as $$
      begin
        -- PLAN_PREVIEW_READ_ONLY
        insert into public.synthetic_event values (1);
        return '{}'::jsonb;
      end;
      $$;
    `);
    await expect(db.exec(hotfix)).rejects.toThrow(/unexpected_switch_admin_plan_sha256/);
    await db.exec('rollback');
    expect((await db.query('select * from public.synthetic_event')).rows).toEqual([]);
  });

  it('ne modifie ni offre ni période, même pour le propriétaire de la fonction', async () => {
    expect(hotfix).toContain(expectedProductionHash);
    const before = (await db.query('select * from public.user_subscriptions')).rows;
    await applyToSyntheticPostgres(db);

    const result = await db.query<{ result: { success: boolean; error: string } }>(`
      select public.switch_admin_plan(
        '00000000-0000-4000-8000-000000000001','pro'
      ) as result
    `);
    const after = (await db.query('select * from public.user_subscriptions')).rows;

    expect(result.rows[0].result).toMatchObject({ success: false });
    expect(result.rows[0].result.error).toMatch(/lecture seule/i);
    expect(after).toEqual(before);
  });

  it('refuse l’exécution aux rôles Data API et reste réapplicable', async () => {
    await applyToSyntheticPostgres(db);
    await db.exec(hotfix);

    await db.exec('set role authenticated');
    await expect(db.query(`select public.switch_admin_plan(
      '00000000-0000-4000-8000-000000000001','business'
    )`)).rejects.toMatchObject({ code: '42501' });
    await db.exec('reset role');

    const metadata = await db.query<{ security_definer: boolean; authenticated_can_execute: boolean }>(`
      select p.prosecdef as security_definer,
        has_function_privilege('authenticated','public.switch_admin_plan(uuid,text)','EXECUTE')
          as authenticated_can_execute
      from pg_proc p
      where p.oid='public.switch_admin_plan(uuid,text)'::regprocedure
    `);
    expect(metadata.rows).toEqual([{ security_definer: false, authenticated_can_execute: false }]);
  });
});
