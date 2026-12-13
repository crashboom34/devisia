-- Protect the approved V1.3.7 routing without seeding, deactivating or rewriting any row.
-- Both isolated and production inventories have no Business/Sol grant. A changed
-- baseline (including a newly approved exception) must be reviewed, never overwritten.
-- One statement on every runner. In particular, a bare LOCK TABLE outside a
-- block raises 25P01 with the hosted CLI. Do not rely on an outer transaction.
do $install_routes$
begin
lock table public.subscription_tiers,public.subscription_tier_ai_models,public.plan_ai_policies,public.ai_models
  in share row exclusive mode;

create function private.workspace_ai_model_matches(p_tier text,p_model uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(
    select 1 from public.ai_models m where m.id=p_model and m.provider='openai'
      and m.model_id=case p_tier when 'starter' then 'gpt-6-luna'
        when 'business' then 'gpt-6.1-terra' when 'pro' then 'gpt-6.2-sol' end
  );
$$;
revoke all on function private.workspace_ai_model_matches(text,uuid) from public,anon,authenticated,service_role;

-- Hold the configuration lock through the baseline check and trigger installation.
  if (select count(*) from public.subscription_tiers where name in ('starter','business','pro'))<>3
    or exists (
      select from public.subscription_tiers t where t.name in ('starter','business','pro') and (
        not private.workspace_ai_model_matches(t.name,t.ai_model_id) or t.ai_premium_model_id is not null
        or not exists(select from public.subscription_tier_ai_models a
          where a.tier_id=t.id and a.enabled and a.model_id=t.ai_model_id)
        or exists(select from public.subscription_tier_ai_models a where a.tier_id=t.id and a.enabled
          and not private.workspace_ai_model_matches(t.name,a.model_id))
        or exists(select from public.plan_ai_policies p where p.tier_id=t.id and p.enabled
          and (not private.workspace_ai_model_matches(t.name,p.primary_model_id)
            or (p.fallback_model_id is not null and not private.workspace_ai_model_matches(t.name,p.fallback_model_id))))
      )
    ) then
    raise exception 'Commercial model baseline changed, review before applying' using errcode='23514';
  end if;

-- Runs under a fixed search path so the inspection never needs additional client grants.
create function private.guard_workspace_ai_route()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  tier_name text;
begin
  if tg_table_name='subscription_tiers' then
    if tg_op='UPDATE' and old.name in ('starter','business','pro') and new.name is distinct from old.name then
      raise exception 'Commercial tier identity is protected' using errcode='23514';
    end if;
    if new.name in ('starter','business','pro') and
       (not private.workspace_ai_model_matches(new.name,new.ai_model_id) or new.ai_premium_model_id is not null) then
      raise exception 'Commercial default model mismatch' using errcode='23514';
    end if;
    return new;
  end if;
  select name into tier_name from public.subscription_tiers where id=new.tier_id for share;
  if tier_name not in ('starter','business','pro') then return new; end if;
  if tg_table_name='subscription_tier_ai_models' then
    if new.enabled and not private.workspace_ai_model_matches(tier_name,new.model_id) then
      raise exception 'Commercial model is not authorized for this tier' using errcode='23514';
    end if;
  elsif tg_table_name='plan_ai_policies' then
    if new.enabled and (not private.workspace_ai_model_matches(tier_name,new.primary_model_id)
      or (new.fallback_model_id is not null and not private.workspace_ai_model_matches(tier_name,new.fallback_model_id))) then
      raise exception 'Commercial routing policy mismatch' using errcode='23514';
    end if;
  elsif tg_table_name='ai_budget_reservations' then
    if not private.workspace_ai_model_matches(tier_name,new.model_id) then
      raise exception 'Reservation model mismatch' using errcode='42501';
    end if;
    if new.feature_key in ('classification','quote_generation','quote_review') then
      perform 1 from public.plan_ai_policies p
        where p.tier_id=new.tier_id and p.enabled and p.task_type=new.feature_key
          and (new.policy_id is null or p.id=new.policy_id)
          and new.model_id in (p.primary_model_id,p.fallback_model_id)
        for share;
      if not found then raise exception 'No matching commercial AI policy' using errcode='42501'; end if;
    end if;
  end if;
  return new;
end $$;
revoke all on function private.guard_workspace_ai_route() from public,anon,authenticated,service_role;
create trigger guard_workspace_ai_defaults before insert or update of name,ai_model_id,ai_premium_model_id
  on public.subscription_tiers for each row execute function private.guard_workspace_ai_route();
create trigger guard_workspace_ai_allowlist before insert or update of tier_id,model_id,enabled
  on public.subscription_tier_ai_models for each row execute function private.guard_workspace_ai_route();
create trigger guard_workspace_ai_policies before insert or update of tier_id,primary_model_id,fallback_model_id,enabled
  on public.plan_ai_policies for each row execute function private.guard_workspace_ai_route();
-- Only new reservations. Finalisation, stale reconciliation and historical rows remain untouched.
create trigger guard_workspace_ai_reservations before insert
  on public.ai_budget_reservations for each row execute function private.guard_workspace_ai_route();

-- The audited atomic admin_update_tier_ai_entitlements is the only browser write path for this list.
revoke insert,update,delete on public.subscription_tier_ai_models from public,anon,authenticated;
revoke execute on function public.set_subscription_tier_model(uuid,uuid) from public,anon,authenticated,service_role;
end
$install_routes$;
