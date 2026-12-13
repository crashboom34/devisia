-- Compute the existing confirmation state in batches across the target organizations.
-- Keep the payload and private function contract consumed by commercial_run_change.
create or replace function private.commercial_impact_state(p_scope uuid[], p_at timestamptz)
returns jsonb language sql stable set search_path='' as $$
  with recursive lineage(root,leaf,depth,visited,cycle) as (
    select feature_key,feature_key,0,array[feature_key],false from private.beta_features where editable
    union all
    select l.root,parent.feature_key,l.depth+1,l.visited||parent.feature_key,parent.feature_key=any(l.visited)
    from lineage l join private.beta_features child on child.feature_key=l.leaf
    join private.beta_features parent on parent.feature_key in (child.parent_feature_key,child.secondary_parent_feature_key)
    where not l.cycle
  ), features as materialized (
    select f.* from private.beta_features f where f.feature_key in (select leaf from lineage)
  ), companies as materialized (
    select o.id,t.id as tier_id,t.name as tier
    from public.organizations o
    left join public.subscription_tiers t on t.id=private.organization_tier_id(o.id) and t.is_active
    where o.id=any(p_scope)
  ), active_campaigns as materialized (
    select * from private.commercial_campaigns c
    where c.revoked_at is null and c.starts_at<=p_at and (c.expires_at is null or p_at<c.expires_at)
  ), targets as materialized (
    select company.id as organization_id,company.tier,c.id as campaign_id
    from companies company cross join active_campaigns c
    where private.commercial_campaign_targets(c,company.id,company.tier)
  ), upgrade_entitlements as materialized (
    select u.upgrade_tier,f.feature_key
    from (select distinct upgrade_tier from active_campaigns where action='upgrade') u
    join public.subscription_tiers t on t.name=u.upgrade_tier
    cross join features f
    where f.editable and private.commercial_tier_feature_enabled(t.id,f.feature_key)
  ), campaign_rights as (
    select target.organization_id,f.feature_key,
      bool_or(c.action='deny') as denied,bool_or(c.action<>'deny') as allowed
    from targets target join active_campaigns c on c.id=target.campaign_id
    join features f on f.editable and (
      (c.action in ('allow','deny') and c.feature_keys @> array[f.feature_key])
      or (c.action='upgrade' and array_position(array['starter','business','pro'],c.upgrade_tier)
        > array_position(array['starter','business','pro'],target.tier)
        and exists(select from upgrade_entitlements u where u.upgrade_tier=c.upgrade_tier and u.feature_key=f.feature_key))
    ) group by target.organization_id,f.feature_key
  ), bonus as (
    select target.organization_id,least(25,sum(c.quota_bonus))::integer as bonus_count
    from targets target join active_campaigns c on c.id=target.campaign_id
    where c.action='quota_bonus' and c.quota_key='ai_estimate_generations'
    group by target.organization_id
  ), settings as materialized (
    select private.plan_measurement_enabled() as plans_enabled,
      exists(select from private.beta_features where feature_key='plans_metres' and mode='beta') as plans_in_beta
  ), direct as materialized (
    select company.id as organization_id,f.feature_key,case
      when p_at is null or not f.available or f.mode='closed' or (f.requires_plans_switch and not settings.plans_enabled) then false
      when personal.effect is not null then personal.effect='allow'
      when campaign.denied then false
      when campaign.allowed then true
      when acquired.feature_key is not null then true
      when f.mode='commercial' and (f.base_access or coalesce(entitlement.enabled,false)) then true
      else f.feature_key in ('plan_local_ocr','plan_auto_takeoff') and settings.plans_in_beta
    end as enabled
    from companies company cross join features f cross join settings
    left join private.beta_organization_access access on access.organization_id=company.id and access.feature_key=f.feature_key
    left join lateral (
      select current_access.effect from private.commercial_override_at(access,f.mode,p_at) current_access
      where access.organization_id is not null
    ) personal on true
    left join campaign_rights campaign on campaign.organization_id=company.id and campaign.feature_key=f.feature_key
    left join private.commercial_acquired_rights acquired on acquired.organization_id=company.id and acquired.tier_id=company.tier_id
      and acquired.feature_key=f.feature_key and f.mode='commercial' and acquired.starts_at<=p_at
    left join public.feature_entitlements entitlement on entitlement.tier_id=company.tier_id and entitlement.feature_key=f.feature_key
  ), inherited as (
    select d.organization_id,l.root,bool_and(d.enabled and not l.cycle) as enabled
    from direct d join lineage l on l.leaf=d.feature_key group by d.organization_id,l.root
  ), rights as (
    select organization_id,jsonb_agg(root order by root) filter(where enabled) as feature_keys
    from inherited group by organization_id
  )
  select coalesce(jsonb_object_agg(c.id::text,jsonb_build_object('features',coalesce(r.feature_keys,'[]'::jsonb),
    'quota_bonus',coalesce(b.bonus_count,0))),'{}'::jsonb)
  from companies c left join rights r on r.organization_id=c.id left join bonus b on b.organization_id=c.id;
$$;
