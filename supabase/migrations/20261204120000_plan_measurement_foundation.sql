/*
  Devizia Plans & Metres V1.3 foundation.

  The feature is disabled by default. Files stay in a private quarantine until
  their declared size, magic bytes, active-content markers and page count have
  been checked by the authenticated server route. Document bytes are immutable.
  Measurements remain traceable and only validated measurements can create a
  separate inactive quote draft. Existing and accepted estimates are untouched.
*/

create table if not exists private.plan_measurement_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  max_file_bytes bigint not null default 20971520 check (max_file_bytes between 1024 and 104857600),
  max_pages integer not null default 50 check (max_pages between 1 and 500),
  allowed_media_types text[] not null default array['application/pdf','image/png','image/jpeg']::text[],
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

insert into private.plan_measurement_settings(id, enabled)
values (true, false)
on conflict (id) do nothing;

revoke all on private.plan_measurement_settings from public, anon, authenticated;
grant select on private.plan_measurement_settings to service_role;

create unique index if not exists projects_id_organization_id_unique
  on public.projects(id, organization_id);

create table if not exists public.plan_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  original_file_name text not null check (char_length(btrim(original_file_name)) between 1 and 180),
  media_type text not null check (media_type in ('application/pdf','image/png','image/jpeg')),
  classification text not null check (classification in (
    'architectural_plan','site_plan','floor_plan','section','facade','foundation','photo','other'
  )),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint plan_documents_project_organization_fk
    foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete cascade
);

create table if not exists public.plan_document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.plan_documents(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  version_number integer not null check (version_number > 0),
  storage_path text not null unique check (storage_path ~ '^[0-9a-f-]+/[0-9a-f-]+/[0-9a-f-]+/[0-9a-f-]+$'),
  file_size_bytes bigint not null check (file_size_bytes > 0),
  sha256_hex text check (sha256_hex ~ '^[0-9a-f]{64}$'),
  page_count integer check (page_count between 1 and 500),
  validation_status text not null default 'quarantined' check (validation_status in ('quarantined','validated','rejected')),
  rejection_reason text check (rejection_reason is null or char_length(rejection_reason) between 1 and 500),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  validated_at timestamptz,
  deleted_at timestamptz,
  unique(document_id, version_number),
  constraint plan_document_versions_project_organization_fk
    foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete cascade
);

create table if not exists public.plan_measurements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  document_version_id uuid not null references public.plan_document_versions(id) on delete restrict,
  page_number integer not null check (page_number > 0),
  kind text not null check (kind in ('length','area','count')),
  label text not null check (char_length(btrim(label)) between 1 and 240),
  quantity numeric(18,6) not null check (quantity > 0 and quantity <= 1000000000),
  unit text not null check (char_length(btrim(unit)) between 1 and 24),
  method text not null check (method in ('explicit_dimension','geometric','ai_estimate','manual')),
  source jsonb not null check (jsonb_typeof(source) = 'object'),
  assumptions jsonb not null default '[]'::jsonb check (jsonb_typeof(assumptions) = 'array' and jsonb_array_length(assumptions) <= 20),
  status text not null default 'proposed' check (status in ('proposed','needs_review','validated','rejected')),
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  validated_by uuid references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  validated_at timestamptz,
  constraint plan_measurements_project_organization_fk
    foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete cascade
);

create table if not exists public.plan_measurement_audit_log (
  id uuid primary key default gen_random_uuid(),
  measurement_id uuid not null,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  action text not null check (action in ('insert','update')),
  actor_user_id uuid references auth.users(id) on delete set null,
  old_values jsonb,
  new_values jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.plan_quote_proposals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  operation_key uuid not null,
  status text not null default 'draft' check (status in ('draft','applied','cancelled')),
  estimate_id uuid references public.estimates(id) on delete restrict,
  application_operation_key uuid,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  unique(organization_id, operation_key),
  unique(organization_id, application_operation_key),
  constraint plan_quote_proposals_project_organization_fk
    foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete cascade
);

