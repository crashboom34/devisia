-- Isolated Plans & Métrés candidate. Inputs describe purchasing and labour, never a price.
alter table public.plan_measurements drop constraint plan_measurements_kind_check;
alter table public.plan_measurements add constraint plan_measurements_kind_check
  check (kind in ('length','area','count','volume') and (kind <> 'volume' or unit = 'm³'));
alter table public.plan_quote_proposals add column pricing_inputs jsonb not null default '{}'::jsonb;

create function private.plan_pricing_basis(q numeric, u text, inputs jsonb)
returns jsonb language plpgsql immutable set search_path='' as $$
declare field record; waste numeric; pack numeric; rate numeric; purchasing numeric;
begin
  if jsonb_typeof(inputs) is distinct from 'object' then raise exception 'Invalid pricing inputs' using errcode='22023'; end if;
  for field in select * from jsonb_each(inputs) loop
    if field.key not in ('wastePercent','packSize','unitsPerHour') or jsonb_typeof(field.value) <> 'number' then
      raise exception 'Unknown pricing parameter' using errcode='22023';
    end if;
    if (field.value::text)::numeric <> round((field.value::text)::numeric,6)
      or (field.value::text)::numeric < 0 or (field.value::text)::numeric > 1000000 then
      raise exception 'Pricing parameter outside supported range' using errcode='22023';
    end if;
  end loop;
  waste := (inputs->>'wastePercent')::numeric;
  pack := (inputs->>'packSize')::numeric;
  rate := (inputs->>'unitsPerHour')::numeric;
  if waste>100 or pack=0 or rate=0 then raise exception 'Invalid purchasing or productivity parameter' using errcode='22023'; end if;
  purchasing := q*(1+waste/100);
  if pack is not null then purchasing := ceil(purchasing/pack)*pack; end if;
  return jsonb_build_object('validatedQuantity',q,'unit',u,'inputs',inputs,
    'procurementQuantity',round(purchasing,6),'laborHours',round(q/rate,6));
end;
$$;
revoke all on function private.plan_pricing_basis(numeric,text,jsonb) from public,anon,authenticated;

create function public.create_plan_quote_proposal(p_project_id uuid,p_measurement_ids uuid[],p_operation_key uuid,p_pricing_inputs jsonb)
returns public.plan_quote_proposals language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  actor uuid := auth.uid(); org uuid; proposal public.plan_quote_proposals%rowtype;
begin
  select organization_id into org from public.projects where id=p_project_id;
  if actor is null or org is null or not private.is_org_admin(org) then raise exception 'Project administration required' using errcode='42501'; end if;
  if not private.plan_measurement_enabled() then raise exception 'Plans and measurements are disabled' using errcode='55000'; end if;
  if p_operation_key is null or coalesce(cardinality(p_measurement_ids),0) not between 1 and 200
    or jsonb_typeof(p_pricing_inputs) is distinct from 'object' or octet_length(p_pricing_inputs::text)>60000 then
    raise exception 'Invalid proposal' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(org::text||p_operation_key::text,7519));
  select * into proposal from public.plan_quote_proposals where organization_id=org and operation_key=p_operation_key;
  if found then
    if proposal.project_id<>p_project_id or proposal.pricing_inputs<>p_pricing_inputs or
      (select array_agg(measurement_id order by measurement_id) from public.plan_quote_proposal_items where proposal_id=proposal.id)
        is distinct from (select array_agg(x order by x) from unnest(p_measurement_ids) x) then
      raise exception 'Operation key already used for a different proposal' using errcode='23505';
    end if;
    return proposal;
  end if;
  if exists(select from jsonb_object_keys(p_pricing_inputs) k where not exists(select from unnest(p_measurement_ids) m where m::text=k)) then
    raise exception 'Pricing inputs must reference selected measurements' using errcode='22023';
  end if;
  insert into public.plan_quote_proposals(organization_id,project_id,operation_key,created_by,pricing_inputs)
    values(org,p_project_id,p_operation_key,actor,p_pricing_inputs) returning * into proposal;
  insert into public.plan_quote_proposal_items(proposal_id,measurement_id,organization_id,project_id,label,quantity,unit,category,source)
  select proposal.id,m.id,org,p_project_id,m.label,m.quantity,m.unit,
    coalesce(nullif(btrim(m.source->>'lot'),''),'Autre'),
    jsonb_build_object('documentVersionId',m.document_version_id,'documentId',v.document_id,
      'documentFileName',d.original_file_name,'documentVersion',v.version_number,
      'page',m.page_number,'method',m.method,'geometry',m.source,'assumptions',m.assumptions)
  from public.plan_measurements m join public.plan_document_versions v on v.id=m.document_version_id
  join public.plan_documents d on d.id=v.document_id
  where m.id=any(p_measurement_ids) and m.organization_id=org and m.project_id=p_project_id
    and m.status='validated' and v.deleted_at is null and d.deleted_at is null
  order by m.id for share of m,v,d;
  if (select count(*) from public.plan_quote_proposal_items where proposal_id=proposal.id)<>cardinality(p_measurement_ids) then
    raise exception 'All selected measurements must be validated in this project' using errcode='23514';
  end if;
  perform private.plan_pricing_basis(i.quantity,i.unit,p_pricing_inputs->i.measurement_id::text)
    from public.plan_quote_proposal_items i where i.proposal_id=proposal.id and p_pricing_inputs ? i.measurement_id::text;
  return proposal;
