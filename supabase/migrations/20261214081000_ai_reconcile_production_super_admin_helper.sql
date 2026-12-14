-- Keep stale-reservation reconciliation compatible with the helper exposed in production.
-- Production defines public.is_super_admin() without an argument; the original function called
-- public.is_super_admin(v_actor) and failed with 42883 before any reservation was changed.
create or replace function public.admin_reconcile_stale_ai_reservation(
  p_reservation_id uuid,
  p_resolution text,
  p_evidence_reference text,
  p_usage_status text default null,
  p_routing_mode text default 'automatic',
  p_input_tokens bigint default 0,
  p_output_tokens bigint default 0,
  p_cached_input_tokens bigint default 0,
  p_reasoning_tokens bigint default 0,
  p_actual_cost_usd_micros bigint default null
)
returns jsonb language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_actor uuid := (select auth.uid());
  v_existing public.ai_budget_reconciliations%rowtype;
  v_reservation public.ai_budget_reservations%rowtype;
  v_reconciliation public.ai_budget_reconciliations%rowtype;
  v_usage_event_id uuid;
  v_provider_key text;
  v_terminal_status text;
  v_normalized_cost bigint := coalesce(p_actual_cost_usd_micros, 0);
begin
  if v_actor is null or not public.is_super_admin() then
    raise exception 'Super administrator access required' using errcode = '42501';
  end if;
  if p_resolution not in ('confirmed_not_dispatched', 'confirmed_observed')
     or p_evidence_reference is null
     or char_length(p_evidence_reference) not between 3 and 200
     or p_evidence_reference !~ '^[A-Za-z0-9][A-Za-z0-9._:/-]+$'
     or least(p_input_tokens, p_output_tokens, p_cached_input_tokens, p_reasoning_tokens, v_normalized_cost) < 0
     or p_cached_input_tokens > p_input_tokens
     or p_reasoning_tokens > p_output_tokens then
    raise exception 'Invalid AI reservation reconciliation' using errcode = '22023';
  end if;

  perform 1 from public.ai_system_settings where id = true for update;
  if not found then raise exception 'AI settings not configured' using errcode = '55000'; end if;

  select * into v_existing from public.ai_budget_reconciliations
  where reservation_id = p_reservation_id;
  if found then
    if (v_existing.resolution, v_existing.evidence_reference, v_existing.usage_status,
        v_existing.routing_mode, v_existing.input_tokens, v_existing.output_tokens,
        v_existing.cached_input_tokens, v_existing.reasoning_tokens, v_existing.actual_cost_usd_micros)
       is distinct from
       (p_resolution, p_evidence_reference, p_usage_status,
        case when p_resolution = 'confirmed_observed' then p_routing_mode else null end,
        p_input_tokens, p_output_tokens, p_cached_input_tokens, p_reasoning_tokens, v_normalized_cost) then
      raise exception 'AI reconciliation idempotency conflict' using errcode = '23505';
    end if;
    return jsonb_build_object(
      'reconciliation_id', v_existing.id,
      'reservation_id', v_existing.reservation_id,
      'resolution', v_existing.resolution,
      'terminal_status', v_existing.terminal_status,
      'evidence_reference', v_existing.evidence_reference,
      'usage_event_id', v_existing.usage_event_id,
      'idempotent', true
    );
  end if;

  select * into v_reservation from public.ai_budget_reservations
  where id = p_reservation_id for update;
  if not found then raise exception 'AI reservation not found' using errcode = 'P0002'; end if;
  if v_reservation.status <> 'reserved' then
    raise exception 'AI reservation is already terminal' using errcode = '55000';
  end if;
  if v_reservation.expires_at > now() then
    raise exception 'AI reservation is not stale' using errcode = '55000';
  end if;

  if p_resolution = 'confirmed_not_dispatched' then
    if p_usage_status is not null or p_actual_cost_usd_micros is not null
       or p_input_tokens <> 0 or p_output_tokens <> 0 or p_cached_input_tokens <> 0 or p_reasoning_tokens <> 0 then
      raise exception 'A non-dispatched reservation cannot contain usage' using errcode = '22023';
    end if;
    v_terminal_status := 'released';
    update public.ai_budget_reservations set
      status = 'released',
      actual_tokens = 0,
      actual_cost_usd_micros = 0,
      release_reason = 'operator_reconciled:' || p_evidence_reference,
      finalized_at = now()
    where id = p_reservation_id;
  else
    if p_usage_status not in ('success', 'error', 'timeout', 'rate_limited', 'cancelled')
       or p_routing_mode not in ('manual', 'automatic', 'economic', 'performance')
       or p_actual_cost_usd_micros is null then
      raise exception 'Observed usage requires status, routing and cost' using errcode = '22023';
    end if;
    select provider into v_provider_key from public.ai_models where id = v_reservation.model_id;
    if v_provider_key is null then raise exception 'AI reservation model not found' using errcode = 'P0002'; end if;
    insert into public.ai_usage_events (
      reservation_id, request_id, organization_id, user_id, tier_id, feature_key, routing_mode,
      provider_key, model_id, status, input_tokens, output_tokens, cached_input_tokens,
      reasoning_tokens, total_tokens, estimated_cost_usd_micros, actual_cost_usd_micros,
      latency_ms, error_code, error_message
    ) values (
      v_reservation.id, v_reservation.request_id, v_reservation.organization_id, v_reservation.user_id,
      v_reservation.tier_id, v_reservation.feature_key, p_routing_mode, v_provider_key,
      v_reservation.model_id, p_usage_status, p_input_tokens, p_output_tokens, p_cached_input_tokens,
      p_reasoning_tokens, p_input_tokens + p_output_tokens, v_reservation.estimated_cost_usd_micros,
      p_actual_cost_usd_micros, null, 'operator_reconciled', null
    ) returning id into v_usage_event_id;
    v_terminal_status := 'finalized';
    update public.ai_budget_reservations set
      status = 'finalized',
      actual_tokens = p_input_tokens + p_output_tokens,
      actual_cost_usd_micros = p_actual_cost_usd_micros,
      finalized_at = now()
    where id = p_reservation_id;
  end if;

  insert into public.ai_budget_reconciliations (
    reservation_id, resolution, terminal_status, evidence_reference, usage_status, routing_mode,
    input_tokens, output_tokens, cached_input_tokens, reasoning_tokens, actual_cost_usd_micros,
    usage_event_id, operator_user_id
  ) values (
    p_reservation_id, p_resolution, v_terminal_status, p_evidence_reference,
    case when p_resolution = 'confirmed_observed' then p_usage_status else null end,
    case when p_resolution = 'confirmed_observed' then p_routing_mode else null end,
    p_input_tokens, p_output_tokens, p_cached_input_tokens, p_reasoning_tokens, v_normalized_cost,
    v_usage_event_id, v_actor
  ) returning * into v_reconciliation;

  return jsonb_build_object(
    'reconciliation_id', v_reconciliation.id,
    'reservation_id', v_reconciliation.reservation_id,
    'resolution', v_reconciliation.resolution,
    'terminal_status', v_reconciliation.terminal_status,
    'evidence_reference', v_reconciliation.evidence_reference,
    'usage_event_id', v_reconciliation.usage_event_id,
    'idempotent', false
  );
end;
$$;

revoke all on function public.admin_reconcile_stale_ai_reservation(uuid,text,text,text,text,bigint,bigint,bigint,bigint,bigint)
  from public, anon;
grant execute on function public.admin_reconcile_stale_ai_reservation(uuid,text,text,text,text,bigint,bigint,bigint,bigint,bigint)
  to authenticated;
