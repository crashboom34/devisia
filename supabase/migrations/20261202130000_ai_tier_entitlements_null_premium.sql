/*
  Keep an empty premium model compatible with the non-null tier allowlist.

  The immutable 20261201120000 function used `model_id = null`, which yields
  null and violates subscription_tier_ai_models.is_premium NOT NULL. Replace
  only that RPC; all tables, values, policies and grants stay unchanged.
*/

create or replace function public.admin_update_tier_ai_entitlements(
  p_tier_id uuid,
  p_default_model_id uuid,
  p_premium_model_id uuid,
  p_allowed_model_ids uuid[],
  p_max_reasoning text,
  p_request_limit bigint,
  p_token_limit bigint,
  p_budget_usd_micros bigint,
  p_allow_manual boolean
)
returns jsonb language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_allowed uuid[];
  v_valid_count integer;
begin
  if not public.is_super_admin() then
    raise exception 'Super administrator access required' using errcode = '42501';
  end if;
  if p_max_reasoning not in ('none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max')
     or p_request_limit is not null and p_request_limit < 0
     or p_token_limit is not null and p_token_limit < 0
     or p_budget_usd_micros is not null and p_budget_usd_micros < 0 then
    raise exception 'Invalid AI tier limits' using errcode = '22023';
  end if;
  select array_agg(distinct model_id order by model_id) into v_allowed
  from unnest(p_allowed_model_ids) model_id where model_id is not null;
  if v_allowed is null or not p_default_model_id = any(v_allowed)
     or (p_premium_model_id is not null and not p_premium_model_id = any(v_allowed)) then
    raise exception 'Default and premium models must belong to the allowed list' using errcode = '22023';
  end if;
  perform 1 from public.subscription_tiers where id = p_tier_id for update;
  if not found then raise exception 'Subscription tier not found' using errcode = 'P0002'; end if;
  perform 1
  from public.ai_models model
  join public.ai_providers provider on provider.key = model.provider
  where model.id = any(v_allowed) and model.is_active and model.availability = 'available' and provider.is_active
  for share of model, provider;
  select count(*) into v_valid_count
  from public.ai_models model
  join public.ai_providers provider on provider.key = model.provider
  where model.id = any(v_allowed) and model.is_active and model.availability = 'available' and provider.is_active;
  if v_valid_count <> cardinality(v_allowed) then
    raise exception 'Every allowed model must be active and available through an active provider' using errcode = '22023';
  end if;
  update public.subscription_tiers set
    ai_model_id = p_default_model_id,
    ai_premium_model_id = p_premium_model_id,
    ai_max_reasoning_effort = p_max_reasoning,
    ai_monthly_request_limit = p_request_limit,
    ai_monthly_token_limit = p_token_limit,
    ai_monthly_budget_usd_micros = p_budget_usd_micros,
    ai_allow_manual_model = p_allow_manual,
    updated_at = now()
  where id = p_tier_id;
  update public.subscription_tier_ai_models set enabled = false where tier_id = p_tier_id;
  insert into public.subscription_tier_ai_models(tier_id, model_id, is_premium, enabled)
  select p_tier_id, model_id, coalesce(model_id = p_premium_model_id, false), true
  from unnest(v_allowed) model_id
  on conflict (tier_id, model_id) do update set
    is_premium = excluded.is_premium, enabled = true, updated_at = now();
  return jsonb_build_object(
    'tier_id', p_tier_id,
    'default_model_id', p_default_model_id,
    'premium_model_id', p_premium_model_id,
    'allowed_model_ids', to_jsonb(v_allowed),
    'max_reasoning_effort', p_max_reasoning,
    'monthly_request_limit', p_request_limit,
    'monthly_token_limit', p_token_limit,
    'monthly_budget_usd_micros', p_budget_usd_micros,
    'allow_manual_model', p_allow_manual
  );
end;
$$;

revoke all on function public.admin_update_tier_ai_entitlements(uuid,uuid,uuid,uuid[],text,bigint,bigint,bigint,boolean)
  from public, anon, service_role;
grant execute on function public.admin_update_tier_ai_entitlements(uuid,uuid,uuid,uuid[],text,bigint,bigint,bigint,boolean)
  to authenticated;