end;
$$;
revoke all on function public.create_plan_quote_proposal(uuid,uuid[],uuid,jsonb) from public,anon;
grant execute on function public.create_plan_quote_proposal(uuid,uuid[],uuid,jsonb) to authenticated;

-- Keep pre-existing callers and in-flight proposals compatible.
create or replace function public.create_plan_quote_proposal(p_project_id uuid,p_measurement_ids uuid[],p_operation_key uuid)
returns public.plan_quote_proposals language sql security invoker set search_path='' as $$
  select * from public.create_plan_quote_proposal(p_project_id,p_measurement_ids,p_operation_key,'{}'::jsonb);
$$;

create or replace function public.apply_plan_quote_proposal(p_project_id uuid,p_proposal_id uuid,p_operation_key uuid)
returns public.estimates language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_user uuid := auth.uid(); v_proposal public.plan_quote_proposals%rowtype; v_estimate public.estimates%rowtype; v_categories jsonb;
begin
  select * into v_proposal from public.plan_quote_proposals where id=p_proposal_id and project_id=p_project_id for update;
  if v_user is null or v_proposal.id is null or not private.is_org_admin(v_proposal.organization_id) then raise exception 'Proposal administration required' using errcode='42501'; end if;
  if not private.plan_measurement_enabled() then raise exception 'Plans and measurements are disabled' using errcode='55000'; end if;
  if p_operation_key is null then raise exception 'Application operation key required' using errcode='22023'; end if;
  if v_proposal.status='applied' then
    if v_proposal.application_operation_key is distinct from p_operation_key then raise exception 'Proposal already applied' using errcode='23505'; end if;
    select * into v_estimate from public.estimates where id=v_proposal.estimate_id; return v_estimate;
  end if;
  if v_proposal.status <> 'draft' then raise exception 'Proposal is not applicable' using errcode='55000'; end if;
  if exists(
    select 1 from public.plan_quote_proposal_items i
    join public.plan_measurements m on m.id=i.measurement_id
    join public.plan_document_versions v on v.id=m.document_version_id
    join public.plan_documents d on d.id=v.document_id
    where i.proposal_id=v_proposal.id and (
      v.deleted_at is not null or d.deleted_at is not null or m.status <> 'validated' or m.project_id <> v_proposal.project_id or m.organization_id <> v_proposal.organization_id
      or row(m.label,m.quantity,m.unit) is distinct from row(i.label,i.quantity,i.unit)
      or i.category is distinct from coalesce(nullif(btrim(m.source->>'lot'),''),'Autre')
      or jsonb_build_object(
        'documentVersionId',m.document_version_id,'documentId',v.document_id,
        'documentFileName',d.original_file_name,'documentVersion',v.version_number,
        'page',m.page_number,'method',m.method,'geometry',m.source,'assumptions',m.assumptions
      ) is distinct from i.source
    )
  ) then raise exception 'Proposal measurements changed and must be regenerated' using errcode='55000'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'name',grouped.category,
    'description','Quantites validees issues des plans. Prix a completer.',
    'subtotal_ht',0,'subtotal_tva',0,'subtotal_ttc',0,'items',grouped.items
  ) order by grouped.category),'[]'::jsonb) into v_categories
  from (
    select i.category,jsonb_agg(jsonb_build_object(
      'cost_line_key',i.measurement_id::text,
      'reference',concat(i.source->>'documentFileName',' - v',i.source->>'documentVersion',' - p.',i.source->>'page'),
      'poste',i.label,'description','Source tracee dans Plans et Metres','quantity',i.quantity,'unit',i.unit,
      'unit_price_ht',0,'amount_ht',0,'tva_percent',i.vat_percent,'tva_amount',0,'amount_ttc',0,
      'plan_measurement_id',i.measurement_id,'plan_source',i.source
    ) order by i.id) as items
    from public.plan_quote_proposal_items i where i.proposal_id=v_proposal.id
    group by i.category
  ) grouped;
  insert into public.estimates(project_id,organization_id,user_id,estimate_kind,scenario_type,quote_status,is_active,
    estimate_data,categories,line_items,total_amount,total_ht,total_tva,total_ttc,quote_title,scenario_justification)
  values(v_proposal.project_id,v_proposal.organization_id,v_user,'quote','standard','draft',false,
    jsonb_build_object('origin','plan_measurements','proposalId',v_proposal.id,'requiresPricing',true,
      'pricingPreparation',(select jsonb_object_agg(i.measurement_id::text,
        private.plan_pricing_basis(i.quantity,i.unit,coalesce(v_proposal.pricing_inputs->i.measurement_id::text,'{}'::jsonb)))
        from public.plan_quote_proposal_items i where i.proposal_id=v_proposal.id)),
    v_categories,'[]'::jsonb,0,0,0,0,'Proposition issue des metres','Prix a completer avant envoi au client.')
  returning * into v_estimate;
  update public.plan_quote_proposals set status='applied',estimate_id=v_estimate.id,application_operation_key=p_operation_key,applied_at=now()
  where id=v_proposal.id;
  return v_estimate;
end;
$$;
