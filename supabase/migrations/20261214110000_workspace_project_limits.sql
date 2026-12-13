-- Enforce the existing monthly project limit at the database boundary.
-- AI estimate reservations and subscription counters remain independent.
create table private.workspace_project_limit_periods (
  actor_id uuid not null references auth.users(id) on delete cascade,
  period_start date not null,
  baseline_used integer not null check (baseline_used >= 0),
  admitted_projects integer not null default 0 check (admitted_projects >= 0),
  initialized_at timestamptz not null default now(),
  primary key (actor_id, period_start),
  check (period_start = date_trunc('month', period_start)::date)
);
alter table private.workspace_project_limit_periods enable row level security;
revoke all on private.workspace_project_limit_periods
  from public, anon, authenticated, service_role;

create function private.workspace_project_limit(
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
  v_subscription_count integer;
  v_admin_count integer;
  v_limit integer;
  v_historical integer := 0;
  v_existing integer;
  v_baseline integer;
  v_admitted integer;
  v_used integer;
  v_tier_name text := 'Free';
begin
  if p_actor is null or p_at is null or not isfinite(p_at) or p_inserted is null or p_inserted < 0 then
    raise exception using errcode = '22023', message = 'WORKSPACE_PROJECT_LIMIT_INVALID';
  end if;
  v_period := date_trunc('month', p_at at time zone 'UTC')::date;
  v_period_end := ((v_period + interval '1 month')::timestamp at time zone 'UTC');

  if p_inserted > 0 then
    perform pg_advisory_xact_lock(
      hashtextextended('workspace-project:' || p_actor::text || ':' || (v_period - date '2000-01-01')::text, 0)
    );
  end if;

  select count(*)::integer into v_subscription_count
  from public.user_subscriptions subscription
  where subscription.user_id = p_actor and subscription.status = 'active';
  if v_subscription_count > 1 then
    raise exception using errcode = '55000', message = 'WORKSPACE_PROJECT_SUBSCRIPTION_AMBIGUOUS';
  end if;

  if v_subscription_count = 1 then
    select tier.max_projects_per_month,
           coalesce(subscription.projects_used_this_period, 0),
           tier.display_name
      into v_limit, v_historical, v_tier_name
    from public.user_subscriptions subscription
    join public.subscription_tiers tier on tier.id = subscription.tier_id
    where subscription.user_id = p_actor and subscription.status = 'active'
      and tier.is_active
    for share of subscription, tier;
    if not found or v_limit is null or v_limit < 0 or v_historical < 0
       or nullif(btrim(v_tier_name), '') is null then
      raise exception using errcode = '55000', message = 'WORKSPACE_PROJECT_SUBSCRIPTION_INVALID';
    end if;
  else
    select count(*)::integer into v_admin_count
    from public.admin_users administrator where administrator.user_id = p_actor;
    if v_admin_count > 1 then
      raise exception using errcode = '55000', message = 'WORKSPACE_PROJECT_ADMIN_AMBIGUOUS';
    elsif v_admin_count = 1 then
      v_limit := -1;
      v_tier_name := 'Admin - Illimité';
    else
      v_limit := 5;
      v_tier_name := 'Free';
    end if;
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

  -- The AFTER STATEMENT trigger can see all rows that were actually inserted,
  -- including bulk inserts. Only subtract the new rows of this UTC period.
  v_existing := v_existing - p_inserted;
  if v_existing < 0 then
    raise exception using errcode = '55000', message = 'WORKSPACE_PROJECT_COUNT_INVALID';
  end if;

  if v_limit = -1 then
    return jsonb_build_object(
      'limit', -1, 'used', v_existing, 'remaining', -1,
      'has_reached_limit', false, 'tier_name', v_tier_name,
      'period_start', v_period
    );
  end if;

  select period.baseline_used, period.admitted_projects
    into v_baseline, v_admitted
  from private.workspace_project_limit_periods period
  where period.actor_id = p_actor and period.period_start = v_period;

  if not found then
    v_baseline := greatest(v_historical, v_existing);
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

  -- The historical subscription value is a floor. Admissions made by this
  -- guard are counted independently so neither source can hide the other.
  v_used := greatest(v_historical, v_existing, v_baseline + v_admitted);
  if p_inserted > 0 then
    if p_inserted > v_limit - v_used then
      raise exception using errcode = '23514', message = 'WORKSPACE_PROJECT_LIMIT_REACHED';
    end if;
    update private.workspace_project_limit_periods period
      set baseline_used = v_used - period.admitted_projects,
          admitted_projects = period.admitted_projects + p_inserted
    where period.actor_id = p_actor and period.period_start = v_period;
    v_used := v_used + p_inserted;
  end if;

  return jsonb_build_object(
    'limit', v_limit, 'used', v_used,
    'remaining', greatest(0, v_limit - v_used),
    'has_reached_limit', v_used >= v_limit,
    'tier_name', v_tier_name, 'period_start', v_period
  );
end;
$$;
revoke all on function private.workspace_project_limit(uuid,timestamptz,integer)
  from public, anon, authenticated, service_role;

create function private.enforce_workspace_project_limit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_role text := coalesce(auth.jwt() ->> 'role', '');
  v_is_authenticated boolean := v_role = 'authenticated'
    or (v_role <> 'service_role' and v_actor is not null);
begin
  if tg_op = 'UPDATE' then
    if v_is_authenticated and new.created_at is distinct from old.created_at then
      raise exception using errcode = '42501', message = 'WORKSPACE_PROJECT_CREATED_AT_IMMUTABLE';
    end if;
    return new;
  end if;

  if v_is_authenticated then
    if v_actor is null or new.user_id is distinct from v_actor then
      raise exception using errcode = '42501', message = 'WORKSPACE_PROJECT_OWNER_REQUIRED';
    end if;
    new.created_at := clock_timestamp();
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_workspace_project_limit()
  from public, anon, authenticated, service_role;

create trigger enforce_workspace_project_limit
  before insert or update of created_at on public.projects
  for each row execute function private.enforce_workspace_project_limit();

-- A BEFORE INSERT counter would charge skipped ON CONFLICT rows. A single
-- statement can span month-end, so group only its committed candidates by UTC.
create function private.admit_workspace_projects()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_role text := coalesce(auth.jwt() ->> 'role', '');
  v_batch record;
begin
  if v_role = 'service_role' or (v_actor is null and v_role <> 'authenticated') then
    return null;
  end if;
  for v_batch in
    select user_id, min(created_at) as first_at, count(*)::integer as inserted
    from created_projects
    group by user_id, date_trunc('month', created_at at time zone 'UTC')
    order by first_at
  loop
    if v_actor is null or v_batch.user_id is distinct from v_actor then
      raise exception using errcode = '42501', message = 'WORKSPACE_PROJECT_OWNER_REQUIRED';
    end if;
    perform private.workspace_project_limit(v_actor, v_batch.first_at, v_batch.inserted);
  end loop;
  return null;
end;
$$;
revoke all on function private.admit_workspace_projects()
  from public, anon, authenticated, service_role;
create trigger admit_workspace_projects
  after insert on public.projects
  referencing new table as created_projects
  for each statement execute function private.admit_workspace_projects();

create or replace function public.check_project_limit(p_user_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_is_service_role boolean := coalesce(auth.jwt() ->> 'role', '') = 'service_role';
begin
  if p_user_id is null or (not v_is_service_role and auth.uid() is distinct from p_user_id) then
    return jsonb_build_object('error', 'Unauthorized');
  end if;
  return private.workspace_project_limit(p_user_id, statement_timestamp(), 0) - 'period_start';
end;
$$;
revoke all on function public.check_project_limit(uuid) from public, anon;
grant execute on function public.check_project_limit(uuid) to authenticated, service_role;
