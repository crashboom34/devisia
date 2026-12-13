-- Commercial allowances extend the existing draft-slot capacity only. The AI
-- budget and model admission remain independent checks before provider dispatch.
-- The legacy manual finalization writes as service_role. Keep the membership
-- check in the quote transaction so it also protects the previous Edge bundle.
create or replace function private.require_preliminary_quote_membership()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_organization_id uuid;
begin
  select project.organization_id into v_organization_id
  from public.projects project
  where project.id = old.project_id and project.user_id = old.user_id
  for share;

  if v_organization_id is distinct from old.organization_id
     or new.organization_id is distinct from old.organization_id
     or new.project_id is distinct from old.project_id
     or new.user_id is distinct from old.user_id then
    raise exception using errcode = '42501', message = 'PRELIMINARY_QUOTE_MEMBERSHIP_REQUIRED';
  end if;

  -- The lock conflicts with membership removal. Whichever operation locks
  -- the membership first determines whether this finalization is authorized.
  perform 1 from public.organization_members membership
  where membership.organization_id = v_organization_id and membership.user_id = old.user_id
  for key share;
  if not found then
    raise exception using errcode = '42501', message = 'PRELIMINARY_QUOTE_MEMBERSHIP_REQUIRED';
  end if;
  return new;
end;
$$;
revoke all on function private.require_preliminary_quote_membership()
  from public, anon, authenticated, service_role;

create trigger require_preliminary_quote_membership
  before update of estimate_kind on public.estimates
  for each row when (old.estimate_kind = 'preliminary' and new.estimate_kind = 'quote')
  execute function private.require_preliminary_quote_membership();

alter table private.monthly_estimate_slots
  add column if not exists commercial_organization_id uuid,
  add column if not exists commercial_bonus boolean not null default false,
  add constraint monthly_estimate_slots_commercial_scope
    check (not commercial_bonus or commercial_organization_id is not null);

create index if not exists monthly_estimate_slots_commercial_usage_idx
  on private.monthly_estimate_slots (period_start, commercial_organization_id)
  where commercial_bonus and status in ('reserved', 'finalized');

create or replace function private.lock_commercial_estimate_bonus(p_organization_id uuid, p_period_start date)
returns void
language sql set search_path = ''
as $$
  select pg_advisory_xact_lock(
    hashtextextended('commercial-estimate:' || p_organization_id::text || ':' || p_period_start::text, 0)
  );
$$;
revoke all on function private.lock_commercial_estimate_bonus(uuid,date)
  from public, anon, authenticated, service_role;

create or replace function private.commercial_quota_usage(
  p_organization_id uuid, p_quota_key text, p_at timestamptz
)
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer
  from private.monthly_estimate_slots slot
  where p_quota_key = 'ai_estimate_generations'
    and slot.commercial_organization_id = p_organization_id
    and slot.period_start = date_trunc('month', p_at at time zone 'UTC')::date
    and slot.commercial_bonus
    and (slot.status = 'finalized' or (slot.status = 'reserved' and slot.expires_at > p_at));
$$;
revoke all on function private.commercial_quota_usage(uuid,text,timestamptz)
  from public, anon, authenticated, service_role;

