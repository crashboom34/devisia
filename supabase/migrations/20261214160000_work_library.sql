/*
  V1.8 synthetic work library.

  The feature is independent and fail closed.  It keeps an organization-owned
  version history and a project-owned counterfactual draft.  It never mutates
  a real estimate, supplier document, TCE workspace, payment or job cost.
*/

insert into private.beta_features(
  feature_key,name,description,category,mode,available,editable,base_access,
  parent_feature_key,secondary_parent_feature_key,requires_plans_switch,terms
) values (
  'work_library','Bibliothèque d''ouvrages contrôlée',
  'Versionner et appliquer une composition privée à un brouillon d''étude sans modifier le devis accepté.',
  'Chiffrage','closed',true,true,false,null,null,false,
  'Réservé aux responsables habilités. Les prix et rendements doivent être relus avant application.'
);

create table private.work_library_settings (
  id boolean primary key default true check(id),
  read_enabled boolean not null default false,
  write_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into private.work_library_settings(id) values(true);

create table private.work_library_common_models (
  model_key text primary key check(model_key='EL-01@1'),
  code text not null check(code='EL-01'),
  model_version integer not null check(model_version=1),
  label text not null check(label='Interrupteur encastré posé'),
  unit text not null check(unit='u'),
  mechanism_cents integer not null check(mechanism_cents=480),
  minutes integer not null check(minutes=15),
  hourly_cents integer not null check(hourly_cents=4600),
  sale_cents integer not null check(sale_cents=2500),
  price_date date not null check(price_date=date '2026-01-15'),
  source text not null check(source='Fiche commune EL-01 v1'),
  created_at timestamptz not null default now(),
  unique(code,model_version)
);
insert into private.work_library_common_models(
  model_key,code,model_version,label,unit,mechanism_cents,minutes,hourly_cents,
  sale_cents,price_date,source
) values ('EL-01@1','EL-01',1,'Interrupteur encastré posé','u',480,15,4600,
  2500,date '2026-01-15','Fiche commune EL-01 v1');

create table private.work_library_organization_states (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  model_key text not null default 'EL-01@1' references private.work_library_common_models(model_key) on delete restrict,
  current_version integer not null default 0 check(current_version between 0 and 1000000),
  updated_at timestamptz not null default now(),
  unique(organization_id,model_key)
);

create function private.work_library_source_valid(p_source text)
returns boolean language plpgsql immutable set search_path='' as $$
declare
  index integer;
  point integer;
  first_point integer;
  last_point integer;
  trim_points integer[]:=array[
    9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,
    8200,8201,8202,8232,8233,8239,8287,12288,65279
  ];
begin
  if p_source is null or length(p_source) not between 4 and 100 then return false; end if;
  first_point:=ascii(substr(p_source,1,1));
  last_point:=ascii(substr(p_source,length(p_source),1));
  if first_point=any(trim_points) or last_point=any(trim_points) then return false; end if;
  for index in 1..length(p_source) loop
    point:=ascii(substr(p_source,index,1));
    if point between 0 and 31 or point between 127 and 159
       or point in (60,62,8232,8233) then return false; end if;
  end loop;
  return true;
end;
$$;

create table private.work_library_versions (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  model_key text not null references private.work_library_common_models(model_key) on delete restrict,
  version integer not null check(version between 1 and 1000000),
  request_id uuid not null,
  request_hash text not null check(request_hash ~ '^[0-9a-f]{64}$'),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  mechanism_cents integer not null check(mechanism_cents between 1 and 1000000),
  minutes integer not null check(minutes between 1 and 480),
  hourly_cents integer not null check(hourly_cents between 1 and 100000),
  sale_cents integer not null check(sale_cents between 1 and 1000000),
  price_date date not null check(price_date between date '2000-01-01' and date '2026-12-14'),
  source text not null check(private.work_library_source_valid(source)),
  parameters_hash text not null check(parameters_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default clock_timestamp(),
  primary key(organization_id,model_key,version),
  unique(organization_id,request_id),
  constraint work_library_version_state_fk foreign key(organization_id,model_key)
    references private.work_library_organization_states(organization_id,model_key) on delete cascade
);

create table private.work_library_workspaces (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  model_key text not null default 'EL-01@1' references private.work_library_common_models(model_key) on delete restrict,
  accepted_estimate_id uuid not null references public.estimates(id) on delete restrict,
  accepted_item_id uuid not null,
  draft_number text not null default 'DEV-OUV-002' check(draft_number='DEV-OUV-002'),
  draft_quantity integer not null default 21 check(draft_quantity=21),
  draft_sale_cents integer not null default 2500 check(draft_sale_cents between 1 and 1000000),
  draft_version integer,
  application_count integer not null default 0 check(application_count between 0 and 1000000),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(project_id),
  unique(id,organization_id,project_id),
  constraint work_library_workspace_project_org_fk foreign key(project_id,organization_id)
    references public.projects(id,organization_id) on delete cascade,
  constraint work_library_workspace_state_fk foreign key(organization_id,model_key)
    references private.work_library_organization_states(organization_id,model_key) on delete restrict,
  check((draft_version is null and application_count=0) or
    (draft_version between 1 and 1000000 and application_count>0))
);

create table private.work_library_applications (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  organization_id uuid not null,
  project_id uuid not null,
  model_key text not null check(model_key='EL-01@1'),
  application_order integer not null check(application_order between 1 and 1000000),
  version integer not null check(version between 1 and 1000000),
  request_id uuid not null,
  request_hash text not null check(request_hash ~ '^[0-9a-f]{64}$'),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  sale_cents integer not null check(sale_cents between 1 and 1000000),
  cost_cents integer not null check(cost_cents>0),
  source_estimate_id uuid not null references public.estimates(id) on delete restrict,
  source_item_id uuid not null,
  source_quote_fingerprint text not null check(source_quote_fingerprint ~ '^[0-9a-f]{64}$'),
  version_parameters_hash text not null check(version_parameters_hash ~ '^[0-9a-f]{64}$'),
  previous_version integer,
  previous_sale_cents integer not null check(previous_sale_cents between 1 and 1000000),
  created_at timestamptz not null default clock_timestamp(),
  unique(workspace_id,application_order),
  unique(organization_id,request_id),
  constraint work_library_application_workspace_fk foreign key(workspace_id,organization_id,project_id)
    references private.work_library_workspaces(id,organization_id,project_id) on delete cascade,
  constraint work_library_application_version_fk foreign key(organization_id,model_key,version)
    references private.work_library_versions(organization_id,model_key,version) on delete restrict
);

create table private.work_library_requests (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  request_id uuid not null,
  project_id uuid not null references public.projects(id) on delete cascade,
  workspace_id uuid not null,
  action text not null check(action in ('copy','revise','apply')),
  request_hash text not null check(request_hash ~ '^[0-9a-f]{64}$'),
  version integer not null check(version between 1 and 1000000),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  primary key(organization_id,request_id),
  constraint work_library_request_workspace_fk foreign key(workspace_id,organization_id,project_id)
    references private.work_library_workspaces(id,organization_id,project_id) on delete cascade
);

create index work_library_version_history_idx
  on private.work_library_versions(organization_id,model_key,version);
create index work_library_application_history_idx
  on private.work_library_applications(workspace_id,application_order);

alter table private.work_library_settings enable row level security;
alter table private.work_library_common_models enable row level security;
alter table private.work_library_organization_states enable row level security;
alter table private.work_library_versions enable row level security;
alter table private.work_library_workspaces enable row level security;
alter table private.work_library_applications enable row level security;
alter table private.work_library_requests enable row level security;
revoke all on private.work_library_settings,private.work_library_common_models,
  private.work_library_organization_states,private.work_library_versions,
  private.work_library_workspaces,private.work_library_applications,
  private.work_library_requests from public,anon,authenticated,service_role;

create function private.work_library_reject_mutation()
returns trigger language plpgsql set search_path='' as $$
begin
  raise exception 'WORK_LIBRARY_HISTORY_IMMUTABLE' using errcode='55000';
end;
$$;
create trigger reject_work_library_common_mutation before update or delete
  on private.work_library_common_models for each row execute function private.work_library_reject_mutation();
create trigger reject_work_library_version_mutation before update or delete
  on private.work_library_versions for each row execute function private.work_library_reject_mutation();
create trigger reject_work_library_application_mutation before update or delete
  on private.work_library_applications for each row execute function private.work_library_reject_mutation();
create trigger reject_work_library_request_mutation before update or delete
  on private.work_library_requests for each row execute function private.work_library_reject_mutation();

create function private.work_library_access_enabled(p_organization_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select private.is_org_admin(p_organization_id)
    and private.has_entitlement(p_organization_id,'work_library')
$$;

create function private.work_library_parameters_valid(p_parameters jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare
  mechanism numeric;
  duration numeric;
  hourly numeric;
  sale numeric;
  priced date;
  provenance text;
begin
  if p_parameters is null or jsonb_typeof(p_parameters)<>'object'
     or (select count(*) from jsonb_object_keys(p_parameters))<>6
     or not (p_parameters ?& array['mechanismCents','minutes','hourlyCents','saleCents','priceDate','source'])
     or jsonb_typeof(p_parameters->'mechanismCents')<>'number'
     or jsonb_typeof(p_parameters->'minutes')<>'number'
     or jsonb_typeof(p_parameters->'hourlyCents')<>'number'
     or jsonb_typeof(p_parameters->'saleCents')<>'number'
     or jsonb_typeof(p_parameters->'priceDate')<>'string'
     or jsonb_typeof(p_parameters->'source')<>'string' then return false; end if;
  mechanism:=(p_parameters->>'mechanismCents')::numeric;
  duration:=(p_parameters->>'minutes')::numeric;
  hourly:=(p_parameters->>'hourlyCents')::numeric;
  sale:=(p_parameters->>'saleCents')::numeric;
  if mechanism<>trunc(mechanism) or mechanism not between 1 and 1000000
     or duration<>trunc(duration) or duration not between 1 and 480
     or hourly<>trunc(hourly) or hourly not between 1 and 100000
     or sale<>trunc(sale) or sale not between 1 and 1000000 then return false; end if;
  if (p_parameters->>'priceDate') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return false; end if;
  priced:=(p_parameters->>'priceDate')::date;
  if priced::text<>(p_parameters->>'priceDate')
     or priced not between date '2000-01-01' and date '2026-12-14' then return false; end if;
  if (p_parameters->>'mechanismCents') !~ '^[0-9]+$'
     or (p_parameters->>'minutes') !~ '^[0-9]+$'
     or (p_parameters->>'hourlyCents') !~ '^[0-9]+$'
     or (p_parameters->>'saleCents') !~ '^[0-9]+$' then return false; end if;
  provenance:=p_parameters->>'source';
  return private.work_library_source_valid(provenance);
exception when others then
  return false;
end;
$$;

create function private.work_library_parameters_hash(
  p_mechanism integer,p_minutes integer,p_hourly integer,p_sale integer,p_date date,p_source text
) returns text language sql immutable set search_path='' as $$
  select encode(pg_catalog.sha256(convert_to(jsonb_build_object(
    'mechanismCents',p_mechanism,'minutes',p_minutes,'hourlyCents',p_hourly,
    'saleCents',p_sale,'priceDate',p_date::text,'source',p_source)::text,'UTF8')),'hex')
$$;

create function private.work_library_accepted_snapshot(p_workspace_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  workspace private.work_library_workspaces%rowtype;
  estimate public.estimates%rowtype;
  item jsonb;
  matching integer;
  code_matching integer;
  quantity numeric;
  sale numeric;
begin
  select * into workspace from private.work_library_workspaces where id=p_workspace_id;
  if workspace.id is null then return null; end if;
  select * into estimate from public.estimates candidate
    where candidate.id=workspace.accepted_estimate_id
      and candidate.organization_id=workspace.organization_id
      and candidate.project_id=workspace.project_id
      and candidate.estimate_kind='quote' and candidate.quote_status='accepted'
      and candidate.estimate_number='DEV-TCE-001' and candidate.revision=1;
  if estimate.id is null or jsonb_typeof(estimate.categories)<>'array' then return null; end if;
  select count(*) filter(where candidate->>'id'=workspace.accepted_item_id::text),
    count(*) filter(where candidate->>'code'='EL-01'),
    (array_agg(candidate) filter(where candidate->>'id'=workspace.accepted_item_id::text
      and candidate->>'code'='EL-01'))[1]
    into matching,code_matching,item
  from jsonb_array_elements(estimate.categories) category
  cross join lateral jsonb_array_elements(category->'items') candidate;
  if matching<>1 or code_matching<>1 or item is null
     or jsonb_typeof(item->'quantity') is distinct from 'number'
     or jsonb_typeof(item->'unit_price_ht') is distinct from 'number'
     or jsonb_typeof(item->'option') is distinct from 'boolean'
     or jsonb_typeof(item->'id') is distinct from 'string'
     or jsonb_typeof(item->'code') is distinct from 'string'
     or jsonb_typeof(item->'unit') is distinct from 'string'
     or item->>'unit' is distinct from 'u'
     or (item->>'option')::boolean is distinct from false then return null; end if;
  quantity:=(item->>'quantity')::numeric;
  sale:=(item->>'unit_price_ht')::numeric*100;
  if quantity is distinct from 21::numeric or sale is distinct from 2500::numeric
     or sale is distinct from trunc(sale) then return null; end if;
  return jsonb_build_object('number','DEV-TCE-001','version',1,'quantity',21,
    'saleCents',2500,'estimateId',estimate.id,'itemId',workspace.accepted_item_id,
    'fingerprint',encode(pg_catalog.sha256(convert_to(jsonb_build_array(
      estimate.id,estimate.organization_id,estimate.project_id,estimate.estimate_number,
      estimate.revision,estimate.quote_status,workspace.accepted_item_id,item)::text,'UTF8')),'hex'));
exception when others then
  return null;
end;
$$;

create function private.work_library_fingerprint(p_workspace_id uuid)
returns text language sql stable security definer set search_path='' as $$
  with workspace as (
    select candidate.* from private.work_library_workspaces candidate where candidate.id=p_workspace_id
  ), state as (
    select current.* from private.work_library_organization_states current join workspace
      on workspace.organization_id=current.organization_id and workspace.model_key=current.model_key
  ), versions as (
    select coalesce(jsonb_agg(jsonb_build_array(version.version,version.parameters_hash)
      order by version.version),'[]'::jsonb) payload
    from private.work_library_versions version join workspace
      on workspace.organization_id=version.organization_id and workspace.model_key=version.model_key
  ), applications as (
    select coalesce(jsonb_agg(jsonb_build_array(application.application_order,
      application.version,application.sale_cents,application.cost_cents)
      order by application.application_order),'[]'::jsonb) payload
    from private.work_library_applications application join workspace
      on workspace.id=application.workspace_id
  )
  select encode(pg_catalog.sha256(convert_to(jsonb_build_object(
    'projectId',workspace.project_id,'organizationId',workspace.organization_id,
    'model',workspace.model_key,'asOf','2026-12-14',
    'accepted',private.work_library_accepted_snapshot(workspace.id),
    'currentVersion',state.current_version,'versions',versions.payload,
    'applicationCount',workspace.application_count,'applications',applications.payload,
    'draft',jsonb_build_array(workspace.draft_number,workspace.draft_quantity,
      workspace.draft_sale_cents,workspace.draft_version))::text,'UTF8')),'hex')
  from workspace join state on true cross join versions cross join applications
  where private.work_library_accepted_snapshot(workspace.id) is not null
$$;

create function public.get_work_library(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' set timezone='UTC' as $$
declare
  actor uuid:=auth.uid();
  organization uuid;
  actor_role text;
  settings private.work_library_settings%rowtype;
  workspace private.work_library_workspaces%rowtype;
  state private.work_library_organization_states%rowtype;
  accepted jsonb;
  versions jsonb;
  applications jsonb;
  fingerprint text;
begin
  if actor is null or p_project_id is null then raise insufficient_privilege; end if;
  select project.organization_id,membership.role into organization,actor_role
  from public.projects project join public.organization_members membership
    on membership.organization_id=project.organization_id and membership.user_id=actor
  where project.id=p_project_id;
  if organization is null or actor_role not in ('owner','admin') then raise insufficient_privilege; end if;
  select * into strict settings from private.work_library_settings where id;
  select * into workspace from private.work_library_workspaces candidate
    where candidate.project_id=p_project_id and candidate.organization_id=organization;
  if workspace.id is null or not settings.read_enabled
     or private.work_library_access_enabled(organization) is not true then return null; end if;
  select * into state from private.work_library_organization_states candidate
    where candidate.organization_id=organization and candidate.model_key=workspace.model_key;
  accepted:=private.work_library_accepted_snapshot(workspace.id);
  fingerprint:=private.work_library_fingerprint(workspace.id);
  if state.organization_id is null or accepted is null or fingerprint is null
     or state.current_version<>(select count(*) from private.work_library_versions version
       where version.organization_id=organization and version.model_key=workspace.model_key)
     or workspace.application_count<>(select count(*) from private.work_library_applications application
       where application.workspace_id=workspace.id) then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'version',version.version,'requestId',version.request_id,'createdAt',version.created_at,
    'parameters',jsonb_build_object('mechanismCents',version.mechanism_cents,
      'minutes',version.minutes,'hourlyCents',version.hourly_cents,
      'saleCents',version.sale_cents,'priceDate',version.price_date::text,'source',version.source)
    ) order by version.version),'[]'::jsonb) into versions
  from private.work_library_versions version
  where version.organization_id=organization and version.model_key=workspace.model_key;
  select coalesce(jsonb_agg(jsonb_build_object(
    'version',application.version,'requestId',application.request_id,
    'createdAt',application.created_at,'saleCents',application.sale_cents,
    'costCents',application.cost_cents) order by application.application_order),'[]'::jsonb)
    into applications from private.work_library_applications application
  where application.workspace_id=workspace.id;
  return jsonb_build_object(
    'projectId',workspace.project_id,'organizationId',workspace.organization_id,
    'revision',state.current_version+workspace.application_count,
    'canSave',settings.write_enabled,'fingerprint',fingerprint,'asOf','2026-12-14',
    'model','EL-01@1',
    'accepted',jsonb_build_object('number',accepted->>'number','version',(accepted->>'version')::integer,
      'quantity',(accepted->>'quantity')::integer,'saleCents',(accepted->>'saleCents')::integer),
    'draft',jsonb_build_object('number',workspace.draft_number,'quantity',workspace.draft_quantity,
      'saleCents',workspace.draft_sale_cents,'version',workspace.draft_version),
    'versions',versions,'applications',applications);
end;
$$;

create function public.record_work_library(
  p_project_id uuid,p_expected_revision integer,p_fingerprint text,p_action text,
  p_parameters jsonb,p_version integer,p_draft text,p_request_id uuid
) returns jsonb language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
  actor uuid:=auth.uid();
  organization uuid;
  actor_role text;
  settings private.work_library_settings%rowtype;
  workspace private.work_library_workspaces%rowtype;
  state private.work_library_organization_states%rowtype;
  common private.work_library_common_models%rowtype;
  previous private.work_library_versions%rowtype;
  selected private.work_library_versions%rowtype;
  existing private.work_library_requests%rowtype;
  accepted jsonb;
  fingerprint text;
  request_hash text;
  parameters_hash text;
  current_revision integer;
  next_version integer;
  next_application integer;
  computed_cost integer;
begin
  if actor is null or p_project_id is null or p_expected_revision is null or p_expected_revision<0
     or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$'
     or p_action is null or p_action not in ('copy','revise','apply')
     or p_version is null or p_version<0
     or p_request_id is null or p_request_id='00000000-0000-0000-0000-000000000000'::uuid
     or (p_action='copy' and not (p_parameters is null and p_version=0 and p_draft is null))
     or (p_action='revise' and not (private.work_library_parameters_valid(p_parameters)
       and p_version>0 and p_draft is null))
     or (p_action='apply' and not (p_parameters is null and p_version>0
       and p_draft is not null and p_draft='DEV-OUV-002')) then
    raise exception 'WORK_LIBRARY_INPUT_INVALID' using errcode='22023';
  end if;
  request_hash:=encode(pg_catalog.sha256(convert_to(jsonb_build_array(
    p_project_id,p_expected_revision,p_fingerprint,p_action,p_parameters,p_version,p_draft,p_request_id
  )::text,'UTF8')),'hex');

  perform 1 from private.commercial_access_revision where id for share;
  select * into strict settings from private.work_library_settings where id for share;
  select project.organization_id,membership.role into organization,actor_role
  from public.projects project join public.organization_members membership
    on membership.organization_id=project.organization_id and membership.user_id=actor
  where project.id=p_project_id for share of project,membership;
  if organization is null or actor_role not in ('owner','admin') then raise insufficient_privilege; end if;
  select * into state from private.work_library_organization_states candidate
    where candidate.organization_id=organization and candidate.model_key='EL-01@1' for update;
  select * into workspace from private.work_library_workspaces candidate
    where candidate.project_id=p_project_id and candidate.organization_id=organization for update;
  if workspace.id is null or state.organization_id is null then
    raise exception 'WORK_LIBRARY_WORKSPACE_MISSING' using errcode='P1802';
  end if;
  perform 1 from public.estimates estimate where estimate.id=workspace.accepted_estimate_id for share;
  if not found then raise exception 'WORK_LIBRARY_SOURCE_INVALID' using errcode='P1803'; end if;

  if not settings.read_enabled or private.work_library_access_enabled(organization) is not true then
    raise exception 'WORK_LIBRARY_ACCESS_CLOSED' using errcode='42501';
  end if;
  if not settings.write_enabled then
    raise exception 'WORK_LIBRARY_WRITE_CLOSED' using errcode='42501';
  end if;
  accepted:=private.work_library_accepted_snapshot(workspace.id);
  if accepted is null
     or state.current_version<>(select count(*) from private.work_library_versions version
       where version.organization_id=organization and version.model_key=workspace.model_key)
     or workspace.application_count<>(select count(*) from private.work_library_applications application
       where application.workspace_id=workspace.id) then
    raise exception 'WORK_LIBRARY_SOURCE_INVALID' using errcode='P1803';
  end if;

  select * into existing from private.work_library_requests request
    where request.organization_id=organization and request.request_id=p_request_id;
  if existing.request_id is not null then
    if existing.project_id<>p_project_id or existing.actor_user_id<>actor
       or existing.request_hash<>request_hash or existing.action<>p_action then
      raise exception 'WORK_LIBRARY_IDEMPOTENCY_CONFLICT' using errcode='P1807';
    end if;
    return jsonb_build_object('action',existing.action,'requestId',existing.request_id,
      'version',existing.version);
  end if;

  current_revision:=state.current_version+workspace.application_count;
  if current_revision<>p_expected_revision then
    raise exception 'WORK_LIBRARY_STALE_REVISION' using errcode='P1801';
  end if;
  fingerprint:=private.work_library_fingerprint(workspace.id);
  if fingerprint is null or fingerprint<>p_fingerprint then
    raise exception 'WORK_LIBRARY_STALE_FINGERPRINT' using errcode='P1804';
  end if;
  select * into strict common from private.work_library_common_models where model_key=workspace.model_key;

  if p_action='copy' then
    if state.current_version<>0 or exists(select from private.work_library_versions version
      where version.organization_id=organization and version.model_key=workspace.model_key) then
      raise unique_violation using message='WORK_LIBRARY_COPY_EXISTS';
    end if;
    next_version:=1;
    parameters_hash:=private.work_library_parameters_hash(common.mechanism_cents,common.minutes,
      common.hourly_cents,common.sale_cents,common.price_date,common.source);
    insert into private.work_library_versions(
      organization_id,model_key,version,request_id,request_hash,actor_user_id,
      mechanism_cents,minutes,hourly_cents,sale_cents,price_date,source,parameters_hash
    ) values (organization,workspace.model_key,next_version,p_request_id,request_hash,actor,
      common.mechanism_cents,common.minutes,common.hourly_cents,common.sale_cents,
      common.price_date,common.source,parameters_hash);
    update private.work_library_organization_states set current_version=1,updated_at=clock_timestamp()
      where organization_id=organization and model_key=workspace.model_key;
  elsif p_action='revise' then
    if p_version<>state.current_version or state.current_version=0 then
      raise exception 'WORK_LIBRARY_VERSION_STALE' using errcode='P1805';
    end if;
    select * into previous from private.work_library_versions version
      where version.organization_id=organization and version.model_key=workspace.model_key
        and version.version=p_version;
    if previous.version is null or (p_parameters->>'priceDate')::date<date '2026-12-14'-180
       or p_parameters->>'source'=common.source then
      raise exception 'WORK_LIBRARY_VERSION_STALE' using errcode='P1805';
    end if;
    parameters_hash:=private.work_library_parameters_hash(
      (p_parameters->>'mechanismCents')::integer,(p_parameters->>'minutes')::integer,
      (p_parameters->>'hourlyCents')::integer,(p_parameters->>'saleCents')::integer,
      (p_parameters->>'priceDate')::date,p_parameters->>'source');
    if parameters_hash=previous.parameters_hash then
      raise exception 'WORK_LIBRARY_VERSION_STALE' using errcode='P1805';
    end if;
    next_version:=state.current_version+1;
    insert into private.work_library_versions(
      organization_id,model_key,version,request_id,request_hash,actor_user_id,
      mechanism_cents,minutes,hourly_cents,sale_cents,price_date,source,parameters_hash
    ) values (organization,workspace.model_key,next_version,p_request_id,request_hash,actor,
      (p_parameters->>'mechanismCents')::integer,(p_parameters->>'minutes')::integer,
      (p_parameters->>'hourlyCents')::integer,(p_parameters->>'saleCents')::integer,
      (p_parameters->>'priceDate')::date,p_parameters->>'source',parameters_hash);
    update private.work_library_organization_states set current_version=next_version,
      updated_at=clock_timestamp() where organization_id=organization and model_key=workspace.model_key;
  else
    select * into selected from private.work_library_versions version
      where version.organization_id=organization and version.model_key=workspace.model_key
        and version.version=p_version;
    if selected.version is null or selected.price_date<date '2026-12-14'-180 then
      raise exception 'WORK_LIBRARY_VERSION_STALE' using errcode='P1805';
    end if;
    if workspace.application_count>0 and workspace.draft_version=p_version then
      raise exception 'WORK_LIBRARY_DUPLICATE_APPLICATION' using errcode='P1806';
    end if;
    next_version:=p_version;
    next_application:=workspace.application_count+1;
    computed_cost:=((selected.mechanism_cents+24+26)*21
      +round((21::numeric*selected.minutes*selected.hourly_cents)/60))::integer;
    insert into private.work_library_applications(
      workspace_id,organization_id,project_id,model_key,application_order,version,
      request_id,request_hash,actor_user_id,sale_cents,cost_cents,
      source_estimate_id,source_item_id,source_quote_fingerprint,version_parameters_hash,
      previous_version,previous_sale_cents
    ) values (workspace.id,organization,p_project_id,workspace.model_key,next_application,p_version,
      p_request_id,request_hash,actor,selected.sale_cents,computed_cost,
      workspace.accepted_estimate_id,workspace.accepted_item_id,accepted->>'fingerprint',
      selected.parameters_hash,workspace.draft_version,workspace.draft_sale_cents);
    update private.work_library_workspaces set application_count=next_application,
      draft_version=p_version,draft_sale_cents=selected.sale_cents,updated_at=clock_timestamp()
      where id=workspace.id;
  end if;

  insert into private.work_library_requests(
    organization_id,request_id,project_id,workspace_id,action,request_hash,version,actor_user_id
  ) values (organization,p_request_id,p_project_id,workspace.id,p_action,request_hash,next_version,actor);
  return jsonb_build_object('action',p_action,'requestId',p_request_id,'version',next_version);
end;
$$;

revoke all on function private.work_library_reject_mutation(),
  private.work_library_source_valid(text),private.work_library_access_enabled(uuid),
  private.work_library_parameters_valid(jsonb),
  private.work_library_parameters_hash(integer,integer,integer,integer,date,text),
  private.work_library_accepted_snapshot(uuid),private.work_library_fingerprint(uuid),
  public.get_work_library(uuid),
  public.record_work_library(uuid,integer,text,text,jsonb,integer,text,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.get_work_library(uuid),
  public.record_work_library(uuid,integer,text,text,jsonb,integer,text,uuid)
  to authenticated;
