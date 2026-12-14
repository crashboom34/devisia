/*
  TCE V1.6 private costing studies.

  The migration is fail-closed. It adds one configurable commercial capability,
  exposes no financial result, never updates a quote, and keeps every persisted
  input revision private and immutable. Disposable local fixtures are the only
  writers of workspace, source and quote bindings.
*/

insert into private.beta_features(
  feature_key, name, description, category, mode, available, editable,
  base_access, parent_feature_key, secondary_parent_feature_key,
  requires_plans_switch, terms
) values (
  'tce_costing', 'Chiffrage TCE contrôlé',
  'Comparer des paramètres de chiffrage privés aux quantités BIM et au devis accepté sans modifier ce devis.',
  'Devis', 'closed', true, true, false,
  'plan_bim_reconstruction', null, true,
  'Requiert la reconstruction BIM, la 3D et les métrés. Les coûts restent réservés aux responsables de l’entreprise.'
);

create table private.tce_settings (
  id boolean primary key default true check (id),
  read_enabled boolean not null default false,
  write_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into private.tce_settings(id) values (true);

create table private.tce_workspaces (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  quote_id uuid not null references public.estimates(id) on delete restrict,
  current_revision integer not null default 0 check (current_revision >= 0),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(project_id),
  unique(id, organization_id, project_id),
  constraint tce_workspaces_project_organization_fk
    foreign key (project_id, organization_id)
    references public.projects(id, organization_id) on delete cascade
);

create table private.tce_line_sources (
  workspace_id uuid not null references private.tce_workspaces(id) on delete cascade,
  code text not null check (code in ('GO-01','DB-01','PE-01','EL-01')),
  line_order smallint not null check (line_order between 1 and 4),
  unit text not null check (unit in ('m²','u')),
  quantity_origin text not null check (quantity_origin in ('bim','manual')),
  gross_quantity numeric(18,4),
  deductions numeric(18,4),
  measurement_ids text[] not null default '{}'::text[],
  bim_workspace_id uuid not null references private.bim_workspaces(id) on delete restrict,
  bim_authorized_revision integer not null check (bim_authorized_revision > 0),
  source_fingerprint text not null check (source_fingerprint ~ '^[0-9a-f]{64}$'),
  rule_version text not null check (char_length(rule_version) between 1 and 80),
  source_recorded_at timestamptz not null default now(),
  private_reference jsonb not null check (jsonb_typeof(private_reference)='object'),
  primary key(workspace_id, code),
  unique(workspace_id, line_order),
  check (
    (quantity_origin='bim' and code<>'EL-01' and gross_quantity>0
      and deductions>=0 and deductions<gross_quantity and cardinality(measurement_ids)>0)
    or
    (quantity_origin='manual' and code='EL-01' and gross_quantity is null
      and deductions is null and cardinality(measurement_ids)=0)
  )
);

create function private.tce_enforce_workspace_quote_scope()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not exists(
    select from public.estimates estimate
    where estimate.id=new.quote_id and estimate.project_id=new.project_id
      and estimate.organization_id=new.organization_id and estimate.estimate_kind='quote'
      and estimate.quote_status='accepted'
  ) then
    raise exception 'TCE_QUOTE_SCOPE_INVALID' using errcode='23514';
  end if;
  return new;
end;
$$;
create trigger enforce_tce_workspace_quote_scope
  before insert or update of organization_id,project_id,quote_id on private.tce_workspaces
  for each row execute function private.tce_enforce_workspace_quote_scope();

create table private.tce_revisions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  organization_id uuid not null,
  project_id uuid not null,
  revision integer not null check (revision > 0),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  request_id uuid not null,
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  price_date date not null check (price_date between date '2000-01-01' and date '2100-12-31'),
  source_fingerprint text not null check (source_fingerprint ~ '^[0-9a-f]{64}$'),
  bim_workspace_revision integer not null check (bim_workspace_revision > 0),
  bim_authorized_revision integer not null check (bim_authorized_revision > 0),
  bim_confirmation_id uuid not null references private.bim_control_confirmations(id) on delete restrict,
  quote_id uuid not null references public.estimates(id) on delete restrict,
  quote_version bigint not null check (quote_version >= 0),
  quote_fingerprint text not null check (quote_fingerprint ~ '^[0-9a-f]{64}$'),
  rule_version text not null check (char_length(rule_version) between 1 and 80),
  created_at timestamptz not null default clock_timestamp(),
  unique(workspace_id, revision),
  unique(workspace_id, request_id),
  constraint tce_revisions_workspace_tenant_fk
    foreign key (workspace_id, organization_id, project_id)
    references private.tce_workspaces(id, organization_id, project_id) on delete cascade
);

