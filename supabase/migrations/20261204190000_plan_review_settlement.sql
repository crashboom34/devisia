-- Store the validated visual observations and record their usage in the same transaction.
create function public.settle_plan_visual_review(p_claim uuid,p_review jsonb,p_receipt jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare reservation uuid := (p_receipt->>'p_reservation_id')::uuid; saved boolean;
begin
  if p_receipt->>'p_status' is distinct from 'success' or p_receipt->>'p_provider_key' is distinct from 'openai'
    or jsonb_typeof(p_review->'observations') is distinct from 'array' or jsonb_typeof(p_review->'questions') is distinct from 'array'
    or octet_length(p_review::text)>24000 then
    raise exception 'Invalid visual settlement' using errcode='22023';
  end if;
  if not exists(
    select from public.ai_budget_reservations r join public.plan_page_analysis_cache c on c.id=p_claim
    join public.plan_document_versions v on v.id=c.version_id and v.project_id=c.project_id
    where r.id=reservation and r.request_id=p_claim::text||':0' and r.user_id=c.actor_id
      and r.organization_id=v.organization_id and r.feature_key='plan_analysis'
      and (c.result is null or c.result=p_review)
  ) then raise exception 'Visual reservation mismatch' using errcode='42501'; end if;
  perform public.finalize_ai_usage(
    reservation,'success','openai',p_receipt->>'p_provider_request_id',(p_receipt->>'p_input_tokens')::bigint,
    (p_receipt->>'p_output_tokens')::bigint,(p_receipt->>'p_cached_input_tokens')::bigint,
    (p_receipt->>'p_reasoning_tokens')::bigint,(p_receipt->>'p_actual_cost_usd_micros')::bigint,
    (p_receipt->>'p_latency_ms')::integer,null,null,p_receipt->>'p_routing_mode');
  saved := public.finish_plan_page_review(p_claim,p_review);
  return saved;
end;
$$;
revoke all on function public.settle_plan_visual_review(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.settle_plan_visual_review(uuid,jsonb,jsonb) to service_role;
