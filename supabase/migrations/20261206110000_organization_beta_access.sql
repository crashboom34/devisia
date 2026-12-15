-- Organization-level product rollout. Qualification, rollout mode and tier
-- entitlements are independent. The Plans global stop overrides every mode.
create table private.beta_features (
  feature_key text primary key check (feature_key ~ '^[a-z][a-z0-9_]{2,62}$'),
  mode text not null default 'closed' check (mode in ('closed','beta','commercial')),
  available boolean not null default false,
  parent_feature_key text references private.beta_features(feature_key),
  requires_plans_switch boolean not null default false,
  check (parent_feature_key is distinct from feature_key)
);

create table private.beta_organization_access (
  feature_key text not null references private.beta_features(feature_key),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  starts_at timestamptz not null,
  expires_at timestamptz,
  revoked_at timestamptz,
  primary key (feature_key, organization_id),
  check (expires_at is null or (isfinite(expires_at) and expires_at > starts_at)),
  check (revoked_at is null or revoked_at >= starts_at)
);

create table private.beta_access_audit (
  id uuid primary key default gen_random_uuid(),
  feature_key text not null references private.beta_features(feature_key),
  organization_id uuid,
  action text not null check (action in ('feature_mode_changed','access_granted','access_revoked')),
  actor_user_id uuid not null,
  reason text not null check (length(btrim(reason)) between 1 and 500),
  previous_state jsonb,
  new_state jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);

create index beta_access_audit_recent on private.beta_access_audit(created_at desc, id desc);
alter table private.beta_features enable row level security;
alter table private.beta_organization_access enable row level security;
alter table private.beta_access_audit enable row level security;
revoke all on private.beta_features, private.beta_organization_access, private.beta_access_audit
  from public, anon, authenticated, service_role;

insert into private.beta_features(feature_key,available,requires_plans_switch)
  values ('plans_metres',true,true);
insert into private.beta_features(feature_key,available,parent_feature_key) values
  ('plans_document_ai',false,'plans_metres'),
  ('plans_refinement',true,'plans_metres'),
  ('plans_purchasing',true,'plans_metres'),
  ('plans_3d',true,'plans_metres'),
  ('plans_architectural',false,'plans_metres');

-- A feature's entire lineage must be allowed. A repeated node fails closed.
-- Beta admission is organization-specific and confers no commercial rights.
create function private.organization_feature_enabled(p_organization_id uuid,p_feature_key text)
returns boolean language sql stable set search_path='' as $$
  with recursive lineage as (
    select f.*, array[f.feature_key] as visited, false as cycle
    from private.beta_features f where f.feature_key=p_feature_key
    union all
    select parent.*, child.visited||parent.feature_key, parent.feature_key=any(child.visited)
    from lineage child join private.beta_features parent on parent.feature_key=child.parent_feature_key
    where not child.cycle
  )
  select coalesce(bool_and(coalesce(
    not f.cycle and f.available and (not f.requires_plans_switch or private.plan_measurement_enabled())
    and case f.mode
      when 'beta' then a.starts_at <= statement_timestamp() and a.revoked_at is null
        and (a.expires_at is null or statement_timestamp() < a.expires_at)
      when 'commercial' then exists(
        select from public.subscription_tiers t join public.feature_entitlements e on e.tier_id=t.id
        where t.id=private.organization_tier_id(p_organization_id) and t.is_active
          and e.feature_key=f.feature_key and e.enabled)
      else false
    end,false)),false)
  from lineage f
  left join private.beta_organization_access a on a.feature_key=f.feature_key and a.organization_id=p_organization_id
  where exists(select from public.organizations where id=p_organization_id);
$$;
revoke all on function private.organization_feature_enabled(uuid,text) from public,anon,authenticated,service_role;