create table private.tce_revision_lines (
  revision_id uuid not null references private.tce_revisions(id) on delete cascade,
  line_order smallint not null check (line_order between 1 and 4),
  code text not null check (code in ('GO-01','DB-01','PE-01','EL-01')),
  manual_quantity numeric(18,4),
  manual_reason text not null,
  waste_percent numeric(5,2) not null check (waste_percent between 0 and 100),
  waste_reason text not null,
  pack_size numeric(18,4) not null check (pack_size > 0 and pack_size <= 10000),
  pack_cost_cents integer not null check (pack_cost_cents between 1 and 1000000),
  units_per_hour numeric(18,4) not null check (units_per_hour between 0.1 and 10000),
  hourly_cost_cents integer not null check (hourly_cost_cents between 1 and 1000000),
  primary key(revision_id, code),
  unique(revision_id, line_order),
  check (
    (manual_quantity is null and manual_reason='')
    or
    (manual_quantity>0 and manual_quantity<=100000
      and char_length(manual_reason) between 4 and 140)
  ),
  check (code<>'EL-01' or (manual_quantity is not null and manual_quantity=trunc(manual_quantity))),
  check ((waste_percent=0 and waste_reason='')
    or (waste_percent>0 and char_length(waste_reason) between 4 and 140))
);

create table private.tce_revision_bindings (
  revision_id uuid not null references private.tce_revisions(id) on delete cascade,
  line_order smallint not null check (line_order between 1 and 4),
  code text not null check (code in ('GO-01','DB-01','PE-01','EL-01')),
  source_quantity numeric(18,4),
  source_unit text not null check (source_unit in ('m²','u')),
  quantity_origin text not null check (quantity_origin in ('bim','manual')),
  source_gross numeric(18,4),
  source_deductions numeric(18,4),
  source_measurement_ids text[] not null,
  source_recorded_at timestamptz not null,
  source_private_reference jsonb not null check (jsonb_typeof(source_private_reference)='object'),
  quote_item_id uuid,
  quote_quantity numeric(18,4),
  quote_unit text,
  primary key(revision_id, code),
  unique(revision_id, line_order),
  check ((quantity_origin='bim' and source_quantity>0)
    or (quantity_origin='manual' and source_quantity is null)),
  check ((quote_item_id is null and quote_quantity is null and quote_unit is null)
    or (quote_item_id is not null and quote_quantity>0 and quote_unit is not null))
);

create index tce_revision_history_idx
  on private.tce_revisions(workspace_id, revision desc, id);
create index tce_revision_lines_order_idx
  on private.tce_revision_lines(revision_id, line_order);
create index tce_revision_bindings_order_idx
  on private.tce_revision_bindings(revision_id, line_order);

alter table private.tce_settings enable row level security;
alter table private.tce_workspaces enable row level security;
alter table private.tce_line_sources enable row level security;
alter table private.tce_revisions enable row level security;
alter table private.tce_revision_lines enable row level security;
alter table private.tce_revision_bindings enable row level security;
revoke all on private.tce_settings,private.tce_workspaces,private.tce_line_sources,
  private.tce_revisions,private.tce_revision_lines,private.tce_revision_bindings
  from public,anon,authenticated,service_role;

create function private.tce_reject_revision_mutation()
returns trigger language plpgsql set search_path='' as $$
begin
  raise exception 'TCE_REVISION_IMMUTABLE' using errcode='55000';
end;
$$;
create trigger reject_tce_revision_mutation before update or delete on private.tce_revisions
  for each row execute function private.tce_reject_revision_mutation();
create trigger reject_tce_line_mutation before update or delete on private.tce_revision_lines
  for each row execute function private.tce_reject_revision_mutation();
create trigger reject_tce_binding_mutation before update or delete on private.tce_revision_bindings
  for each row execute function private.tce_reject_revision_mutation();

