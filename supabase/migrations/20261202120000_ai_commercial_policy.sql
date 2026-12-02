/*
  Apply the owner-approved commercial AI policy once.

  The V1 control-center migrations were already exercised in a persistent QA
  database. This corrective migration keeps their history immutable and uses a
  separate seed marker so later replays preserve every super-admin change.
*/

do $$
declare
  v_luna uuid;
  v_terra uuid;
  v_sol uuid;
  v_tier_count integer;
begin
  if exists (
    select 1
    from private.ai_control_center_seed_versions
    where version = '20261202120000'
  ) then
    return;
  end if;

  select count(*) into v_tier_count
  from public.subscription_tiers
  where name in ('starter', 'business', 'pro');
  if v_tier_count <> 3 then
    raise exception 'Starter, Business and Pro tiers are required before applying the commercial AI policy'
      using errcode = 'P0002';
  end if;

  select id into v_luna
  from public.ai_models
  where provider = 'openai' and model_id = 'gpt-6-luna';
  select id into v_terra
  from public.ai_models
  where provider = 'openai' and model_id = 'gpt-6.1-terra';
  select id into v_sol
  from public.ai_models
  where provider = 'openai' and model_id = 'gpt-6.2-sol';

  if v_luna is null or v_terra is null or v_sol is null then
    raise exception 'Commercial AI models are missing from the registry'
      using errcode = 'P0002';
  end if;

  -- The protected tier fields normally require a super-admin JWT. A migration
  -- has no end-user JWT, so suspend only that guard for the bounded seed update.
  -- The exception block also restores it for clients using autocommit.
  execute 'alter table public.subscription_tiers disable trigger protect_subscription_tier_ai_fields';

  begin

  -- The tier allowlist is the server-side admission boundary. Models remain in
  -- the administrator catalogue even when they are not admitted by a tier.
  update public.subscription_tier_ai_models allowed
  set enabled = false, is_premium = false, updated_at = now()
  where allowed.tier_id in (
    select id from public.subscription_tiers where name in ('starter', 'business', 'pro')
  );

  insert into public.subscription_tier_ai_models
    (tier_id, model_id, is_premium, enabled)
  select tier.id,
    case tier.name
      when 'starter' then v_luna
      when 'business' then v_terra
      when 'pro' then v_sol
    end,
    false,
    true
  from public.subscription_tiers tier
  where tier.name in ('starter', 'business', 'pro')
  on conflict (tier_id, model_id) do update
  set is_premium = false, enabled = true, updated_at = now();

  update public.subscription_tiers tier
  set ai_model_id = case tier.name
        when 'starter' then v_luna
        when 'business' then v_terra
        when 'pro' then v_sol
      end,
      ai_premium_model_id = null,
      ai_allow_manual_model = case when tier.name = 'business' then true else false end,
      ai_max_reasoning_effort = case
        when tier.name = 'pro' and tier.ai_max_reasoning_effort in ('none', 'minimal') then 'low'
        else tier.ai_max_reasoning_effort
      end,
      updated_at = now()
  where tier.name in ('starter', 'business', 'pro');

  -- Existing rules can have separate complexity bands. Keep their operational
  -- limits while removing every lower-tier or cross-provider route and fallback.
  update public.plan_ai_policies policy
  set primary_model_id = case tier.name
        when 'starter' then v_luna
        when 'business' then v_terra
        when 'pro' then v_sol
      end,
      fallback_model_id = null,
      reasoning_effort = case
        when tier.name = 'pro' and policy.reasoning_effort in ('none', 'minimal') then 'low'
        else policy.reasoning_effort
      end,
      updated_at = now()
  from public.subscription_tiers tier
  where policy.tier_id = tier.id
    and tier.name in ('starter', 'business', 'pro');

  -- A catch-all rule covers every entitled task that did not have a rule yet.
  -- Future consumers still need product code before becoming usable.
  insert into public.plan_ai_policies (
    tier_id, task_type, complexity_min, complexity_max,
    primary_model_id, fallback_model_id, reasoning_effort,
    max_output_tokens, priority, enabled, routing_mode,
    required_capabilities
  )
  select entitlement.tier_id,
    entitlement.feature_key,
    1,
    3,
    case tier.name
      when 'starter' then v_luna
      when 'business' then v_terra
      when 'pro' then v_sol
    end,
    null,
    'low',
    6000,
    100,
    true,
    'automatic',
    case
      when entitlement.feature_key in ('classification', 'quote_generation', 'quote_review')
        then '{"structured_outputs":true}'::jsonb
      else '{}'::jsonb
    end
  from public.feature_entitlements entitlement
  join public.subscription_tiers tier on tier.id = entitlement.tier_id
  where tier.name in ('starter', 'business', 'pro')
    and entitlement.enabled
    and not exists (
      select 1
      from public.plan_ai_policies existing
      where existing.tier_id = entitlement.tier_id
        and existing.task_type = entitlement.feature_key
    );

  insert into private.ai_control_center_seed_versions(version)
  values ('20261202120000');
  exception when others then
    execute 'alter table public.subscription_tiers enable trigger protect_subscription_tier_ai_fields';
    raise;
  end;

  execute 'alter table public.subscription_tiers enable trigger protect_subscription_tier_ai_fields';
end;
$$;

-- Direct policy writes remain possible for the super-admin panel, but a rule
-- cannot point outside the current server-side tier allowlist.
create or replace function private.enforce_ai_policy_model_entitlements()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.subscription_tier_ai_models allowed
    where allowed.tier_id = new.tier_id
      and allowed.model_id = new.primary_model_id
      and allowed.enabled
  ) then
    raise exception 'Primary model is not enabled for this subscription tier'
      using errcode = '23514';
  end if;
  if new.fallback_model_id is not null and not exists (
    select 1
    from public.subscription_tier_ai_models allowed
    where allowed.tier_id = new.tier_id
      and allowed.model_id = new.fallback_model_id
      and allowed.enabled
  ) then
    raise exception 'Fallback model is not enabled for this subscription tier'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_ai_policy_model_entitlements on public.plan_ai_policies;
create trigger enforce_ai_policy_model_entitlements
before insert or update of tier_id, primary_model_id, fallback_model_id, enabled
on public.plan_ai_policies
for each row
when (new.enabled)
execute function private.enforce_ai_policy_model_entitlements();