create table if not exists public.plan_quote_proposal_items (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.plan_quote_proposals(id) on delete cascade,
  measurement_id uuid not null references public.plan_measurements(id) on delete restrict,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  label text not null,
  quantity numeric(18,6) not null check (quantity > 0),
  unit text not null,
  category text not null default 'Metres valides',
  unit_price_ht numeric(12,2) not null default 0 check (unit_price_ht >= 0),
  vat_percent numeric(5,2) not null default 20 check (vat_percent between 0 and 100),
  source jsonb not null,
  unique(proposal_id, measurement_id),
  constraint plan_quote_proposal_items_project_organization_fk
    foreign key (project_id, organization_id) references public.projects(id, organization_id) on delete cascade
);

create index if not exists idx_plan_documents_project on public.plan_documents(project_id, created_at desc) where deleted_at is null;
create index if not exists idx_plan_versions_project on public.plan_document_versions(project_id, validation_status, created_at desc) where deleted_at is null;
create index if not exists idx_plan_measurements_project on public.plan_measurements(project_id, status, updated_at desc);
create index if not exists idx_plan_measurements_version on public.plan_measurements(document_version_id, page_number);

create or replace function private.plan_measurement_enabled()
returns boolean language sql stable security definer set search_path = private, pg_temp as $$
  select coalesce((select enabled from private.plan_measurement_settings where id = true), false)
$$;

revoke all on function private.plan_measurement_enabled() from public, anon;
grant execute on function private.plan_measurement_enabled() to authenticated, service_role;

