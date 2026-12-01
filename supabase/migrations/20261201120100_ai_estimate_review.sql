/*
  Persist AI proposals without replacing a reviewed quote.

  A regenerated quote is always a draft. The source lineage and activation
  decision are written in the same transaction protected by the existing
  project/scenario advisory lock.
*/

-- Reserve the last monthly estimate position before an external AI call. The
-- table stays outside the Data API; only the narrow public RPCs are exposed.
create table if not exists private.monthly_estimate_slots (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  lease_token uuid not null default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  period_start date not null,
  status text not null check (status in ('reserved', 'finalized', 'released', 'expired')),
  expires_at timestamptz not null,
  estimate_id uuid references public.estimates(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, request_id)
);

-- Keep the file replayable over the short-lived pre-lease QA version.
alter table private.monthly_estimate_slots
  add column if not exists lease_token uuid;
update private.monthly_estimate_slots
set lease_token = gen_random_uuid()
where lease_token is null;
alter table private.monthly_estimate_slots
  alter column lease_token set default gen_random_uuid(),
  alter column lease_token set not null;
revoke all on table private.monthly_estimate_slots from public, anon, authenticated, service_role;

-- Remove the pre-lease QA overloads so an older Edge binary cannot bypass
-- possession-token checks after this migration is replayed.
drop function if exists public.release_monthly_estimate_slot(uuid, uuid);
drop function if exists private.finalize_monthly_estimate_slot(uuid, uuid, uuid);

create index if not exists monthly_estimate_slots_active_idx
  on private.monthly_estimate_slots (user_id, period_start, expires_at)
  where status = 'reserved';

create or replace function public.reserve_monthly_estimate_slot(
  p_request_id uuid,
  p_user_id uuid,
  p_limit integer,
  p_ttl_seconds integer default 900
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period_start date := date_trunc('month', now() at time zone 'UTC')::date;
  v_existing private.monthly_estimate_slots%rowtype;
  v_used integer;
  v_reuse boolean := false;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Unauthorized' using errcode = '42501';
  end if;
  if p_request_id is null or p_user_id is null or p_limit is null or p_limit <= 0
     or p_ttl_seconds is null or p_ttl_seconds not between 60 and 3600 then
    raise exception 'Invalid monthly estimate reservation' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('monthly-estimate:' || p_user_id::text || ':' || v_period_start::text, 0)
  );

  update private.monthly_estimate_slots
  set status = 'expired', updated_at = now()
  where user_id = p_user_id and period_start = v_period_start
    and status = 'reserved' and expires_at <= now();

  select slot.* into v_existing
  from private.monthly_estimate_slots slot
  where slot.user_id = p_user_id and slot.request_id = p_request_id
  for update;

  if found and v_existing.status in ('reserved', 'finalized') then
    return jsonb_build_object(
      'allowed', false, 'code', 'DUPLICATE_REQUEST',
      'reservation_id', v_existing.id, 'status', v_existing.status
    );
  end if;
  v_reuse := found;

  -- One SQL statement means one READ COMMITTED snapshot: a concurrent
  -- finalization cannot disappear between separate estimate/slot counts.
  select (
    (select count(*) from public.estimates estimate
     where estimate.user_id = p_user_id
       and estimate.created_at >= (v_period_start::timestamp at time zone 'UTC')
       and estimate.created_at < ((v_period_start + interval '1 month')::timestamp at time zone 'UTC'))
    +
    (select count(*) from private.monthly_estimate_slots slot
     where slot.user_id = p_user_id and slot.period_start = v_period_start
       and slot.status = 'reserved' and slot.expires_at > now())
  )::integer into v_used;
  if v_used >= p_limit then
    return jsonb_build_object(
      'allowed', false, 'code', 'MONTHLY_ESTIMATE_LIMIT',
      'used', v_used, 'limit', p_limit
    );
  end if;

  if v_reuse then
    update private.monthly_estimate_slots
    set period_start = v_period_start, status = 'reserved',
        lease_token = gen_random_uuid(),
        expires_at = now() + make_interval(secs => p_ttl_seconds),
        estimate_id = null, updated_at = now()
    where id = v_existing.id
    returning * into v_existing;
  else
    insert into private.monthly_estimate_slots
      (request_id, user_id, period_start, status, expires_at)
    values
      (p_request_id, p_user_id, v_period_start, 'reserved',
       now() + make_interval(secs => p_ttl_seconds))
    returning * into v_existing;
  end if;

  return jsonb_build_object(
    'allowed', true, 'reservation_id', v_existing.id,
    'lease_token', v_existing.lease_token,
    'status', v_existing.status, 'used', v_used, 'limit', p_limit,
    'expires_at', v_existing.expires_at
  );