create function private.tce_access_enabled(p_organization_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select private.is_org_admin(p_organization_id)
    and private.has_entitlement(p_organization_id,'plans_metres')
    and private.has_entitlement(p_organization_id,'plans_3d')
    and private.has_entitlement(p_organization_id,'plan_bim_reconstruction')
    and private.has_entitlement(p_organization_id,'tce_costing')
$$;

create function private.tce_quote_snapshot(p_quote_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' set timezone='UTC' as $$
declare
  quote public.estimates%rowtype;
  category_row record;
  item_row record;
  item jsonb;
  items jsonb := '[]'::jsonb;
  seen_ids uuid[] := '{}'::uuid[];
  seen_codes text[] := '{}'::text[];
  item_id uuid;
  item_code text;
  item_label text;
  item_unit text;
  item_quantity numeric;
  item_price numeric;
  fingerprint text;
begin
  select * into quote from public.estimates where id=p_quote_id;
  if quote.id is null or quote.estimate_kind<>'quote' or quote.quote_status<>'accepted'
     or quote.estimate_number is null or btrim(quote.estimate_number)=''
     or jsonb_typeof(quote.categories) is distinct from 'array' then
    return null;
  end if;
  for category_row in
    select value,ordinality from jsonb_array_elements(quote.categories) with ordinality
  loop
    if jsonb_typeof(category_row.value->'items') is distinct from 'array' then return null; end if;
    for item_row in
      select value,ordinality from jsonb_array_elements(category_row.value->'items') with ordinality
    loop
      item := item_row.value;
      if jsonb_typeof(item) is distinct from 'object'
         or jsonb_typeof(item->'id') is distinct from 'string'
         or jsonb_typeof(item->'code') is distinct from 'string'
         or jsonb_typeof(item->'poste') is distinct from 'string'
         or jsonb_typeof(item->'unit') is distinct from 'string'
         or coalesce(item->>'id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$'
         or char_length(btrim(coalesce(item->>'code',''))) not between 1 and 32
         or char_length(btrim(coalesce(item->>'poste',''))) not between 1 and 180
         or char_length(btrim(coalesce(item->>'unit',''))) not between 1 and 16
         or jsonb_typeof(item->'quantity') is distinct from 'number'
         or jsonb_typeof(item->'unit_price_ht') is distinct from 'number'
         or (item ? 'option' and jsonb_typeof(item->'option') is distinct from 'boolean') then
        return null;
      end if;
      begin
        item_id := (item->>'id')::uuid;
        item_code := btrim(item->>'code');
        item_label := btrim(item->>'poste');
        item_unit := btrim(item->>'unit');
        item_quantity := (item->>'quantity')::numeric;
        item_price := (item->>'unit_price_ht')::numeric;
      exception when others then return null;
      end;
      if item_id=any(seen_ids) or item_code=any(seen_codes)
         or item_quantity<=0 or item_quantity>100000
         or item_quantity<>round(item_quantity,4)
         or item_price<=0 or item_price>1000000 or item_price<>round(item_price,2) then
        return null;
      end if;
      seen_ids := array_append(seen_ids,item_id);
      seen_codes := array_append(seen_codes,item_code);
      items := items || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'id',item_id,'code',item_code,'label',item_label,'unit',item_unit,
        'quantity',item_quantity,'unitPriceCents',round(item_price*100)::bigint,
        'option',case when item ? 'option' then (item->>'option')::boolean else null end
      )));
    end loop;
  end loop;
  if jsonb_array_length(items)=0 then return null; end if;
  fingerprint := encode(pg_catalog.sha256(convert_to(jsonb_build_array(
    quote.id,quote.project_id,quote.organization_id,quote.estimate_number,
    quote.quote_status,quote.revision,quote.categories
  )::text,'UTF8')),'hex');
  return jsonb_build_object(
    'id',quote.id,'number',quote.estimate_number,'status',quote.quote_status,
    'version',quote.revision,'fingerprint',fingerprint,'items',items
  );
end;
$$;

