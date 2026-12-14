-- Separate project activity tracking from the existing AI estimate quota.
-- Migration 20261214110000 remains immutable; this additive correction keeps
-- its ownership, timestamp and transactional accounting guards without using
-- the historical AI quota field to refuse a project creation.

do $$
begin
  -- Prevent a project from entering the old counter between the ledger check
  -- and replacement of the functions within this migration transaction.
  lock table public.projects in share row exclusive mode nowait;
  if to_regclass('private.workspace_project_limit_periods') is null
     or to_regprocedure('private.workspace_project_limit(uuid,timestamptz,integer)') is null
     or (
       select count(*)
       from pg_catalog.pg_trigger t
       join pg_catalog.pg_proc p on p.oid = t.tgfoid
       where t.tgrelid = 'public.projects'::regclass and not t.tgisinternal
         and t.tgenabled = 'O' and t.tgnargs = 0 and t.tgqual is null and t.tgoldtable is null
         and t.tgconstraint = 0
         and (
           (t.tgname = 'enforce_workspace_project_limit' and t.tgtype = 23
             and t.tgfoid = to_regprocedure('private.enforce_workspace_project_limit()')
             and t.tgnewtable is null and p.prosecdef
             and t.tgattr::text = (select attnum::text from pg_catalog.pg_attribute
               where attrelid = t.tgrelid and attname = 'created_at' and not attisdropped)
             and encode(sha256(convert_to(replace(p.prosrc, chr(13), ''), 'UTF8')), 'hex')
               = 'f4e393d7f203e3bb96b1bb1f9a5a211ec6449b4e0e8e3499c75dd2572cd63d91')
           or (t.tgname = 'admit_workspace_projects' and t.tgtype = 4
             and t.tgfoid = to_regprocedure('private.admit_workspace_projects()')
             and t.tgattr::text = '' and t.tgnewtable = 'created_projects' and p.prosecdef
             and encode(sha256(convert_to(replace(p.prosrc, chr(13), ''), 'UTF8')), 'hex')
               = '46eb9a185f81c5239f54873cb52d0701ee9ee0bf63ecb6790164ac20995bf0b9')
           or (t.tgname = 'normalize_projects_organization' and t.tgtype = 23
             and t.tgfoid = to_regprocedure('private.normalize_owned_row_organization()')
             and t.tgattr::text = '' and t.tgnewtable is null and not p.prosecdef
             and encode(sha256(convert_to(replace(p.prosrc, chr(13), ''), 'UTF8')), 'hex')
               = '019fc37694c4437542aa6273c3b21c91bfcec66390fdfcc55c0deaae45a52c7f')
         )
     ) <> 3 then
    raise exception using errcode = '55000', message = 'WORKSPACE_PROJECT_GUARD_PREREQUISITE_MISSING';
  end if;

  -- The only qualified target has no rows in this new ledger. A populated
  -- ledger may contain an AI-derived baseline from migration 70, which cannot
  -- be separated from project history without an operator decision.
  if exists (select from private.workspace_project_limit_periods) then
    raise exception using errcode = '55000', message = 'WORKSPACE_PROJECT_LEDGER_REVIEW_REQUIRED';
  end if;
end;
$$;

create function private.workspace_project_usage(
  p_actor uuid,
  p_at timestamptz,
  p_inserted integer
)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_period date;
  v_period_end timestamptz;
  v_existing integer;
  v_baseline integer;
  v_admitted integer;
  v_used integer;