create or replace function public.get_plan_measurement_capability(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
declare
  v_org uuid;
  v_settings private.plan_measurement_settings%rowtype;
begin
  select organization_id into v_org from public.projects where id = p_project_id;
  if v_org is null or not private.is_org_member(v_org) then
    raise exception 'Project access denied' using errcode = '42501';
  end if;
  select * into v_settings from private.plan_measurement_settings where id = true;
  return jsonb_build_object(
    'enabled', coalesce(v_settings.enabled, false),
    'maxPages', coalesce(v_settings.max_pages, 50),
    'maxFileBytes', coalesce(v_settings.max_file_bytes, 20971520),
    'allowedMediaTypes', coalesce(to_jsonb(v_settings.allowed_media_types), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_plan_measurement_capability(uuid) from public, anon;
grant execute on function public.get_plan_measurement_capability(uuid) to authenticated, service_role;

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
  if not private.plan_measurement_enabled() then raise exception 'Plans and measurements are disabled' using errcode = '55000'; end if;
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

revoke all on function public.create_plan_document_version(uuid,text,text,text,bigint,uuid) from public, anon;
grant execute on function public.create_plan_document_version(uuid,text,text,text,bigint,uuid) to authenticated;

create or replace function public.finalize_plan_document_version(
  p_version_id uuid, p_actor_user_id uuid, p_sha256_hex text, p_page_count integer, p_valid boolean, p_reason text default null
)
returns public.plan_document_versions language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_version public.plan_document_versions%rowtype;
  v_max_pages integer;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  if not private.plan_measurement_enabled() then raise exception 'Plans and measurements are disabled' using errcode='55000'; end if;
  select * into v_version from public.plan_document_versions where id=p_version_id for update;
  if p_actor_user_id is null or v_version.id is null or not exists(
       select 1 from public.organization_members m where m.organization_id=v_version.organization_id and m.user_id=p_actor_user_id
     ) or (v_version.created_by <> p_actor_user_id and not exists(
       select 1 from public.organization_members m where m.organization_id=v_version.organization_id and m.user_id=p_actor_user_id and m.role in ('owner','admin')
     )) then
    raise exception 'Version access denied' using errcode = '42501';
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

revoke all on function public.finalize_plan_document_version(uuid,uuid,text,integer,boolean,text) from public, anon, authenticated;
grant execute on function public.finalize_plan_document_version(uuid,uuid,text,integer,boolean,text) to service_role;

create or replace function public.delete_plan_document(p_project_id uuid,p_document_id uuid)
returns public.plan_documents language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_org uuid; v_document public.plan_documents%rowtype;
begin
  select organization_id into v_org from public.projects where id=p_project_id;
  if auth.uid() is null or v_org is null or not private.is_org_admin(v_org) then
    raise exception 'Project administration required' using errcode='42501';
  end if;
  if not private.plan_measurement_enabled() then raise exception 'Plans and measurements are disabled' using errcode='55000'; end if;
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

revoke all on function public.delete_plan_document(uuid,uuid) from public,anon;
grant execute on function public.delete_plan_document(uuid,uuid) to authenticated;

create or replace function private.enforce_plan_version_immutability()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if (new.document_id,new.organization_id,new.project_id,new.version_number,new.storage_path,new.file_size_bytes,new.created_by,new.created_at)
     is distinct from
     (old.document_id,old.organization_id,old.project_id,old.version_number,old.storage_path,old.file_size_bytes,old.created_by,old.created_at) then
    raise exception 'Document version content is immutable' using errcode = '55000';
  end if;
  if old.validation_status <> 'quarantined' and row(new.validation_status,new.sha256_hex,new.page_count,new.rejection_reason,new.validated_at)
     is distinct from row(old.validation_status,old.sha256_hex,old.page_count,old.rejection_reason,old.validated_at) then
    raise exception 'Document validation is terminal' using errcode = '55000';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_plan_version_immutability on public.plan_document_versions;
create trigger enforce_plan_version_immutability before update on public.plan_document_versions
for each row execute function private.enforce_plan_version_immutability();

create or replace function private.audit_plan_measurement()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.plan_measurement_audit_log(measurement_id,organization_id,project_id,action,actor_user_id,old_values,new_values)
  values(new.id,new.organization_id,new.project_id,lower(tg_op),coalesce(auth.uid(),new.updated_by),case when tg_op='UPDATE' then to_jsonb(old) else null end,to_jsonb(new));
  return new;
end;
$$;

create or replace function private.guard_plan_measurement()
returns trigger language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_version public.plan_document_versions%rowtype;
begin
  select * into v_version from public.plan_document_versions where id=new.document_version_id;
  if v_version.id is null or v_version.validation_status <> 'validated' or v_version.deleted_at is not null or
     v_version.project_id <> new.project_id or v_version.organization_id <> new.organization_id or new.page_number > v_version.page_count then
    raise exception 'Validated document source required' using errcode = '23514';
  end if;
  if tg_op='INSERT' then
    if coalesce(auth.jwt()->>'role','') <> 'service_role' then new.created_by := auth.uid(); new.updated_by := auth.uid(); end if;
    new.created_at := now(); new.updated_at := now();
  else
    if (new.id,new.organization_id,new.project_id,new.document_version_id,new.created_by,new.created_at)
       is distinct from (old.id,old.organization_id,old.project_id,old.document_version_id,old.created_by,old.created_at) then
      raise exception 'Measurement identity is immutable' using errcode = '55000';
    end if;
    if coalesce(auth.jwt()->>'role','') <> 'service_role' then new.updated_by := auth.uid(); end if;
    new.updated_at := now();
    if old.status='validated' and row(new.page_number,new.kind,new.label,new.quantity,new.unit,new.method,new.source,new.assumptions)
       is distinct from row(old.page_number,old.kind,old.label,old.quantity,old.unit,old.method,old.source,old.assumptions) then
      if new.status <> 'needs_review' then raise exception 'A corrected validated measurement must be reviewed again' using errcode = '55000'; end if;
      new.validated_by := null; new.validated_at := null;
    end if;
  end if;
  if new.status='validated' and (tg_op='INSERT' or old.status <> 'validated') then
    if coalesce(auth.jwt()->>'role','') <> 'service_role' and not private.is_org_admin(new.organization_id) then raise exception 'An organization administrator must validate measurements' using errcode = '42501'; end if;
    new.validated_by := coalesce(auth.uid(),new.updated_by); new.validated_at := now();
  elsif new.status <> 'validated' then
    new.validated_by := null; new.validated_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_plan_measurement on public.plan_measurements;
create trigger guard_plan_measurement before insert or update on public.plan_measurements
for each row execute function private.guard_plan_measurement();
drop trigger if exists audit_plan_measurement on public.plan_measurements;
create trigger audit_plan_measurement after insert or update on public.plan_measurements
for each row execute function private.audit_plan_measurement();

create or replace function public.save_plan_measurement_service(
  p_actor_user_id uuid,p_project_id uuid,p_measurement_id uuid,p_document_version_id uuid,p_page_number integer,
  p_kind text,p_label text,p_quantity numeric,p_unit text,p_method text,p_source jsonb,p_assumptions jsonb
)
returns public.plan_measurements language plpgsql security definer set search_path=public,private,pg_temp as $$
declare
  v_org uuid; v_measurement public.plan_measurements%rowtype;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  if not private.plan_measurement_enabled() then raise exception 'Plans and measurements are disabled' using errcode='55000'; end if;
  select organization_id into v_org from public.projects where id=p_project_id;
  if v_org is null or not exists(select 1 from public.organization_members where organization_id=v_org and user_id=p_actor_user_id) then
    raise exception 'Project access denied' using errcode='42501';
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
  if not private.plan_measurement_enabled() then raise exception 'Plans and measurements are disabled' using errcode='55000'; end if;
  select organization_id into v_org from public.projects where id=p_project_id;
  if v_org is null or not exists(select 1 from public.organization_members where organization_id=v_org and user_id=p_actor_user_id and role in ('owner','admin')) then
    raise exception 'Project administration required' using errcode='42501';
  end if;
  update public.plan_measurements set status=case when p_accepted then 'validated' else 'rejected' end,updated_by=p_actor_user_id
  where id=p_measurement_id and organization_id=v_org and project_id=p_project_id returning * into v_measurement;
  if v_measurement.id is null then raise exception 'Measurement not found' using errcode='P0002'; end if;
  return v_measurement;
end;
$$;

revoke all on function public.save_plan_measurement_service(uuid,uuid,uuid,uuid,integer,text,text,numeric,text,text,jsonb,jsonb) from public,anon,authenticated;
revoke all on function public.validate_plan_measurement_service(uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.save_plan_measurement_service(uuid,uuid,uuid,uuid,integer,text,text,numeric,text,text,jsonb,jsonb) to service_role;
grant execute on function public.validate_plan_measurement_service(uuid,uuid,uuid,boolean) to service_role;

create or replace function public.create_plan_quote_proposal(p_project_id uuid,p_measurement_ids uuid[],p_operation_key uuid)
returns public.plan_quote_proposals language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_user uuid := auth.uid(); v_org uuid; v_proposal public.plan_quote_proposals%rowtype;
begin
  select organization_id into v_org from public.projects where id=p_project_id;
  if v_user is null or v_org is null or not private.is_org_admin(v_org) then raise exception 'Project administration required' using errcode='42501'; end if;
  if not private.plan_measurement_enabled() then raise exception 'Plans and measurements are disabled' using errcode='55000'; end if;
  select * into v_proposal from public.plan_quote_proposals where organization_id=v_org and operation_key=p_operation_key;
  if v_proposal.id is not null then return v_proposal; end if;
  if cardinality(p_measurement_ids) < 1 or cardinality(p_measurement_ids) > 200 or
     (select count(distinct id) from public.plan_measurements where id=any(p_measurement_ids) and organization_id=v_org and project_id=p_project_id and status='validated') <> cardinality(p_measurement_ids) then
    raise exception 'All selected measurements must be validated in this project' using errcode='23514';
  end if;
  insert into public.plan_quote_proposals(organization_id,project_id,operation_key,created_by)
  values(v_org,p_project_id,p_operation_key,v_user) returning * into v_proposal;
  insert into public.plan_quote_proposal_items(proposal_id,measurement_id,organization_id,project_id,label,quantity,unit,category,source)
  select v_proposal.id,m.id,v_org,p_project_id,m.label,m.quantity,m.unit,
    coalesce(nullif(btrim(m.source->>'lot'),''),'Autre'),
    jsonb_build_object(
      'documentVersionId',m.document_version_id,'documentId',v.document_id,
      'documentFileName',d.original_file_name,'documentVersion',v.version_number,
      'page',m.page_number,'method',m.method,'geometry',m.source,'assumptions',m.assumptions
    )
  from public.plan_measurements m
  join public.plan_document_versions v on v.id=m.document_version_id
  join public.plan_documents d on d.id=v.document_id
  where m.id=any(p_measurement_ids) order by m.created_at,m.id;
  return v_proposal;
end;
$$;

revoke all on function public.create_plan_quote_proposal(uuid,uuid[],uuid) from public, anon;
grant execute on function public.create_plan_quote_proposal(uuid,uuid[],uuid) to authenticated;

create or replace function public.apply_plan_quote_proposal(p_project_id uuid,p_proposal_id uuid,p_operation_key uuid)
returns public.estimates language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_user uuid := auth.uid(); v_proposal public.plan_quote_proposals%rowtype; v_estimate public.estimates%rowtype; v_categories jsonb;
begin
  select * into v_proposal from public.plan_quote_proposals where id=p_proposal_id and project_id=p_project_id for update;
  if v_user is null or v_proposal.id is null or not private.is_org_admin(v_proposal.organization_id) then raise exception 'Proposal administration required' using errcode='42501'; end if;
  if not private.plan_measurement_enabled() then raise exception 'Plans and measurements are disabled' using errcode='55000'; end if;
  if v_proposal.status='applied' then
    if v_proposal.application_operation_key <> p_operation_key then raise exception 'Proposal already applied' using errcode='23505'; end if;
    select * into v_estimate from public.estimates where id=v_proposal.estimate_id; return v_estimate;
  end if;
  if v_proposal.status <> 'draft' then raise exception 'Proposal is not applicable' using errcode='55000'; end if;
  if exists(
    select 1 from public.plan_quote_proposal_items i
    join public.plan_measurements m on m.id=i.measurement_id
    join public.plan_document_versions v on v.id=m.document_version_id
    join public.plan_documents d on d.id=v.document_id
    where i.proposal_id=v_proposal.id and (
      m.status <> 'validated' or m.project_id <> v_proposal.project_id or m.organization_id <> v_proposal.organization_id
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
    jsonb_build_object('origin','plan_measurements','proposalId',v_proposal.id,'requiresPricing',true),
    v_categories,'[]'::jsonb,0,0,0,0,'Proposition issue des metres','Prix a completer avant envoi au client.')
  returning * into v_estimate;
  update public.plan_quote_proposals set status='applied',estimate_id=v_estimate.id,application_operation_key=p_operation_key,applied_at=now()
  where id=v_proposal.id;
  return v_estimate;
end;
$$;

revoke all on function public.apply_plan_quote_proposal(uuid,uuid,uuid) from public, anon;
grant execute on function public.apply_plan_quote_proposal(uuid,uuid,uuid) to authenticated;

create or replace function private.prevent_unpriced_plan_quote_progression()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.estimate_data->>'origin'='plan_measurements' and new.quote_status in ('sent','accepted') and (
    coalesce(new.total_ht,0) <= 0 or coalesce(new.total_ttc,0) < new.total_ht or
    jsonb_typeof(new.categories) is distinct from 'array' or jsonb_array_length(new.categories)=0 or exists(
      select 1 from jsonb_array_elements(new.categories) category
      where jsonb_typeof(category->'items') is distinct from 'array' or jsonb_array_length(category->'items')=0 or exists(
        select 1 from jsonb_array_elements(category->'items') item
        where jsonb_typeof(item->'unit_price_ht') is distinct from 'number' or (item->>'unit_price_ht')::numeric <= 0
          or jsonb_typeof(item->'amount_ht') is distinct from 'number' or (item->>'amount_ht')::numeric <> round((item->>'quantity')::numeric*(item->>'unit_price_ht')::numeric,2)
      )
    )
  ) then raise exception 'Every plan-derived quote line must be priced before sending or acceptance' using errcode='23514'; end if;
  return new;
end;
$$;

drop trigger if exists prevent_unpriced_plan_quote_progression on public.estimates;
create trigger prevent_unpriced_plan_quote_progression before insert or update of quote_status on public.estimates
for each row execute function private.prevent_unpriced_plan_quote_progression();

alter table public.plan_documents enable row level security;
alter table public.plan_document_versions enable row level security;
alter table public.plan_measurements enable row level security;
alter table public.plan_measurement_audit_log enable row level security;
alter table public.plan_quote_proposals enable row level security;
alter table public.plan_quote_proposal_items enable row level security;

drop policy if exists "Members read plan documents" on public.plan_documents;
drop policy if exists "Members read plan versions" on public.plan_document_versions;
drop policy if exists "Members read plan measurements" on public.plan_measurements;
drop policy if exists "Members create plan measurements" on public.plan_measurements;
drop policy if exists "Members correct plan measurements" on public.plan_measurements;
drop policy if exists "Members read plan measurement audit" on public.plan_measurement_audit_log;
drop policy if exists "Members read plan quote proposals" on public.plan_quote_proposals;
drop policy if exists "Members read plan quote proposal items" on public.plan_quote_proposal_items;
create policy "Members read plan documents" on public.plan_documents for select to authenticated
using (private.plan_measurement_enabled() and private.is_org_member(organization_id));
create policy "Members read plan versions" on public.plan_document_versions for select to authenticated
using (private.plan_measurement_enabled() and private.is_org_member(organization_id));
create policy "Members read plan measurements" on public.plan_measurements for select to authenticated
using (private.plan_measurement_enabled() and private.is_org_member(organization_id));
create policy "Members create plan measurements" on public.plan_measurements for insert to authenticated
with check (private.plan_measurement_enabled() and private.is_org_member(organization_id) and created_by=auth.uid() and updated_by=auth.uid());
create policy "Members correct plan measurements" on public.plan_measurements for update to authenticated
using (private.plan_measurement_enabled() and private.is_org_member(organization_id))
with check (private.plan_measurement_enabled() and private.is_org_member(organization_id));
create policy "Members read plan measurement audit" on public.plan_measurement_audit_log for select to authenticated
using (private.plan_measurement_enabled() and private.is_org_member(organization_id));
create policy "Members read plan quote proposals" on public.plan_quote_proposals for select to authenticated
using (private.plan_measurement_enabled() and private.is_org_member(organization_id));
create policy "Members read plan quote proposal items" on public.plan_quote_proposal_items for select to authenticated
using (private.plan_measurement_enabled() and private.is_org_member(organization_id));

revoke all on public.plan_documents,public.plan_document_versions,public.plan_measurements,public.plan_measurement_audit_log,
  public.plan_quote_proposals,public.plan_quote_proposal_items from public,anon;
grant select on public.plan_documents,public.plan_document_versions,public.plan_measurements,public.plan_measurement_audit_log,
  public.plan_quote_proposals,public.plan_quote_proposal_items to authenticated;
revoke insert,update,delete on public.plan_measurements from authenticated;
grant select on public.plan_documents,public.plan_document_versions,public.plan_measurements,public.plan_measurement_audit_log,
  public.plan_quote_proposals,public.plan_quote_proposal_items to service_role;

do $$
begin
  if (select count(*) from information_schema.columns
      where table_schema='storage' and table_name='buckets'
        and column_name in ('public','file_size_limit','allowed_mime_types')) <> 3 then
    raise exception 'Storage schema lacks private bucket upload limits; upgrade Storage before installing project-plans'
      using errcode='55000';
  end if;
end;
$$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('project-plans','project-plans',false,20971520,array['application/pdf','image/png','image/jpeg']::text[])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

do $$
begin
  if not exists(
    select 1 from pg_class target
    join pg_namespace namespace on namespace.oid=target.relnamespace
    where namespace.nspname='storage' and target.relname='objects' and target.relrowsecurity
  ) then raise exception 'RLS must be enabled on storage.objects before installing project-plans' using errcode='55000'; end if;
  if exists(
    select 1 from pg_policy policy
    join pg_class target on target.oid=policy.polrelid
    join pg_namespace namespace on namespace.oid=target.relnamespace
    where namespace.nspname='storage' and target.relname='objects'
      and (policy.polroles='{0}'::oid[]
        or exists(
          select 1 from unnest(policy.polroles) assigned(role_oid)
          where pg_has_role('authenticated',assigned.role_oid,'member')
             or pg_has_role('anon',assigned.role_oid,'member')
        ))
  ) then raise exception 'Client storage policies require an independent review before installing service-only project-plans' using errcode='55000'; end if;
end;
$$;

-- No authenticated policy is installed on this bucket. Storage access is
-- service-only through JWT-scoped Edge functions, so the application migration
-- does not require ownership of storage.objects (owned by supabase_storage_admin).