create or replace function public.reserve_monthly_estimate_slot_for_organization(
  p_request_id uuid, p_user_id uuid, p_organization_id uuid, p_ttl_seconds integer default 900
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_result jsonb;
  v_base_limit integer;
  v_tier_name text := 'starter';
  v_max_per_month integer := 10;
  v_fair_use integer := 50;
  v_bonus integer;
  v_bonus_used integer;
  v_user_used integer;
  v_at timestamptz;
  v_utc_month date;
  v_metadata jsonb;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Unauthorized' using errcode = '42501';
  end if;
  if p_request_id is null or p_user_id is null or p_organization_id is null
     or p_ttl_seconds is null or p_ttl_seconds not between 60 and 3600 then
    raise exception 'Invalid monthly estimate reservation' using errcode = '22023';
  end if;

  perform 1 from private.commercial_access_revision where id = true for share;
  perform 1 from public.organization_members
    where organization_id = p_organization_id and user_id = p_user_id for share;
  if not found then
    raise exception 'Organization membership required' using errcode = '42501';
  end if;
  -- The existing meter is per user across organizations, and uses the caller's
  -- plan. Preserve that baseline independently from the organization bonus.
  begin
    select coalesce(tier.name, 'starter'), coalesce(tier.max_projects_per_month, 10),
           coalesce(tier.fair_use_limit, 50)
    into strict v_tier_name, v_max_per_month, v_fair_use
    from public.user_subscriptions subscription
    join public.subscription_tiers tier on tier.id = subscription.tier_id
    where subscription.user_id = p_user_id and subscription.status = 'active';
  exception when no_data_found then
    v_tier_name := 'starter';
    v_max_per_month := 10;
    v_fair_use := 50;
  end;
  v_base_limit := case when v_max_per_month >= 999999 then v_fair_use else v_max_per_month end;
  v_metadata := jsonb_build_object('tier_name', v_tier_name, 'max_per_month', v_max_per_month, 'fair_use', v_fair_use);

  v_utc_month := date_trunc('month', now() at time zone 'UTC')::date;
  perform private.lock_commercial_estimate_bonus(p_organization_id, v_utc_month);
  -- Wait for the user's legacy slot/release/finalize lock before resolving
  -- validity. An allowance can expire while an admission waits on either lock.
  perform pg_advisory_xact_lock(
    hashtextextended('monthly-estimate:' || p_user_id::text || ':' || v_utc_month::text, 0)
  );
  v_at := clock_timestamp();
  if not coalesce((private.commercial_feature_decision(p_organization_id, 'quote_generation', v_at)->>'enabled')::boolean, false) then
    return jsonb_build_object('allowed', false, 'code', 'AI_FEATURE_NOT_ENTITLED') || v_metadata;
  end if;
  if v_utc_month <> date_trunc('month', v_at at time zone 'UTC')::date then
    raise exception 'Monthly estimate period changed during admission' using errcode = '55000';
  end if;

  v_result := public.reserve_monthly_estimate_slot(p_request_id, p_user_id, v_base_limit, p_ttl_seconds);
  if v_result->>'allowed' = 'true' then
    update private.monthly_estimate_slots
      set commercial_organization_id = p_organization_id, commercial_bonus = false
      where id = (v_result->>'reservation_id')::uuid;
    return v_result || v_metadata;
  end if;
  if v_result->>'code' <> 'MONTHLY_ESTIMATE_LIMIT' then
    return v_result || v_metadata;
  end if;

  v_bonus := private.commercial_quota_bonus(p_organization_id, 'ai_estimate_generations', v_at);
  v_bonus_used := private.commercial_quota_usage(p_organization_id, 'ai_estimate_generations', v_at);
  if v_bonus_used >= v_bonus then
    return v_result || v_metadata;
  end if;
  v_user_used := (v_result->>'used')::integer;
  -- One additional slot uses one shared unit. Pass only the capacity needed
  -- for this admission so a single grant cannot be multiplied by team size.
  v_result := public.reserve_monthly_estimate_slot(p_request_id, p_user_id, v_user_used + 1, p_ttl_seconds);
  if v_result->>'allowed' = 'true' then
    update private.monthly_estimate_slots
      set commercial_organization_id = p_organization_id, commercial_bonus = true
      where id = (v_result->>'reservation_id')::uuid;
  end if;
  return v_result || v_metadata;
end;
$$;
revoke all on function public.reserve_monthly_estimate_slot_for_organization(uuid,uuid,uuid,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.reserve_monthly_estimate_slot_for_organization(uuid,uuid,uuid,integer)
  to service_role;

-- A finalized receipt can only be attached to a draft in its admission
-- organization. Legacy receipts predate tenant tagging and keep their semantics.
create or replace function private.enforce_commercial_estimate_slot_scope()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- A new lease through the rollback RPC must start with a clean scope.
  if new.status = 'reserved' and new.lease_token is distinct from old.lease_token then
    new.commercial_organization_id := null;
    new.commercial_bonus := false;
  end if;
  if new.status = 'finalized' and new.estimate_id is not null
    and new.commercial_organization_id is not null and not exists (
    select 1 from public.estimates estimate
    where estimate.id = new.estimate_id and estimate.user_id = new.user_id
      and estimate.organization_id = new.commercial_organization_id
  ) then
    raise exception 'Monthly estimate reservation organization mismatch' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_commercial_estimate_slot_scope()
  from public, anon, authenticated, service_role;
create trigger enforce_commercial_estimate_slot_scope
  before update of lease_token, status, estimate_id on private.monthly_estimate_slots
  for each row
  execute function private.enforce_commercial_estimate_slot_scope();

create or replace function private.finalize_monthly_estimate_slot(
  p_request_id uuid, p_user_id uuid, p_lease_token uuid, p_estimate_id uuid
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_slot private.monthly_estimate_slots%rowtype;
  v_at timestamptz;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Unauthorized' using errcode = '42501';
  end if;
  select * into v_slot
  from private.monthly_estimate_slots slot
  where slot.user_id = p_user_id and slot.request_id = p_request_id and slot.lease_token = p_lease_token;
  if not found then
    raise exception 'Monthly estimate reservation missing or expired' using errcode = 'P0001';
  end if;

  -- Match the admission lock order. While this receipt is being settled,
  -- another member cannot reclaim its unit from an older row snapshot.
  if v_slot.commercial_bonus then
    perform private.lock_commercial_estimate_bonus(v_slot.commercial_organization_id, v_slot.period_start);
  end if;
  perform pg_advisory_xact_lock(
    hashtextextended('monthly-estimate:' || p_user_id::text || ':' || v_slot.period_start::text, 0)
  );
  v_at := case when v_slot.commercial_bonus then clock_timestamp() else now() end;

  if v_slot.period_start is distinct from date_trunc('month', v_at at time zone 'UTC')::date then
    raise exception 'Monthly estimate reservation belongs to a closed period' using errcode = 'P0001';
  end if;
  update private.monthly_estimate_slots
  set status = 'finalized', estimate_id = p_estimate_id, updated_at = v_at
  where user_id = p_user_id and request_id = p_request_id
    and lease_token = p_lease_token
    and status = 'reserved' and expires_at > v_at;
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

create or replace function public.get_commercial_quota_usage_admin(p_period_start date default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_at timestamptz := statement_timestamp();
  v_current_month date := date_trunc('month', v_at at time zone 'UTC')::date;
  v_period_start date := coalesce(p_period_start, v_current_month);
begin
  perform private.assert_beta_access_admin();
  if not isfinite(v_period_start) or v_period_start > v_current_month
     or v_period_start <> date_trunc('month', v_period_start)::date then
    raise exception 'Quota period must be the first day of a current or previous UTC month'
      using errcode = '22023';
  end if;
  return (
    with by_org as (
      select commercial_organization_id as organization_id,
        count(*) filter (where status = 'finalized') as finalized,
        count(*) filter (where status = 'reserved' and expires_at > v_at) as reserved
      from private.monthly_estimate_slots
      where commercial_bonus and period_start = v_period_start
        and status in ('reserved', 'finalized')
      group by commercial_organization_id
    ), active_usage as (
      select * from by_org where finalized + reserved > 0
      order by finalized + reserved desc, organization_id limit 200
    )
    select jsonb_build_object(
      'period_start', v_period_start,
      'quota_key', 'ai_estimate_generations',
      'finalized', coalesce(sum(by_org.finalized), 0),
      'reserved', coalesce(sum(by_org.reserved), 0),
      'organization_count', count(*) filter (where by_org.finalized + by_org.reserved > 0),
      'organizations', coalesce((
        select jsonb_agg(to_jsonb(row_data) order by row_data.finalized + row_data.reserved desc, row_data.organization_id)
        from active_usage row_data
      ), '[]'::jsonb)
    ) from by_org
  );
end;
$$;
revoke all on function public.get_commercial_quota_usage_admin(date)
  from public, anon, authenticated, service_role;
grant execute on function public.get_commercial_quota_usage_admin(date) to authenticated;

-- Early routing feedback for the service role. The reservation repeats the
-- decision under locks because a route may become stale before dispatch.
create or replace function public.get_ai_commercial_feature_access(
  p_organization_id uuid, p_user_id uuid, p_feature_key text
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(auth.jwt()->>'role' = 'service_role', false)
    and p_feature_key in ('classification', 'quote_generation', 'quote_review')
    and exists (
      select 1 from public.organization_members
      where organization_id = p_organization_id and user_id = p_user_id
    )
    and private.organization_feature_enabled(p_organization_id, p_feature_key);
$$;
revoke all on function public.get_ai_commercial_feature_access(uuid,uuid,text)
  from public, anon, authenticated, service_role;
grant execute on function public.get_ai_commercial_feature_access(uuid,uuid,text) to service_role;

-- Existing FinOps reservation with the commercial feature decision at admission.
create or replace function public.reserve_ai_budget(
  p_request_id text,
  p_organization_id uuid,
  p_user_id uuid,
  p_tier_id uuid,
  p_feature_key text,
  p_model_id uuid,
  p_estimated_cost_usd_micros bigint,
  p_estimated_tokens bigint,
  p_policy_id uuid default null,
  p_ttl_seconds integer default 300
)
returns jsonb language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_existing public.ai_budget_reservations%rowtype;
  v_limit public.ai_budget_limits%rowtype;
  v_spent bigint;
  v_period date := date_trunc('month', now() at time zone 'UTC')::date;
  v_reservation public.ai_budget_reservations%rowtype;
  v_emergency boolean;
  v_policy_cap bigint;
  v_tier public.subscription_tiers%rowtype;
  v_requests_used bigint;
  v_tokens_used bigint;
  v_global_seen boolean := false;
  v_global_requests_per_minute integer;
  v_global_max_concurrent integer;
  v_recent_requests bigint;
  v_concurrent_requests bigint;
  v_provider_key text;
  v_logical_request_id text := split_part(p_request_id, ':', 1);
  v_logical_request_liability bigint;
begin
  if p_request_id is null or char_length(p_request_id) not between 8 and 200
     or p_estimated_cost_usd_micros < 0 or p_estimated_tokens < 0
     or p_ttl_seconds not between 30 and 3600 then
    raise exception 'Invalid AI budget reservation' using errcode = '22023';
  end if;

  perform 1 from private.commercial_access_revision where id = true for share;

  select emergency_stop, global_requests_per_minute, global_max_concurrent_requests
    into v_emergency, v_global_requests_per_minute, v_global_max_concurrent
  from public.ai_system_settings where id = true for update;
  if not found then
    return jsonb_build_object('allowed', false, 'code', 'AI_SETTINGS_NOT_CONFIGURED', 'idempotent', false);
  end if;
  select * into v_existing from public.ai_budget_reservations where request_id = p_request_id;
  if found then
    if (v_existing.organization_id, v_existing.user_id, v_existing.tier_id, v_existing.feature_key, v_existing.model_id)
       is distinct from (p_organization_id, p_user_id, p_tier_id, p_feature_key, p_model_id) then
      raise exception 'AI request idempotency conflict' using errcode = '23505';
    end if;
    return jsonb_build_object('allowed', v_existing.status in ('reserved','finalized'), 'reservation_id', v_existing.id,
      'status', v_existing.status, 'request_id', v_existing.request_id,
      'reserved_cost_usd_micros', v_existing.estimated_cost_usd_micros,
      'expires_at', v_existing.expires_at, 'idempotent', true);
  end if;

  if v_emergency then
    return jsonb_build_object('allowed', false, 'code', 'AI_EMERGENCY_STOP', 'idempotent', false);
  end if;
  perform 1 from public.organization_members
    where organization_id = p_organization_id and user_id = p_user_id for share;
  if not found then
    raise exception 'Organization membership required' using errcode = '42501';
  end if;
  if private.organization_tier_id(p_organization_id) is distinct from p_tier_id then
    raise exception 'Organization tier mismatch' using errcode = '42501';
  end if;
  select * into v_tier from public.subscription_tiers where id = p_tier_id and is_active;
  if not found then raise exception 'Active organization tier not found' using errcode = 'P0002'; end if;
  select model.provider into v_provider_key
  from public.ai_models model
  join public.ai_providers provider on provider.key = model.provider
  where model.id = p_model_id and model.is_active and model.availability = 'available' and provider.is_active
  for share of model, provider;
  if not found then
    return jsonb_build_object('allowed', false, 'code', 'AI_MODEL_UNAVAILABLE', 'idempotent', false);
  end if;
  perform 1 from public.subscription_tier_ai_models allowed
  where allowed.tier_id = p_tier_id and allowed.model_id = p_model_id and allowed.enabled
  for share;
  if not found then
    return jsonb_build_object('allowed', false, 'code', 'AI_MODEL_NOT_ENTITLED', 'idempotent', false);
  end if;
  -- Commercial grants choose access only. The actual tier still determines
  -- the model, per-call cap, and every budget below.
  if p_feature_key not in ('classification', 'quote_generation', 'quote_review')
     or not coalesce((private.commercial_feature_decision(
       p_organization_id, p_feature_key, clock_timestamp())->>'enabled')::boolean, false) then
    return jsonb_build_object('allowed', false, 'code', 'AI_FEATURE_NOT_ENTITLED', 'idempotent', false);
  end if;

  if p_policy_id is not null then
    select max_cost_usd_micros into v_policy_cap from public.plan_ai_policies
    where id = p_policy_id and tier_id = p_tier_id and task_type = p_feature_key and enabled
      and p_model_id in (primary_model_id, fallback_model_id)
    for share;
    if not found then raise exception 'AI policy mismatch' using errcode = '42501'; end if;
  else
    select min(max_cost_usd_micros) into v_policy_cap from public.plan_ai_policies
    where tier_id = p_tier_id and task_type = p_feature_key and enabled and max_cost_usd_micros is not null;
  end if;
  if v_policy_cap is not null and p_estimated_cost_usd_micros > v_policy_cap then
    return jsonb_build_object('allowed', false, 'code', 'AI_FEATURE_CALL_CAP', 'limit_usd_micros', v_policy_cap, 'idempotent', false);
  end if;

  select count(*) into v_recent_requests from public.ai_budget_reservations
  where created_at >= now() - interval '1 minute';
  if v_recent_requests >= v_global_requests_per_minute then
    return jsonb_build_object('allowed', false, 'code', 'AI_RATE_LIMIT',
      'limit', v_global_requests_per_minute, 'idempotent', false);
  end if;
  select count(*) into v_concurrent_requests from public.ai_budget_reservations where status = 'reserved';
  if v_concurrent_requests >= v_global_max_concurrent then
    return jsonb_build_object('allowed', false, 'code', 'AI_CONCURRENCY_LIMIT',
      'limit', v_global_max_concurrent, 'idempotent', false);
  end if;

  select count(*),
    coalesce(sum(case when status = 'finalized' then coalesce(actual_tokens, estimated_tokens)
                      else estimated_tokens end), 0)::bigint,
    coalesce(sum(case when status = 'finalized' then coalesce(actual_cost_usd_micros, estimated_cost_usd_micros)
                      else estimated_cost_usd_micros end), 0)::bigint
    into v_requests_used, v_tokens_used, v_spent
  from public.ai_budget_reservations
  where organization_id = p_organization_id and period_start = v_period
    and status in ('reserved', 'finalized');
  if v_tier.ai_monthly_request_limit is not null and v_requests_used >= v_tier.ai_monthly_request_limit then
    return jsonb_build_object('allowed', false, 'code', 'AI_PLAN_REQUEST_QUOTA',
      'limit', v_tier.ai_monthly_request_limit, 'used', v_requests_used, 'idempotent', false);
  end if;
  if v_tier.ai_monthly_token_limit is not null and v_tokens_used + p_estimated_tokens > v_tier.ai_monthly_token_limit then
    return jsonb_build_object('allowed', false, 'code', 'AI_PLAN_TOKEN_QUOTA',
      'limit', v_tier.ai_monthly_token_limit, 'used', v_tokens_used, 'idempotent', false);
  end if;
  if v_tier.ai_monthly_budget_usd_micros is not null
     and v_spent + p_estimated_cost_usd_micros > v_tier.ai_monthly_budget_usd_micros then
    return jsonb_build_object('allowed', false, 'code', 'AI_PLAN_BUDGET',
      'limit_usd_micros', v_tier.ai_monthly_budget_usd_micros, 'spent_usd_micros', v_spent, 'idempotent', false);
  end if;

  for v_limit in
    select * from public.ai_budget_limits where enabled and (
      scope_type = 'global' or
      (scope_type = 'organization' and organization_id = p_organization_id) or
      (scope_type = 'tier' and tier_id = p_tier_id) or
      (scope_type = 'user' and user_id = p_user_id)
    ) order by scope_type for update
  loop
    if v_limit.scope_type = 'global' then v_global_seen := true; end if;
    if v_limit.per_request_limit_usd_micros is not null then
      select coalesce(sum(case when r.status = 'finalized'
                                 then coalesce(r.actual_cost_usd_micros, r.estimated_cost_usd_micros)
                               else r.estimated_cost_usd_micros end), 0)::bigint
        into v_logical_request_liability
      from public.ai_budget_reservations r
      where r.logical_request_id = v_logical_request_id
        and r.user_id = p_user_id
        and r.status in ('reserved', 'finalized')
        and (v_limit.scope_type = 'global'
          or (v_limit.scope_type = 'organization' and r.organization_id = v_limit.organization_id)
          or (v_limit.scope_type = 'tier' and r.tier_id = v_limit.tier_id)
          or (v_limit.scope_type = 'user' and r.user_id = v_limit.user_id));
      if v_logical_request_liability + p_estimated_cost_usd_micros > v_limit.per_request_limit_usd_micros then
        return jsonb_build_object('allowed', false, 'code', 'AI_REQUEST_CAP', 'scope', v_limit.scope_type,
          'limit_usd_micros', v_limit.per_request_limit_usd_micros,
          'logical_request_liability_usd_micros', v_logical_request_liability,
          'idempotent', false);
      end if;
    end if;
    select coalesce(sum(case when status = 'finalized' then coalesce(actual_cost_usd_micros, estimated_cost_usd_micros)
                             else estimated_cost_usd_micros end), 0)::bigint
      into v_spent
    from public.ai_budget_reservations r
    where r.period_start = v_period
      and r.status in ('reserved', 'finalized')
      and (v_limit.scope_type = 'global'
        or (v_limit.scope_type = 'organization' and r.organization_id = v_limit.organization_id)
        or (v_limit.scope_type = 'tier' and r.tier_id = v_limit.tier_id)
        or (v_limit.scope_type = 'user' and r.user_id = v_limit.user_id));
    if v_limit.hard_stop and v_spent + p_estimated_cost_usd_micros > v_limit.monthly_limit_usd_micros then
      return jsonb_build_object('allowed', false, 'code', 'AI_MONTHLY_BUDGET', 'scope', v_limit.scope_type,
        'limit_usd_micros', v_limit.monthly_limit_usd_micros, 'spent_usd_micros', v_spent, 'idempotent', false);
    end if;
  end loop;
  if not v_global_seen then
    return jsonb_build_object('allowed', false, 'code', 'AI_GLOBAL_BUDGET_NOT_CONFIGURED', 'idempotent', false);
  end if;

  insert into public.ai_budget_reservations (
    request_id, organization_id, user_id, tier_id, feature_key, model_id, policy_id,
    estimated_cost_usd_micros, estimated_tokens, period_start, expires_at
  ) values (
    p_request_id, p_organization_id, p_user_id, p_tier_id, p_feature_key, p_model_id, p_policy_id,
    p_estimated_cost_usd_micros, p_estimated_tokens, v_period, now() + make_interval(secs => p_ttl_seconds)
  ) returning * into v_reservation;
  return jsonb_build_object('allowed', true, 'reservation_id', v_reservation.id, 'status', v_reservation.status,
    'request_id', v_reservation.request_id, 'reserved_cost_usd_micros', v_reservation.estimated_cost_usd_micros,
    'expires_at', v_reservation.expires_at, 'idempotent', false);
end;
$$;