create function private.plan_access_for_member(p_organization_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select private.is_org_member(p_organization_id)
     and private.organization_feature_enabled(p_organization_id,'plans_metres');
$$;
revoke all on function private.plan_access_for_member(uuid) from public,anon,authenticated,service_role;
grant execute on function private.plan_access_for_member(uuid) to authenticated;

create function public.get_organization_feature_access(p_project_id uuid,p_feature_key text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select from public.projects p where p.id=p_project_id and private.is_org_member(p.organization_id)
      and private.organization_feature_enabled(p.organization_id,p_feature_key));
$$;
revoke all on function public.get_organization_feature_access(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.get_organization_feature_access(uuid,text) to authenticated;

create function private.assert_beta_access_admin()
returns uuid language plpgsql stable set search_path='' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or not public.is_super_admin(actor) then
    raise exception 'Super admin required' using errcode='42501';
  end if;
  return actor;
end;
$$;
revoke all on function private.assert_beta_access_admin() from public,anon,authenticated,service_role;

create function public.list_beta_access_admin()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform private.assert_beta_access_admin();
  return jsonb_build_object(
    'plans_globally_enabled', private.plan_measurement_enabled(),
    'features', (select coalesce(jsonb_agg(
      jsonb_build_object('feature_key',feature_key,'mode',mode,'available',available)
      order by feature_key),'[]'::jsonb) from private.beta_features),
    'organizations', (select coalesce(jsonb_agg(
      jsonb_build_object('organization_id',id,'name',name) order by name,id),'[]'::jsonb)
      from public.organizations),
    'grants', (select coalesce(jsonb_agg(to_jsonb(g) order by g.feature_key,g.organization_id),'[]'::jsonb)
      from private.beta_organization_access g),
    'audit', (select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc,a.id desc),'[]'::jsonb)
      from (select * from private.beta_access_audit order by created_at desc,id desc limit 100) a)
  );
end;
$$;