create function private.tce_lines_valid(p_lines jsonb)
returns boolean language plpgsql stable set search_path='' as $$
declare
  line record;
  expected_codes text[] := array['GO-01','DB-01','PE-01','EL-01'];
  object jsonb;
  manual_quantity numeric;
  manual_reason text;
  waste numeric;
  waste_reason text;
  pack_size numeric;
  pack_cost numeric;
  units_hour numeric;
  hourly_cost numeric;
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines)<>4 then return false; end if;
  for line in select value,ordinality from jsonb_array_elements(p_lines) with ordinality
  loop
    object := line.value;
    if jsonb_typeof(object) is distinct from 'object'
       or (select count(*) from jsonb_object_keys(object))<>9
       or not object ?& array['code','manualQuantity','manualReason','wastePercent','wasteReason',
         'packSize','packCostCents','unitsPerHour','hourlyCostCents']
       or object->>'code'<>expected_codes[line.ordinality]
       or jsonb_typeof(object->'manualReason') is distinct from 'string'
       or jsonb_typeof(object->'wasteReason') is distinct from 'string'
       or jsonb_typeof(object->'wastePercent') is distinct from 'number'
       or jsonb_typeof(object->'packSize') is distinct from 'number'
       or jsonb_typeof(object->'packCostCents') is distinct from 'number'
       or jsonb_typeof(object->'unitsPerHour') is distinct from 'number'
       or jsonb_typeof(object->'hourlyCostCents') is distinct from 'number'
       or jsonb_typeof(object->'manualQuantity') not in ('number','null') then return false;
    end if;
    begin
      manual_quantity := case when jsonb_typeof(object->'manualQuantity')='null'
        then null else (object->>'manualQuantity')::numeric end;
      manual_reason := object->>'manualReason';
      waste := (object->>'wastePercent')::numeric;
      waste_reason := object->>'wasteReason';
      pack_size := (object->>'packSize')::numeric;
      pack_cost := (object->>'packCostCents')::numeric;
      units_hour := (object->>'unitsPerHour')::numeric;
      hourly_cost := (object->>'hourlyCostCents')::numeric;
    exception when others then return false;
    end;
    if manual_reason<>btrim(manual_reason) or waste_reason<>btrim(waste_reason)
       or manual_reason ~ '[[:cntrl:]]' or waste_reason ~ '[[:cntrl:]]'
       or position(chr(8232) in manual_reason)>0 or position(chr(8233) in manual_reason)>0
       or position(chr(8232) in waste_reason)>0 or position(chr(8233) in waste_reason)>0
       or (manual_quantity is null and manual_reason<>'')
       or (manual_quantity is not null and (
         manual_quantity<=0 or manual_quantity>100000 or manual_quantity<>round(manual_quantity,4)
         or char_length(manual_reason) not between 4 and 140))
       or (object->>'code'='EL-01' and (manual_quantity is null or manual_quantity<>trunc(manual_quantity)))
       or waste<0 or waste>100 or waste<>round(waste,2)
       or (waste=0 and waste_reason<>'')
       or (waste>0 and char_length(waste_reason) not between 4 and 140)
       or pack_size<=0 or pack_size>10000 or pack_size<>round(pack_size,4)
       or (object->>'code'='EL-01' and pack_size<>trunc(pack_size))
       or pack_cost<>trunc(pack_cost) or pack_cost not between 1 and 1000000
       or units_hour<0.1 or units_hour>10000 or units_hour<>round(units_hour,4)
       or hourly_cost<>trunc(hourly_cost) or hourly_cost not between 1 and 1000000 then return false;
    end if;
  end loop;
  return true;
exception when others then
  return false;
end;
$$;

create function private.tce_sources_match(
  p_workspace_id uuid,p_bim_workspace_id uuid,p_authorized_revision integer,p_fingerprint text
) returns boolean language sql stable security definer set search_path='' as $$
  select count(*)=4
    and bool_and(source.bim_workspace_id=p_bim_workspace_id)
    and bool_and(source.bim_authorized_revision=p_authorized_revision)
    and bool_and(source.source_fingerprint=p_fingerprint)
    and array_agg(source.code order by source.line_order)=array['GO-01','DB-01','PE-01','EL-01']
  from private.tce_line_sources source where source.workspace_id=p_workspace_id
$$;