begin
  if p_actor is null or p_at is null or not isfinite(p_at)
     or p_inserted is null or p_inserted < 0 then
    raise exception using errcode = '22023', message = 'WORKSPACE_PROJECT_USAGE_INVALID';
  end if;

  v_period := date_trunc('month', p_at at time zone 'UTC')::date;
  v_period_end := ((v_period + interval '1 month')::timestamp at time zone 'UTC');

  if p_inserted > 0 then
    perform pg_advisory_xact_lock(
      hashtextextended('workspace-project:' || p_actor::text || ':'
        || (v_period - date '2000-01-01')::text, 0)
    );
  end if;

  if exists (
    select from public.projects project
    where project.user_id = p_actor and project.created_at is null
  ) then
    raise exception using errcode = '55000', message = 'WORKSPACE_PROJECT_TIMESTAMP_AMBIGUOUS';
  end if;

  select count(*)::integer into v_existing
  from public.projects project
  where project.user_id = p_actor
    and project.created_at >= (v_period::timestamp at time zone 'UTC')
    and project.created_at < v_period_end;

  -- The AFTER STATEMENT trigger sees only rows actually inserted. Remove its
  -- rows from the pre-admission baseline; ON CONFLICT DO NOTHING consumes none.
  v_existing := v_existing - p_inserted;
  if v_existing < 0 then
    raise exception using errcode = '55000', message = 'WORKSPACE_PROJECT_COUNT_INVALID';
  end if;

  select period.baseline_used, period.admitted_projects
    into v_baseline, v_admitted
  from private.workspace_project_limit_periods period
  where period.actor_id = p_actor and period.period_start = v_period;

  if not found then
    v_baseline := v_existing;
    v_admitted := 0;
    if p_inserted > 0 then
      insert into private.workspace_project_limit_periods
        (actor_id, period_start, baseline_used, admitted_projects, initialized_at)
      values (p_actor, v_period, v_baseline, 0, p_at)
      on conflict (actor_id, period_start) do nothing;
      select period.baseline_used, period.admitted_projects
        into strict v_baseline, v_admitted
      from private.workspace_project_limit_periods period
      where period.actor_id = p_actor and period.period_start = v_period
      for update;
    end if;
  elsif p_inserted > 0 then
    select period.baseline_used, period.admitted_projects
      into strict v_baseline, v_admitted
    from private.workspace_project_limit_periods period
    where period.actor_id = p_actor and period.period_start = v_period
    for update;
  end if;

  -- Keep admitted user and delegated creations counted after deletion.
  v_used := greatest(v_existing, v_baseline + v_admitted);
  if p_inserted > 0 then
    update private.workspace_project_limit_periods period
      set baseline_used = v_used - period.admitted_projects,
          admitted_projects = period.admitted_projects + p_inserted
    where period.actor_id = p_actor and period.period_start = v_period;
    v_used := v_used + p_inserted;
  end if;

  return jsonb_build_object(
    'limit', -1,
    'used', v_used,
    'remaining', -1,
    'has_reached_limit', false,
    'tier_name', 'Sans plafond chantier',
    'period_start', v_period
  );
end;
$$;
revoke all on function private.workspace_project_usage(uuid,timestamptz,integer)
  from public, anon, authenticated, service_role;

-- Preserve the private signature introduced by migration 70 for rollback-safe
-- callers, but remove every dependency on the AI subscription counter.
create or replace function private.workspace_project_limit(
  p_actor uuid,
  p_at timestamptz,
  p_inserted integer
)
returns jsonb
language sql volatile security definer set search_path = ''
as $$
  select private.workspace_project_usage(p_actor, p_at, p_inserted)
$$;
revoke all on function private.workspace_project_limit(uuid,timestamptz,integer)
  from public, anon, authenticated, service_role;

create or replace function private.admit_workspace_projects()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_role text := coalesce(auth.jwt() ->> 'role', '');
  v_service boolean := v_role = 'service_role' or current_setting('role') = 'service_role';
  v_batch record;
begin
  if not v_service and v_actor is null and v_role <> 'authenticated' then
    return null;
  end if;
  for v_batch in
    select user_id, min(created_at) as first_at, count(*)::integer as inserted
    from created_projects
    group by user_id, date_trunc('month', created_at at time zone 'UTC')
    order by user_id, date_trunc('month', created_at at time zone 'UTC')
  loop
    if not v_service and (v_actor is null or v_batch.user_id is distinct from v_actor) then
      raise exception using errcode = '42501', message = 'WORKSPACE_PROJECT_OWNER_REQUIRED';
    end if;
    perform private.workspace_project_usage(v_batch.user_id, v_batch.first_at, v_batch.inserted);
  end loop;
  return null;
end;
$$;
revoke all on function private.admit_workspace_projects()
  from public, anon, authenticated, service_role;

create or replace function public.check_project_limit(p_user_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_is_service_role boolean := coalesce(auth.jwt() ->> 'role', '') = 'service_role';
  v_usage jsonb;
  v_tier_name text;
begin
  if p_user_id is null or (not v_is_service_role and auth.uid() is distinct from p_user_id) then
    return jsonb_build_object('error', 'Unauthorized');
  end if;

  v_usage := private.workspace_project_usage(p_user_id, statement_timestamp(), 0) - 'period_start';
  select tier.display_name into v_tier_name
  from public.user_subscriptions subscription
  join public.subscription_tiers tier on tier.id = subscription.tier_id and tier.is_active
  where subscription.user_id = p_user_id and subscription.status = 'active'
  order by subscription.updated_at desc nulls last, subscription.created_at desc nulls last, tier.id
  limit 1;

  if v_tier_name is null then
    select case when exists (
      select from public.admin_users administrator where administrator.user_id = p_user_id
    ) then 'Admin' else 'Starter' end into v_tier_name;
  end if;
  return v_usage || jsonb_build_object('tier_name', v_tier_name);
end;
$$;
revoke all on function public.check_project_limit(uuid) from public, anon;
grant execute on function public.check_project_limit(uuid) to authenticated, service_role;

comment on table private.workspace_project_limit_periods is
  'Historical name from migration 70. Tracks monthly project creations by actor; it does not enforce a commercial project limit.';
comment on function public.check_project_limit(uuid) is
  'Compatibility RPC: returns uncapped project activity. AI estimate quotas remain enforced by the commercial reservation RPC.';