end;
$$;

create or replace function public.release_monthly_estimate_slot(
  p_request_id uuid,
  p_user_id uuid,
  p_lease_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period_start date;
  v_released boolean;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Unauthorized' using errcode = '42501';
  end if;
  select slot.period_start into v_period_start
  from private.monthly_estimate_slots slot
  where slot.user_id = p_user_id and slot.request_id = p_request_id
    and slot.lease_token = p_lease_token;
  if not found then return false; end if;

  perform pg_advisory_xact_lock(
    hashtextextended('monthly-estimate:' || p_user_id::text || ':' || v_period_start::text, 0)
  );
  update private.monthly_estimate_slots
  set status = 'released', updated_at = now()
  where user_id = p_user_id and request_id = p_request_id
    and lease_token = p_lease_token and status = 'reserved'
  returning true into v_released;
  return coalesce(v_released, false);
end;
$$;

create or replace function private.finalize_monthly_estimate_slot(
  p_request_id uuid,
  p_user_id uuid,
  p_lease_token uuid,
  p_estimate_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period_start date;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Unauthorized' using errcode = '42501';
  end if;
  select slot.period_start into v_period_start
  from private.monthly_estimate_slots slot
  where slot.user_id = p_user_id and slot.request_id = p_request_id
    and slot.lease_token = p_lease_token;
  if not found then
    raise exception 'Monthly estimate reservation missing or expired' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(
    hashtextextended('monthly-estimate:' || p_user_id::text || ':' || v_period_start::text, 0)
  );
  if v_period_start is distinct from date_trunc('month', now() at time zone 'UTC')::date then
    raise exception 'Monthly estimate reservation belongs to a closed period' using errcode = 'P0001';
  end if;

  update private.monthly_estimate_slots
  set status = 'finalized', estimate_id = p_estimate_id, updated_at = now()
  where user_id = p_user_id and request_id = p_request_id
    and lease_token = p_lease_token
    and status = 'reserved' and expires_at > now();
  if not found and not exists (
    select 1 from private.monthly_estimate_slots
    where user_id = p_user_id and request_id = p_request_id
      and lease_token = p_lease_token
      and status = 'finalized' and estimate_id = p_estimate_id
  ) then
    raise exception 'Monthly estimate reservation missing or expired' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public.reserve_monthly_estimate_slot(uuid, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.reserve_monthly_estimate_slot(uuid, uuid, integer, integer) to service_role;
revoke all on function public.release_monthly_estimate_slot(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.release_monthly_estimate_slot(uuid, uuid, uuid) to service_role;
revoke all on function private.finalize_monthly_estimate_slot(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.finalize_monthly_estimate_slot(uuid, uuid, uuid, uuid) to service_role;

create or replace function public.replace_active_estimate(p_estimate jsonb)
returns setof public.estimates
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project_id uuid := nullif(p_estimate ->> 'project_id', '')::uuid;
  v_user_id uuid := nullif(p_estimate ->> 'user_id', '')::uuid;
  v_organization_id uuid;
  v_scenario_type text := p_estimate ->> 'scenario_type';
  v_estimate_kind text := coalesce(nullif(p_estimate ->> 'estimate_kind', ''), 'quote');
  v_source_id uuid := nullif(p_estimate ->> 'regenerated_from_id', '')::uuid;
  v_slot_request_id uuid := nullif(p_estimate ->> 'monthly_slot_request_id', '')::uuid;
  v_slot_lease_token uuid := nullif(p_estimate ->> 'monthly_slot_lease_token', '')::uuid;
  v_source public.estimates%rowtype;
  v_regeneration_count integer := 0;
  v_estimate_id uuid;
  v_is_active boolean;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Unauthorized';
  end if;

  if v_project_id is null or v_user_id is null
     or v_scenario_type not in ('eco', 'standard', 'premium')
     or v_estimate_kind not in ('quote', 'preliminary') then
    raise exception 'Invalid estimate payload';
  end if;

  select project.organization_id
  into v_organization_id
  from public.projects as project
  join public.organization_members as member
    on member.organization_id = project.organization_id
   and member.user_id = v_user_id
  where project.id = v_project_id;

  if v_organization_id is null then
    raise exception 'Project not found or access denied';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_project_id::text || ':' || v_scenario_type, 0));

  if v_source_id is not null then
    if v_estimate_kind <> 'quote' then
      raise exception 'Invalid regeneration source';
    end if;
    select estimate.*
    into v_source
    from public.estimates as estimate
    where estimate.id = v_source_id
      and estimate.project_id = v_project_id
      and estimate.organization_id = v_organization_id
      and estimate.scenario_type = v_scenario_type
      and estimate.estimate_kind = 'quote'
    for update;
    if not found then
      raise exception 'Invalid regeneration source';
    end if;
    v_regeneration_count := coalesce(v_source.regeneration_count, 0) + 1;
  end if;

  -- Drafts can be superseded. Reviewed states remain active and immutable.
  update public.estimates
  set is_active = false
  where project_id = v_project_id
    and scenario_type = v_scenario_type
    and is_active = true
    and quote_status = 'draft';

  select not exists (
    select 1 from public.estimates
    where project_id = v_project_id
      and scenario_type = v_scenario_type
      and is_active = true
  ) into v_is_active;

  insert into public.estimates (
    user_id, organization_id, project_id, scenario_type, estimate_kind,
    estimate_data, total_amount, line_items, categories, estimate_number,
    client_name, estimate_date, validity_days, payment_terms, execution_delay,
    deposit_required, special_conditions, total_ht, total_tva, total_ttc,
    discount_amount, discount_percent, model_used, scenario_justification,
    quote_status, regenerated_from_id, regeneration_count, is_active
  ) values (
    v_user_id, v_organization_id, v_project_id, v_scenario_type, v_estimate_kind,
    coalesce(p_estimate -> 'estimate_data', '{}'::jsonb),
    coalesce((p_estimate ->> 'total_amount')::numeric, 0),
    coalesce(p_estimate -> 'line_items', '[]'::jsonb),
    coalesce(p_estimate -> 'categories', '[]'::jsonb),
    p_estimate ->> 'estimate_number', p_estimate ->> 'client_name',
    coalesce((p_estimate ->> 'estimate_date')::timestamptz, now()),
    coalesce((p_estimate ->> 'validity_days')::integer, 30),
    p_estimate ->> 'payment_terms', p_estimate ->> 'execution_delay',
    coalesce((p_estimate ->> 'deposit_required')::numeric, 0),
    p_estimate ->> 'special_conditions',
    coalesce((p_estimate ->> 'total_ht')::numeric, 0),
    nullif(p_estimate ->> 'total_tva', '')::numeric,
    nullif(p_estimate ->> 'total_ttc', '')::numeric,
    coalesce((p_estimate ->> 'discount_amount')::numeric, 0),
    coalesce((p_estimate ->> 'discount_percent')::numeric, 0),
    p_estimate ->> 'model_used', p_estimate ->> 'scenario_justification',
    'draft', v_source_id, v_regeneration_count, v_is_active
  ) returning id into v_estimate_id;

  if (v_slot_request_id is null) <> (v_slot_lease_token is null) then
    raise exception 'Incomplete monthly estimate reservation' using errcode = '22023';
  end if;
  if v_slot_request_id is not null then
    perform private.finalize_monthly_estimate_slot(
      v_slot_request_id, v_user_id, v_slot_lease_token, v_estimate_id
    );
  end if;

  return query select estimate.* from public.estimates as estimate where estimate.id = v_estimate_id;
end;
$$;

revoke all on function public.replace_active_estimate(jsonb) from public, anon, authenticated;
grant execute on function public.replace_active_estimate(jsonb) to service_role;