create function public.get_project_tce_workspace(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' set timezone='UTC' as $$
declare
  actor uuid := auth.uid();
  organization uuid;
  actor_role text;
  settings private.tce_settings%rowtype;
  workspace private.tce_workspaces%rowtype;
  bim private.bim_workspaces%rowtype;
  bim_fingerprint text;
  confirmed boolean := false;
  quote jsonb;
  sources jsonb := '[]'::jsonb;
  history jsonb := '[]'::jsonb;
begin
  if actor is null or p_project_id is null then raise insufficient_privilege; end if;
  select project.organization_id,membership.role into organization,actor_role
  from public.projects project join public.organization_members membership
    on membership.organization_id=project.organization_id and membership.user_id=actor
  where project.id=p_project_id;
  if organization is null or actor_role not in ('owner','admin') then raise insufficient_privilege; end if;
  select * into strict settings from private.tce_settings where id;
  select * into workspace from private.tce_workspaces candidate
    where candidate.project_id=p_project_id and candidate.organization_id=organization;
  if workspace.id is null or not settings.read_enabled or not private.tce_access_enabled(organization) then return null; end if;
  select * into bim from private.bim_workspaces candidate
    where candidate.project_id=p_project_id and candidate.organization_id=organization;
  if bim.id is null or not private.bim_sources_valid(bim.id)
     or private.bim_scale_status(bim)<>'verified' then return null; end if;
  select revision.source_fingerprint into bim_fingerprint
  from private.bim_workspace_revisions revision
  where revision.workspace_id=bim.id and revision.revision=bim.authorized_revision;
  if bim_fingerprint is null or not private.tce_sources_match(
       workspace.id,bim.id,bim.authorized_revision,bim_fingerprint) then return null; end if;
  quote := private.tce_quote_snapshot(workspace.quote_id);
  if quote is null then return null; end if;
  confirmed := bim.last_confirmation_id is not null and exists(
    select from private.bim_control_confirmations confirmation
    where confirmation.id=bim.last_confirmation_id and confirmation.workspace_id=bim.id
      and confirmation.result_lock_version=bim.lock_version
      and confirmation.revision=bim.authorized_revision
  );
  select coalesce(jsonb_agg(jsonb_build_object(
    'code',source.code,'unit',source.unit,'measurementIds',to_jsonb(source.measurement_ids),
    'revision',bim.lock_version,'fingerprint',bim_fingerprint,'scaleVerified',true,
    'gross',source.gross_quantity,'deductions',source.deductions
  ) order by source.line_order),'[]'::jsonb) into sources
  from private.tce_line_sources source
  where source.workspace_id=workspace.id and source.quantity_origin='bim';
  with recent as (
    select revision.* from private.tce_revisions revision
    where revision.workspace_id=workspace.id order by revision.revision desc limit 24
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',revision.id,'revision',revision.revision,'createdAt',revision.created_at,
    'priceDate',revision.price_date,'sourceFingerprint',revision.source_fingerprint,
    'bimRevision',revision.bim_workspace_revision,'quoteFingerprint',revision.quote_fingerprint,
    'ruleVersion',revision.rule_version,
    'lines',(select coalesce(jsonb_agg(jsonb_build_object(
      'code',line.code,'manualQuantity',line.manual_quantity,'manualReason',line.manual_reason,
      'wastePercent',line.waste_percent,'wasteReason',line.waste_reason,
      'packSize',line.pack_size,'packCostCents',line.pack_cost_cents,
      'unitsPerHour',line.units_per_hour,'hourlyCostCents',line.hourly_cost_cents
    ) order by line.line_order),'[]'::jsonb) from private.tce_revision_lines line where line.revision_id=revision.id),
    'bindings',(select coalesce(jsonb_agg(jsonb_build_object(
      'code',binding.code,'sourceQuantity',binding.source_quantity,'sourceUnit',binding.source_unit,
      'quantityOrigin',binding.quantity_origin,'quoteItemId',binding.quote_item_id,
      'quoteQuantity',binding.quote_quantity,'quoteUnit',binding.quote_unit
    ) order by binding.line_order),'[]'::jsonb) from private.tce_revision_bindings binding where binding.revision_id=revision.id)
  ) order by revision.revision),'[]'::jsonb) into history from recent revision;
  return jsonb_build_object(
    'projectId',p_project_id,'organizationId',organization,'permission','tce_costing',
    'requiredPermissions',jsonb_build_array('tce_costing','plan_bim_reconstruction','plans_3d','plans_metres'),
    'accessEnabled',true,'canSave',settings.write_enabled and confirmed,
    'warnings',case when confirmed then '[]'::jsonb else jsonb_build_array('bim_confirmation_missing') end,
    'saveBlockedReason',case when not settings.write_enabled then 'write_closed'
      when not confirmed then 'bim_confirmation_missing' else null end,
    'revision',workspace.current_revision,'sourceFingerprint',bim_fingerprint,
    'bimRevision',bim.lock_version,'sources',sources,'quote',quote,'history',history
  );
end;
$$;

