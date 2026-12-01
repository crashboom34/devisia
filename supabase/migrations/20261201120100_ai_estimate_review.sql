/*
  Persist AI proposals without replacing a reviewed quote.

  A regenerated quote is always a draft. The source lineage and activation
  decision are written in the same transaction protected by the existing
  project/scenario advisory lock.
*/
create or replace function public.replace_active_estimate(p_estimate jsonb)
returns setof public.estimates
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_project_id uuid := nullif(p_estimate ->> 'project_id', '')::uuid;
  v_user_id uuid := nullif(p_estimate ->> 'user_id', '')::uuid;
  v_organization_id uuid;
  v_scenario_type text := p_estimate ->> 'scenario_type';
  v_estimate_kind text := coalesce(nullif(p_estimate ->> 'estimate_kind', ''), 'quote');
  v_source_id uuid := nullif(p_estimate ->> 'regenerated_from_id', '')::uuid;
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

  return query select estimate.* from public.estimates as estimate where estimate.id = v_estimate_id;
end;
$$;

revoke all on function public.replace_active_estimate(jsonb) from public, anon, authenticated;
grant execute on function public.replace_active_estimate(jsonb) to service_role;