create function public.set_beta_feature_mode_admin(p_feature_key text,p_mode text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare
  actor uuid := private.assert_beta_access_admin();
  feature private.beta_features%rowtype;
  reason text := btrim(p_reason);
begin
  if p_mode is null or p_mode not in ('closed','beta','commercial')
    or reason is null or length(reason) not between 1 and 500 then
    raise exception 'Invalid rollout mode or reason' using errcode='22023';
  end if;
  select * into feature from private.beta_features where feature_key=p_feature_key for update;
  if not found or (p_mode <> 'closed' and not feature.available) then
    raise exception 'Feature unavailable' using errcode='22023';
  end if;
  if feature.mode=p_mode then return; end if;
  update private.beta_features set mode=p_mode where feature_key=p_feature_key;
  insert into private.beta_access_audit(feature_key,action,actor_user_id,reason,previous_state,new_state)
    values(p_feature_key,'feature_mode_changed',actor,reason,
      jsonb_build_object('mode',feature.mode),jsonb_build_object('mode',p_mode));
end;
$$;

create function public.set_beta_organization_access_admin(
  p_feature_key text,p_organization_id uuid,p_enabled boolean,p_reason text,p_expires_at timestamptz default null
)
returns void language plpgsql security definer set search_path='' as $$
declare
  actor uuid := private.assert_beta_access_admin();
  feature private.beta_features%rowtype;
  previous_access private.beta_organization_access%rowtype;
  new_access private.beta_organization_access%rowtype;
  changed_at timestamptz;
  reason text := btrim(p_reason);
begin
  if p_enabled is null or reason is null or length(reason) not between 1 and 500
    or (not p_enabled and p_expires_at is not null) then
    raise exception 'Invalid access parameters' using errcode='22023';
  end if;
  select * into feature from private.beta_features where feature_key=p_feature_key for update;
  if not found or (p_enabled and not feature.available) then
    raise exception 'Feature unavailable' using errcode='22023';
  end if;
  perform 1 from public.organizations where id=p_organization_id for key share;
  if not found then raise exception 'Unknown organization' using errcode='22023'; end if;

  select * into previous_access from private.beta_organization_access
  where feature_key=p_feature_key and organization_id=p_organization_id for update;
  changed_at := clock_timestamp();
  if p_enabled then
    if p_expires_at is not null and (not isfinite(p_expires_at) or p_expires_at <= changed_at) then
      raise exception 'Expiration must be in the future' using errcode='22023';
    end if;
    if previous_access.feature_key is not null and previous_access.revoked_at is null
      and previous_access.expires_at is not distinct from p_expires_at then return; end if;
    insert into private.beta_organization_access(feature_key,organization_id,starts_at,expires_at)
    values(p_feature_key,p_organization_id,changed_at,p_expires_at)
    on conflict(feature_key,organization_id) do update set
      starts_at=excluded.starts_at,expires_at=excluded.expires_at,revoked_at=null
    returning * into new_access;
  else
    if previous_access.feature_key is null or previous_access.revoked_at is not null then return; end if;
    update private.beta_organization_access set revoked_at=changed_at
    where feature_key=p_feature_key and organization_id=p_organization_id returning * into new_access;
  end if;
  insert into private.beta_access_audit(feature_key,organization_id,action,actor_user_id,reason,previous_state,new_state)
    values(p_feature_key,p_organization_id,case when p_enabled then 'access_granted' else 'access_revoked' end,
      actor,reason,case when previous_access.feature_key is null then null else to_jsonb(previous_access) end,to_jsonb(new_access));
end;
$$;

revoke all on function public.list_beta_access_admin(),
  public.set_beta_feature_mode_admin(text,text,text),
  public.set_beta_organization_access_admin(text,uuid,boolean,text,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.list_beta_access_admin(),
  public.set_beta_feature_mode_admin(text,text,text),
  public.set_beta_organization_access_admin(text,uuid,boolean,text,timestamptz)
  to authenticated;

-- Keep the existing tenant and role policies. These mandatory predicates apply
-- even when an existing permissive policy grants the operation.
create policy "Plans rollout access" on public.plan_documents as restrictive for all to authenticated
  using (private.plan_access_for_member(organization_id));
create policy "Plans rollout access" on public.plan_document_versions as restrictive for all to authenticated
  using (private.plan_access_for_member(organization_id));
create policy "Plans rollout access" on public.plan_measurements as restrictive for all to authenticated
  using (private.plan_access_for_member(organization_id));
create policy "Plans rollout access" on public.plan_measurement_audit_log as restrictive for all to authenticated
  using (private.plan_access_for_member(organization_id));
create policy "Plans rollout access" on public.plan_quote_proposals as restrictive for all to authenticated
  using (private.plan_access_for_member(organization_id));
create policy "Plans rollout access" on public.plan_quote_proposal_items as restrictive for all to authenticated
  using (private.plan_access_for_member(organization_id));

-- Keep quote-cost RLS in force, including the existing commercial entitlement
-- and organization role rules. Return only material prices for this project.
create function public.list_plan_purchase_prices(p_project_id uuid)
returns table(id uuid,description text,unit text,unit_cost_cents bigint,supplier text,price_observed_on date,source text)
language sql stable security invoker set search_path='' as $$
  select c.id,c.description,c.unit,c.unit_cost_cents,c.supplier,c.price_observed_on,c.source
  from public.quote_cost_items c join public.estimates e on e.id=c.estimate_id and e.organization_id=c.organization_id
  where public.get_organization_feature_access(p_project_id,'plans_purchasing')
    and e.project_id=p_project_id and c.category in ('material','consumable')
    and c.unit_cost_cents>0 and c.price_observed_on is not null
  order by c.price_observed_on desc,c.id limit 80;
$$;
revoke all on function public.list_plan_purchase_prices(uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_plan_purchase_prices(uuid) to authenticated;

create or replace function public.get_plan_measurement_capability(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_org uuid;
  v_tier uuid;
  v_enabled boolean;
  v_local_beta boolean;
  v_settings private.plan_measurement_settings%rowtype;
begin
  select organization_id into v_org from public.projects where id=p_project_id;
  if v_org is null or not private.is_org_member(v_org) then
    raise exception 'Project access denied' using errcode='42501';
  end if;
  select * into v_settings from private.plan_measurement_settings where id=true;
  v_enabled := private.organization_feature_enabled(v_org,'plans_metres');
  v_local_beta := v_enabled and exists(
    select from private.beta_features where feature_key='plans_metres' and mode='beta');
  v_tier := private.organization_tier_id(v_org);
  return jsonb_build_object(
    'enabled',v_enabled,
    'auto_takeoff',v_enabled and (v_local_beta or exists(
      select from public.feature_entitlements where tier_id=v_tier and feature_key='plan_auto_takeoff' and enabled)),
    'local_ocr',v_enabled and (v_local_beta or exists(
      select from public.feature_entitlements where tier_id=v_tier and feature_key='plan_local_ocr' and enabled)),
    'document_ai',private.organization_feature_enabled(v_org,'plans_document_ai'),
    'refinement',private.organization_feature_enabled(v_org,'plans_refinement'),
    'purchasing',private.organization_feature_enabled(v_org,'plans_purchasing'),
    'volume_view',private.organization_feature_enabled(v_org,'plans_3d'),
    'maxPages',coalesce(v_settings.max_pages,50),
    'maxFileBytes',coalesce(v_settings.max_file_bytes,20971520),
    'allowedMediaTypes',coalesce(to_jsonb(v_settings.allowed_media_types),'[]'::jsonb)
  );
end;
$$;
revoke all on function public.get_plan_measurement_capability(uuid) from public,anon,service_role;
grant execute on function public.get_plan_measurement_capability(uuid) to authenticated;

-- Preserve existing RPC signatures, roles, data integrity and receipts.
create or replace function public.create_plan_document_version(
  p_project_id uuid,
  p_file_name text,
  p_media_type text,
  p_classification text,
  p_file_size_bytes bigint,
  p_document_id uuid default null
)
returns public.plan_document_versions language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_user uuid := (select auth.uid());
  v_org uuid;
  v_document public.plan_documents%rowtype;
  v_version public.plan_document_versions%rowtype;
  v_version_number integer;
begin
  if v_user is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  select organization_id into v_org from public.projects where id = p_project_id;
  if v_org is null or not private.is_org_member(v_org) then raise exception 'Project access denied' using errcode = '42501'; end if;
  if not private.organization_feature_enabled(v_org,'plans_metres') then
    raise exception 'Plans and measurements are disabled' using errcode='55000';
  end if;
  if p_file_size_bytes <= 0 or p_file_size_bytes > (select max_file_bytes from private.plan_measurement_settings where id=true)
     or not p_media_type = any(coalesce((select allowed_media_types from private.plan_measurement_settings where id=true),array[]::text[])) then
    raise exception 'File constraints rejected' using errcode = '22023';
  end if;
  if p_document_id is null then
    insert into public.plan_documents(organization_id, project_id, original_file_name, media_type, classification, created_by)
    values (v_org, p_project_id, btrim(p_file_name), p_media_type, p_classification, v_user)
    returning * into v_document;
  else
    select * into v_document from public.plan_documents
    where id=p_document_id and project_id=p_project_id and organization_id=v_org and deleted_at is null for update;
    if v_document.id is null or v_document.media_type <> p_media_type then raise exception 'Document access denied or media type changed' using errcode = '42501'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_document.id::text, 0));
  select coalesce(max(version_number),0)+1 into v_version_number from public.plan_document_versions where document_id=v_document.id;
  v_version.id := gen_random_uuid();
  insert into public.plan_document_versions(id,document_id,organization_id,project_id,version_number,storage_path,file_size_bytes,created_by)
  values (v_version.id,v_document.id,v_org,p_project_id,v_version_number,
    v_org::text||'/'||p_project_id::text||'/'||v_document.id::text||'/'||v_version.id::text,p_file_size_bytes,v_user)
  returning * into v_version;
  return v_version;
end;
$$;

create or replace function public.delete_plan_document(p_project_id uuid,p_document_id uuid)
returns public.plan_documents language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_org uuid; v_document public.plan_documents%rowtype;
begin
  select organization_id into v_org from public.projects where id=p_project_id;
  if auth.uid() is null or v_org is null or not private.is_org_admin(v_org) then
    raise exception 'Project administration required' using errcode='42501';
  end if;
  if not private.organization_feature_enabled(v_org,'plans_metres') then
    raise exception 'Plans and measurements are disabled' using errcode='55000';
  end if;
  select * into v_document from public.plan_documents
  where id=p_document_id and project_id=p_project_id and organization_id=v_org for update;
  if v_document.id is null then raise exception 'Document not found' using errcode='P0002'; end if;
  if exists(select 1 from public.plan_measurements m join public.plan_document_versions v on v.id=m.document_version_id where v.document_id=p_document_id) then
    raise exception 'Document with measurements cannot be deleted' using errcode='23514';
  end if;
  update public.plan_document_versions set deleted_at=now() where document_id=p_document_id and deleted_at is null;
  update public.plan_documents set deleted_at=now() where id=p_document_id returning * into v_document;
  return v_document;
end;
$$;

create or replace function public.save_plan_measurement_service(
  p_actor_user_id uuid,p_project_id uuid,p_measurement_id uuid,p_document_version_id uuid,p_page_number integer,
  p_kind text,p_label text,p_quantity numeric,p_unit text,p_method text,p_source jsonb,p_assumptions jsonb
)
returns public.plan_measurements language plpgsql security definer set search_path=public,private,pg_temp as $$
declare
  v_org uuid; v_measurement public.plan_measurements%rowtype;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  select organization_id into v_org from public.projects where id=p_project_id;
  if v_org is null or not exists(select 1 from public.organization_members where organization_id=v_org and user_id=p_actor_user_id) then
    raise exception 'Project access denied' using errcode='42501';
  end if;
  if not private.organization_feature_enabled(v_org,'plans_metres') then
    raise exception 'Plans and measurements are disabled' using errcode='55000';
  end if;
  if p_measurement_id is null then
    insert into public.plan_measurements(organization_id,project_id,document_version_id,page_number,kind,label,quantity,unit,method,source,assumptions,status,created_by,updated_by)
    values(v_org,p_project_id,p_document_version_id,p_page_number,p_kind,btrim(p_label),p_quantity,btrim(p_unit),p_method,p_source,p_assumptions,'needs_review',p_actor_user_id,p_actor_user_id)
    returning * into v_measurement;
  else
    update public.plan_measurements set page_number=p_page_number,kind=p_kind,label=btrim(p_label),quantity=p_quantity,unit=btrim(p_unit),
      method=p_method,source=p_source,assumptions=p_assumptions,status='needs_review',updated_by=p_actor_user_id
    where id=p_measurement_id and organization_id=v_org and project_id=p_project_id and document_version_id=p_document_version_id
    returning * into v_measurement;
    if v_measurement.id is null then raise exception 'Measurement not found' using errcode='P0002'; end if;
  end if;
  return v_measurement;
end;
$$;

create or replace function public.validate_plan_measurement_service(p_actor_user_id uuid,p_project_id uuid,p_measurement_id uuid,p_accepted boolean)
returns public.plan_measurements language plpgsql security definer set search_path=public,private,pg_temp as $$
declare
  v_org uuid; v_measurement public.plan_measurements%rowtype;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  select organization_id into v_org from public.projects where id=p_project_id;
  if v_org is null or not exists(select 1 from public.organization_members where organization_id=v_org and user_id=p_actor_user_id and role in ('owner','admin')) then
    raise exception 'Project administration required' using errcode='42501';
  end if;
  if not private.organization_feature_enabled(v_org,'plans_metres') then
    raise exception 'Plans and measurements are disabled' using errcode='55000';
  end if;
  update public.plan_measurements set status=case when p_accepted then 'validated' else 'rejected' end,updated_by=p_actor_user_id
  where id=p_measurement_id and organization_id=v_org and project_id=p_project_id returning * into v_measurement;
  if v_measurement.id is null then raise exception 'Measurement not found' using errcode='P0002'; end if;
  return v_measurement;
end;
$$;

create or replace function public.finalize_plan_document_version(
  p_version_id uuid, p_actor_user_id uuid, p_sha256_hex text, p_page_count integer, p_valid boolean, p_reason text default null
)
returns public.plan_document_versions language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_version public.plan_document_versions%rowtype;
  v_max_pages integer;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  select * into v_version from public.plan_document_versions where id=p_version_id for update;
  if p_actor_user_id is null or v_version.id is null or not exists(
       select 1 from public.organization_members m where m.organization_id=v_version.organization_id and m.user_id=p_actor_user_id
     ) or (v_version.created_by <> p_actor_user_id and not exists(
       select 1 from public.organization_members m where m.organization_id=v_version.organization_id and m.user_id=p_actor_user_id and m.role in ('owner','admin')
     )) then
    raise exception 'Version access denied' using errcode = '42501';
  end if;
  if not private.organization_feature_enabled(v_version.organization_id,'plans_metres') then
    raise exception 'Plans and measurements are disabled' using errcode='55000';
  end if;
  if v_version.validation_status <> 'quarantined' then return v_version; end if;
  select max_pages into v_max_pages from private.plan_measurement_settings where id=true;
  if p_valid and (p_sha256_hex !~ '^[0-9a-f]{64}$' or p_page_count not between 1 and v_max_pages) then
    raise exception 'Validation receipt invalid' using errcode = '22023';
  end if;
  update public.plan_document_versions set
    sha256_hex=case when p_valid then p_sha256_hex else null end,
    page_count=case when p_valid then p_page_count else null end,
    validation_status=case when p_valid then 'validated' else 'rejected' end,
    rejection_reason=case when p_valid then null else left(coalesce(nullif(btrim(p_reason),''),'File rejected'),500) end,
    validated_at=case when p_valid then now() else null end
  where id=p_version_id returning * into v_version;
  return v_version;
end;
$$;

create or replace function public.create_plan_quote_proposal(p_project_id uuid,p_measurement_ids uuid[],p_operation_key uuid,p_pricing_inputs jsonb)
returns public.plan_quote_proposals language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  actor uuid := auth.uid(); org uuid; proposal public.plan_quote_proposals%rowtype;
begin
  select organization_id into org from public.projects where id=p_project_id;
  if actor is null or org is null or not private.is_org_admin(org) then raise exception 'Project administration required' using errcode='42501'; end if;
  if not private.organization_feature_enabled(org,'plans_metres') then
    raise exception 'Plans and measurements are disabled' using errcode='55000';
  end if;
  if p_operation_key is null or coalesce(cardinality(p_measurement_ids),0) not between 1 and 200
    or jsonb_typeof(p_pricing_inputs) is distinct from 'object' or octet_length(p_pricing_inputs::text)>60000 then
    raise exception 'Invalid proposal' using errcode='22023';
  end if;
  if not private.organization_feature_enabled(org,'plans_purchasing')
    and exists(select from jsonb_each(p_pricing_inputs) i where i.value <> '{}'::jsonb) then
    raise exception 'Plans purchasing is disabled' using errcode='55000';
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

create or replace function public.apply_plan_quote_proposal(p_project_id uuid,p_proposal_id uuid,p_operation_key uuid)
returns public.estimates language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_user uuid := auth.uid(); v_proposal public.plan_quote_proposals%rowtype; v_estimate public.estimates%rowtype; v_categories jsonb;
begin
  select * into v_proposal from public.plan_quote_proposals where id=p_proposal_id and project_id=p_project_id for update;
  if v_user is null or v_proposal.id is null or not private.is_org_admin(v_proposal.organization_id) then raise exception 'Proposal administration required' using errcode='42501'; end if;
  if not private.organization_feature_enabled(v_proposal.organization_id,'plans_metres') then
    raise exception 'Plans and measurements are disabled' using errcode='55000';
  end if;
  if p_operation_key is null then raise exception 'Application operation key required' using errcode='22023'; end if;
  if v_proposal.status='applied' then
    if v_proposal.application_operation_key is distinct from p_operation_key then raise exception 'Proposal already applied' using errcode='23505'; end if;
    select * into v_estimate from public.estimates where id=v_proposal.estimate_id; return v_estimate;
  end if;
  if not private.organization_feature_enabled(v_proposal.organization_id,'plans_purchasing')
    and exists(select from jsonb_each(v_proposal.pricing_inputs) i where i.value <> '{}'::jsonb) then
    raise exception 'Plans purchasing is disabled' using errcode='55000';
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

create or replace function private.assert_project_knowledge_access(p_project_id uuid,p_write boolean)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid;
begin
  select organization_id into v_org from public.projects where id=p_project_id;
  if auth.uid() is null or v_org is null or not private.is_org_member(v_org)
    or (p_write and not private.is_org_admin(v_org)) then
    raise exception 'Project knowledge access denied' using errcode='42501';
  end if;
  if not private.organization_feature_enabled(v_org,'plans_metres') then
    raise exception 'Project knowledge disabled' using errcode='55000';
  end if;
  return v_org;
end;
$$;

create or replace function public.list_project_knowledge_answers(p_project_id uuid)
returns table(answer_key text, answer_value text, answer_unit text, fact_ids uuid[], sources jsonb, validated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid;
begin
  select organization_id into v_org from public.projects where id=p_project_id;
  if v_org is null or not private.is_org_member(v_org) then
    raise exception 'Project knowledge access denied' using errcode='42501';
  end if;
  -- An empty authoritative result removes stale plan-sourced answers on revoke.
  if not private.organization_feature_enabled(v_org,'plans_refinement') then return; end if;
  return query
    with candidates as (
      select k.*, v.document_id, d.original_file_name,
        case k.kind when 'project_surface' then 'surface-projet-m2'
          when 'levels' then 'nombre-niveaux' when 'window_count' then 'nombre-fenetres'
          when 'ceiling_height' then 'hauteur-sous-plafond-m' end as question_key
      from public.project_knowledge_facts k
      left join public.plan_document_versions v on v.id=k.source_version_id
      left join public.plan_documents d on d.id=v.document_id
      where k.project_id=p_project_id and k.organization_id=v_org
        and k.kind in ('project_surface','levels','window_count','ceiling_height')
        and k.level is null and k.room is null and k.work is null
        and k.status in ('validated','observed') and k.method not in ('hypothesis','observation_ai')
        and not exists(select 1 from public.project_knowledge_facts r where r.previous_id=k.id)
        and (k.source_version_id is null or (v.deleted_at is null and v.validation_status='validated'
          and not exists(select 1 from public.plan_document_versions newer where newer.document_id=v.document_id
            and newer.version_number>v.version_number and newer.deleted_at is null
            and newer.validation_status='validated')))
    )
    select c.question_key,
      min(c.value #>> '{}'),
      nullif(min(c.unit),'u'),
      array_agg(c.id order by c.created_at,c.id) filter(where c.status='validated'),
      jsonb_agg(jsonb_build_object(
        'fact_id',c.id,'source_type',case when c.source_version_id is null then 'artisan' else 'plan' end,
        'document_id',c.document_id,'document_version_id',c.source_version_id,'page_number',c.source_page,
        'label',case when c.source_version_id is null then c.label else left(c.original_file_name,180) end
      ) order by c.created_at,c.id) filter(where c.status='validated'),
      max(c.created_at) filter(where c.status='validated')
    from candidates c group by c.question_key
    having count(distinct jsonb_build_array(c.value,c.unit))=1
      and count(*) filter(where c.status='validated') between 1 and 20;
end;
$$;

create or replace function public.claim_plan_page_review(p_project uuid,p_version uuid,p_actor uuid,
  p_page integer,p_fingerprint text,p_limit integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare item public.plan_page_analysis_cache%rowtype;
begin
  perform 1 from public.plan_document_versions v
  join public.organization_members m on m.organization_id=v.organization_id and m.user_id=p_actor
  where v.id=p_version and v.project_id=p_project and v.validation_status='validated'
    and v.deleted_at is null and p_page between 1 and v.page_count
    and private.organization_feature_enabled(v.organization_id,'plans_document_ai')
  for share of v;
  if not found then raise exception 'Document review access denied' using errcode='42501'; end if;
  if p_limit is null or p_limit not between 1 and 100 then raise exception 'PLAN_PAGE_LIMIT'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_project::text, 94231));
  select * into item from public.plan_page_analysis_cache where project_id=p_project
    and version_id=p_version and actor_id=p_actor and page=p_page and fingerprint=p_fingerprint;
  if found then return jsonb_build_object('id',item.id,'result',item.result); end if;
  if (select count(*) from public.plan_page_analysis_cache where project_id=p_project
      and created_at >= date_trunc('month',now() at time zone 'UTC') at time zone 'UTC') >= p_limit
  then raise exception 'PLAN_PAGE_LIMIT'; end if;
  insert into public.plan_page_analysis_cache(project_id,version_id,actor_id,page,fingerprint)
  values(p_project,p_version,p_actor,p_page,p_fingerprint) returning * into item;
  return jsonb_build_object('id',item.id,'result',null);
end;
$$;

revoke insert on public.plan_page_analysis_cache from service_role;

create or replace function public.finish_plan_page_review(p_id uuid,p_result jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.plan_document_versions v
  join public.plan_page_analysis_cache c on c.version_id=v.id
  join public.organization_members m on m.organization_id=v.organization_id and m.user_id=c.actor_id
  where c.id=p_id and v.project_id=c.project_id and v.validation_status='validated'
    and v.deleted_at is null and private.organization_feature_enabled(v.organization_id,'plans_document_ai')
  for share of v;
  if not found then return false; end if;
  update public.plan_page_analysis_cache set result=p_result where id=p_id;
  return found;
end;
$$;

create or replace function public.list_plan_page_reviews(p_project uuid,p_version uuid)
returns table(id uuid,page integer,reviewed_at timestamptz,observation_count integer,question_count integer)
language sql stable security definer set search_path='' as $$
  select c.id,c.page,c.created_at,jsonb_array_length(c.result->'observations'),jsonb_array_length(c.result->'questions')
  from public.plan_page_analysis_cache c
  join public.plan_document_versions v on v.id=c.version_id and v.project_id=c.project_id
  join public.projects p on p.id=c.project_id
  where c.project_id=p_project and c.version_id=p_version and c.actor_id=auth.uid()
    and private.is_org_member(p.organization_id) and private.organization_feature_enabled(p.organization_id,'plans_document_ai')
    and v.deleted_at is null and v.validation_status='validated' and c.result is not null
  order by c.created_at desc,c.id limit 20
$$;