create function public.save_project_tce_revision(
  p_project_id uuid,p_expected_revision integer,p_bim_revision integer,
  p_source_fingerprint text,p_quote_fingerprint text,p_request_id uuid,
  p_price_date date,p_lines jsonb
) returns jsonb language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
  actor uuid := auth.uid();
  organization uuid;
  actor_role text;
  settings private.tce_settings%rowtype;
  bim_settings private.bim_settings%rowtype;
  workspace private.tce_workspaces%rowtype;
  bim private.bim_workspaces%rowtype;
  confirmation_id uuid;
  bim_fingerprint text;
  quote jsonb;
  request_hash text;
  existing private.tce_revisions%rowtype;
  revision_id uuid;
  next_revision integer;
  line record;
  object jsonb;
  source private.tce_line_sources%rowtype;
  quote_item jsonb;
begin
  if actor is null or p_project_id is null or p_expected_revision is null or p_expected_revision<0
     or p_bim_revision is null or p_bim_revision<=0 or p_request_id is null
     or p_price_date is null or p_price_date not between date '2000-01-01' and date '2100-12-31'
     or p_source_fingerprint is null or p_source_fingerprint !~ '^[0-9a-f]{64}$'
     or p_quote_fingerprint is null or p_quote_fingerprint !~ '^[0-9a-f]{64}$'
     or not private.tce_lines_valid(p_lines) then
    raise exception 'TCE_INPUT_INVALID' using errcode='22023';
  end if;
  request_hash := encode(pg_catalog.sha256(convert_to(jsonb_build_array(
    p_project_id,p_expected_revision,p_bim_revision,p_source_fingerprint,
    p_quote_fingerprint,p_request_id,p_price_date,p_lines
  )::text,'UTF8')),'hex');

  perform 1 from private.commercial_access_revision where id for share;
  select * into strict bim_settings from private.bim_settings where id for share;
  select * into strict settings from private.tce_settings where id for share;
  select project.organization_id,membership.role into organization,actor_role
  from public.projects project join public.organization_members membership
    on membership.organization_id=project.organization_id and membership.user_id=actor
  where project.id=p_project_id for share of project,membership;
  if organization is null or actor_role not in ('owner','admin') then raise insufficient_privilege; end if;
  select * into workspace from private.tce_workspaces candidate
    where candidate.project_id=p_project_id and candidate.organization_id=organization for update;
  if workspace.id is null then raise exception 'TCE_WORKSPACE_MISSING' using errcode='P1602'; end if;
  if not settings.read_enabled or not private.tce_access_enabled(organization) then
    raise exception 'TCE_ACCESS_CLOSED' using errcode='42501';
  end if;
  if not settings.write_enabled then raise exception 'TCE_WRITE_CLOSED' using errcode='42501'; end if;

  select * into bim from private.bim_workspaces candidate
    where candidate.project_id=p_project_id and candidate.organization_id=organization for share;
  if bim.id is null or not bim_settings.reconstruction_enabled
     or not private.bim_lock_sources_for_confirmation(bim.id)
     or private.bim_scale_status(bim)<>'verified' then
    raise exception 'TCE_BIM_SOURCE_INVALID' using errcode='P1603';
  end if;
  perform locked_source.code from private.tce_line_sources locked_source
    where locked_source.workspace_id=workspace.id order by locked_source.line_order
    for share of locked_source;
  select revision.source_fingerprint into bim_fingerprint
  from private.bim_workspace_revisions revision
  where revision.workspace_id=bim.id and revision.revision=bim.authorized_revision for share;
  if bim_fingerprint is null or not private.tce_sources_match(
       workspace.id,bim.id,bim.authorized_revision,bim_fingerprint) then
    raise exception 'TCE_BIM_SOURCE_INVALID' using errcode='P1603';
  end if;
  select confirmation.id into confirmation_id
  from private.bim_control_confirmations confirmation
  where confirmation.id=bim.last_confirmation_id and confirmation.workspace_id=bim.id
    and confirmation.result_lock_version=bim.lock_version
    and confirmation.revision=bim.authorized_revision for share;
  if confirmation_id is null then raise exception 'TCE_BIM_UNCONFIRMED' using errcode='P1604'; end if;
  perform 1 from public.estimates estimate where estimate.id=workspace.quote_id for share;
  quote := private.tce_quote_snapshot(workspace.quote_id);
  if quote is null then raise exception 'TCE_QUOTE_STALE' using errcode='P1606'; end if;

  if not settings.read_enabled or not settings.write_enabled
     or not private.tce_access_enabled(organization) then
    raise exception 'TCE_ACCESS_CLOSED' using errcode='42501';
  end if;
  select * into existing from private.tce_revisions revision
  where revision.workspace_id=workspace.id and revision.request_id=p_request_id;
  if existing.id is not null then
    if existing.actor_user_id<>actor or existing.request_hash<>request_hash then
      raise exception 'TCE_IDEMPOTENCY_CONFLICT' using errcode='P1607';
    end if;
    return jsonb_build_object('projectId',p_project_id,'revision',existing.revision,
      'id',existing.id,'idempotentReplay',true);
  end if;
  if workspace.current_revision<>p_expected_revision then
    raise exception 'TCE_STALE' using errcode='P1601';
  end if;
  if bim.lock_version<>p_bim_revision or bim_fingerprint<>p_source_fingerprint then
    raise exception 'TCE_SOURCE_STALE' using errcode='P1605';
  end if;
  if quote->>'fingerprint'<>p_quote_fingerprint then
    raise exception 'TCE_QUOTE_STALE' using errcode='P1606';
  end if;
  next_revision := workspace.current_revision+1;
  insert into private.tce_revisions(
    workspace_id,organization_id,project_id,revision,actor_user_id,request_id,request_hash,
    price_date,source_fingerprint,bim_workspace_revision,bim_authorized_revision,
    bim_confirmation_id,quote_id,quote_version,quote_fingerprint,rule_version
  ) values (
    workspace.id,organization,p_project_id,next_revision,actor,p_request_id,request_hash,
    p_price_date,bim_fingerprint,bim.lock_version,bim.authorized_revision,
    confirmation_id,workspace.quote_id,(quote->>'version')::bigint,quote->>'fingerprint','tce-rive-03-v1'
  ) returning id into revision_id;
  for line in select value,ordinality from jsonb_array_elements(p_lines) with ordinality
  loop
    object := line.value;
    insert into private.tce_revision_lines(
      revision_id,line_order,code,manual_quantity,manual_reason,waste_percent,waste_reason,
      pack_size,pack_cost_cents,units_per_hour,hourly_cost_cents
    ) values (
      revision_id,line.ordinality,object->>'code',case when jsonb_typeof(object->'manualQuantity')='null'
        then null else (object->>'manualQuantity')::numeric end,object->>'manualReason',
      (object->>'wastePercent')::numeric,object->>'wasteReason',(object->>'packSize')::numeric,
      (object->>'packCostCents')::integer,(object->>'unitsPerHour')::numeric,
      (object->>'hourlyCostCents')::integer
    );
    select * into strict source from private.tce_line_sources candidate
      where candidate.workspace_id=workspace.id and candidate.code=object->>'code';
    select item.value into quote_item from jsonb_array_elements(quote->'items') item(value)
      where item.value->>'code'=source.code
        and coalesce((item.value->>'option')::boolean,false)=false;
    insert into private.tce_revision_bindings(
      revision_id,line_order,code,source_quantity,source_unit,quantity_origin,
      source_gross,source_deductions,source_measurement_ids,source_recorded_at,
      source_private_reference,quote_item_id,quote_quantity,quote_unit
    ) values (
      revision_id,line.ordinality,source.code,
      case when source.quantity_origin='bim' then source.gross_quantity-source.deductions else null end,
      source.unit,source.quantity_origin,
      source.gross_quantity,source.deductions,source.measurement_ids,source.source_recorded_at,
      source.private_reference,(quote_item->>'id')::uuid,(quote_item->>'quantity')::numeric,quote_item->>'unit'
    );
  end loop;
  update private.tce_workspaces set current_revision=next_revision,updated_at=clock_timestamp()
    where id=workspace.id;
  return jsonb_build_object('projectId',p_project_id,'revision',next_revision,
    'id',revision_id,'idempotentReplay',false);
end;
$$;

revoke all on function private.tce_reject_revision_mutation(),
  private.tce_enforce_workspace_quote_scope(),
  private.tce_access_enabled(uuid),private.tce_quote_snapshot(uuid),
  private.tce_lines_valid(jsonb),private.tce_sources_match(uuid,uuid,integer,text),
  public.get_project_tce_workspace(uuid),
  public.save_project_tce_revision(uuid,integer,integer,text,text,uuid,date,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.get_project_tce_workspace(uuid),
  public.save_project_tce_revision(uuid,integer,integer,text,text,uuid,date,jsonb)
  to authenticated;
