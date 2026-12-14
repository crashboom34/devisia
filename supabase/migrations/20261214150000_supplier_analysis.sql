/*
  V1.7 synthetic supplier-document analysis.

  This migration is fail closed. It stores only private, human-approved source
  facts. It creates no order, payment, stock movement, accounting entry or job
  cost and never changes the accepted quote or the TCE workspace.
*/

insert into private.beta_features(
  feature_key,name,description,category,mode,available,editable,base_access,
  parent_feature_key,secondary_parent_feature_key,requires_plans_switch,terms
) values (
  'supplier_analysis','Analyse fournisseurs contrôlée',
  'Comparer des pièces fournisseurs validées à un besoin TCE sans commander ni payer.',
  'Fournisseurs','closed',true,true,false,'tce_costing',null,false,
  'Réservé aux responsables habilités. Les pièces doivent être validées et propres.'
);

create table private.supplier_settings (
  id boolean primary key default true check(id),
  read_enabled boolean not null default false,
  write_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into private.supplier_settings(id) values(true);

create table private.supplier_workspaces (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  tce_workspace_id uuid not null references private.tce_workspaces(id) on delete restrict,
  current_revision integer not null default 0 check(current_revision between 0 and 5),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(project_id),
  unique(id,organization_id,project_id),
  constraint supplier_workspace_project_org_fk foreign key(project_id,organization_id)
    references public.projects(id,organization_id) on delete cascade,
  constraint supplier_workspace_tce_org_fk foreign key(tce_workspace_id,organization_id,project_id)
    references private.tce_workspaces(id,organization_id,project_id) on delete restrict
);

create table private.supplier_sources (
  workspace_id uuid not null references private.supplier_workspaces(id) on delete cascade,
  organization_id uuid not null,
  project_id uuid not null,
  code text not null check(code in ('A','B','C','F','X')),
  source_order smallint not null check(source_order between 1 and 5),
  document_version_id uuid not null references public.plan_document_versions(id) on delete restrict,
  sha256_hex text not null check(sha256_hex ~ '^[0-9a-f]{64}$'),
  file_size_bytes bigint not null check(file_size_bytes > 0),
  page_number integer not null check(page_number=1),
  supplier text not null,
  kind text not null check(kind in ('offer','invoice','credit')),
  document_number text not null,
  document_date date not null,
  currency text not null check(currency='EUR'),
  supplier_reference text not null,
  product_code text not null,
  sale_unit text not null check(sale_unit in ('box','each')),
  pack integer not null check(pack>0),
  sale_count integer not null check(sale_count>0),
  unit_cents integer not null check(unit_cents>0),
  discount_bps integer not null check(discount_bps between 0 and 10000),
  freight_cents integer not null check(freight_cents>=0),
  tax_bps integer not null check(tax_bps=2000),
  ht_cents integer not null check(ht_cents>0),
  vat_cents integer not null check(vat_cents>0),
  ttc_cents integer not null check(ttc_cents>0),
  related_number text,
  uncertain boolean not null,
  expected_received integer not null,
  compatible_with_need boolean not null,
  payment_status text not null default 'none' check(payment_status='none'),
  primary key(workspace_id,code),
  unique(workspace_id,source_order),
  unique(organization_id,document_version_id),
  unique(organization_id,sha256_hex),
  unique(organization_id,supplier,kind,document_number),
  constraint supplier_source_workspace_org_fk foreign key(workspace_id,organization_id,project_id)
    references private.supplier_workspaces(id,organization_id,project_id) on delete cascade,
  check(
    (code='A' and source_order=1 and supplier='Nord Elec' and kind='offer'
      and sha256_hex='3b4bc48ec2340edaf0328a3ba61fd21c095613df529ce44b73bdf101cd168fe2'
      and file_size_bytes=1772
      and document_number='NE-2601' and document_date=date '2026-12-01'
      and supplier_reference='NE10' and product_code='EL-01' and sale_unit='box'
      and pack=10 and sale_count=3 and unit_cents=4800 and discount_bps=500
      and freight_cents=600 and ht_cents=14280 and vat_cents=2856 and ttc_cents=17136
      and related_number is null and not uncertain and expected_received=0 and compatible_with_need)
    or
    (code='B' and source_order=2 and supplier='Sud Appareillage' and kind='offer'
      and sha256_hex='165724e4399ed1521d942082fb2173172bdac5c3e79abc006fdb1f9a3aa0e0ed'
      and file_size_bytes=1776
      and document_number='SA-804' and document_date=date '2026-12-02'
      and supplier_reference='SA-U' and product_code='EL-01' and sale_unit='each'
      and pack=1 and sale_count=21 and unit_cents=645 and discount_bps=250
      and freight_cents=750 and ht_cents=13956 and vat_cents=2791 and ttc_cents=16747
      and related_number is null and uncertain and expected_received=0 and compatible_with_need)
    or
    (code='C' and source_order=3 and supplier='Nord Elec' and kind='credit'
      and sha256_hex='d8296feba6b248a5b2b96010ed5af1b650aae6e7bc8b7ebaf09f87c943ae9fd2'
      and file_size_bytes=1773
      and document_number='NE-A47' and document_date=date '2026-12-11'
      and supplier_reference='NE10' and product_code='EL-01' and sale_unit='box'
      and pack=10 and sale_count=1 and unit_cents=4800 and discount_bps=500
      and freight_cents=0 and ht_cents=4560 and vat_cents=912 and ttc_cents=5472
      and related_number='NE-F312' and not uncertain and expected_received=-10 and compatible_with_need)
    or
    (code='F' and source_order=4 and supplier='Nord Elec' and kind='invoice'
      and sha256_hex='f5b4714fb2bb62a8798043443c88c1b7c537c4f2ad512bf633f4c0f0a8739b7e'
      and file_size_bytes=1779
      and document_number='NE-F312' and document_date=date '2026-12-08'
      and supplier_reference='NE10' and product_code='EL-01' and sale_unit='box'
      and pack=10 and sale_count=2 and unit_cents=4800 and discount_bps=500
      and freight_cents=600 and ht_cents=9720 and vat_cents=1944 and ttc_cents=11664
      and related_number='NE-2601' and not uncertain and expected_received=20 and compatible_with_need)
    or
    (code='X' and source_order=5 and supplier='Sud Appareillage' and kind='offer'
      and sha256_hex='f61f0558a6e2be6a78d7c47369c5ba9bc7368b2989ff555630c982ee7e2c846d'
      and file_size_bytes=1777
      and document_number='SA-809' and document_date=date '2026-12-03'
      and supplier_reference='SA-IP55' and product_code='EL-55' and sale_unit='each'
      and pack=1 and sale_count=21 and unit_cents=500 and discount_bps=0
      and freight_cents=0 and ht_cents=10500 and vat_cents=2100 and ttc_cents=12600
      and related_number is null and not uncertain and expected_received=0 and not compatible_with_need)
  )
);

create table private.supplier_approvals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  organization_id uuid not null,
  project_id uuid not null,
  code text not null check(code in ('A','B','C','F','X')),
  revision integer not null check(revision between 1 and 5),
  request_id uuid not null,
  request_hash text not null check(request_hash ~ '^[0-9a-f]{64}$'),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  approved_at timestamptz not null default clock_timestamp(),
  received integer not null,
  unit_cents integer not null check(unit_cents>0),
  document_version_id uuid not null references public.plan_document_versions(id) on delete restrict,
  sha256_hex text not null check(sha256_hex ~ '^[0-9a-f]{64}$'),
  supplier text not null,
  document_number text not null,
  document_date date not null,
  kind text not null check(kind in ('offer','invoice','credit')),
  payment_status text not null check(payment_status='none'),
  related_approval_id uuid references private.supplier_approvals(id) on delete restrict,
  unique(workspace_id,revision),
  unique(workspace_id,request_id),
  unique(workspace_id,code),
  unique(organization_id,document_version_id),
  unique(organization_id,sha256_hex),
  unique(organization_id,supplier,kind,document_number),
  constraint supplier_approval_workspace_org_fk foreign key(workspace_id,organization_id,project_id)
    references private.supplier_workspaces(id,organization_id,project_id) on delete cascade,
  check((kind='credit')=(related_approval_id is not null)),
  check((kind='offer' and received=0) or (kind='invoice' and received>0)
    or (kind='credit' and received<0))
);

create index supplier_approval_history_idx
  on private.supplier_approvals(organization_id,supplier,document_date,revision);

alter table private.supplier_settings enable row level security;
alter table private.supplier_workspaces enable row level security;
alter table private.supplier_sources enable row level security;
alter table private.supplier_approvals enable row level security;
revoke all on private.supplier_settings,private.supplier_workspaces,
  private.supplier_sources,private.supplier_approvals
  from public,anon,authenticated,service_role;

create function private.supplier_reject_mutation()
returns trigger language plpgsql set search_path='' as $$
begin
  raise exception 'SUPPLIER_APPROVAL_IMMUTABLE' using errcode='55000';
end;
$$;
create trigger reject_supplier_approval_mutation before update or delete on private.supplier_approvals
  for each row execute function private.supplier_reject_mutation();
create trigger reject_supplier_source_mutation before update or delete on private.supplier_sources
  for each row execute function private.supplier_reject_mutation();

create function private.supplier_access_enabled(p_organization_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select private.is_org_admin(p_organization_id)
    and private.has_entitlement(p_organization_id,'tce_costing')
    and private.has_entitlement(p_organization_id,'supplier_analysis')
$$;

create function private.supplier_source_fingerprint(p_workspace_id uuid)
returns text language sql stable security definer set search_path='' as $$
  select case when count(*)=5 then encode(pg_catalog.sha256(convert_to(string_agg(
    source.code||':'||source.document_version_id::text||':'||source.sha256_hex||':'||source.file_size_bytes::text,
    '|' order by source.code),'UTF8')),'hex') end
  from private.supplier_sources source where source.workspace_id=p_workspace_id
$$;

create function private.supplier_sources_valid(p_workspace_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select count(*)=5
    and array_agg(source.code order by source.code)=array['A','B','C','F','X']
    and bool_and(coalesce(source.organization_id=workspace.organization_id
      and source.project_id=workspace.project_id
      and version.organization_id=workspace.organization_id
      and version.project_id=workspace.project_id and version.validation_status='validated'
      and version.sha256_hex=source.sha256_hex and version.file_size_bytes=source.file_size_bytes
      and version.page_count=1 and version.validated_at is not null and version.deleted_at is null
      and document.id=version.document_id and document.organization_id=workspace.organization_id
      and document.project_id=workspace.project_id and document.deleted_at is null
      and document.media_type='application/pdf' and document.classification='other'
      and document.original_file_name=('supplier-'||lower(source.code)||'.pdf')
      and scan.organization_id=workspace.organization_id and scan.project_id=workspace.project_id
      and scan.status='clean' and scan.receipt_verdict='clean'
      and scan.receipt_sha256_hex=source.sha256_hex and scan.receipt_page_count=1,false))
  from private.supplier_sources source
  join private.supplier_workspaces workspace on workspace.id=source.workspace_id
  join public.plan_document_versions version on version.id=source.document_version_id
  join public.plan_documents document on document.id=version.document_id
  join private.plan_scan_jobs scan on scan.version_id=version.id
  where source.workspace_id=p_workspace_id
$$;

create function private.supplier_tce_need_valid(p_workspace_id uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare
  workspace private.supplier_workspaces%rowtype;
  tce private.tce_workspaces%rowtype;
  bim private.bim_workspaces%rowtype;
  fingerprint text;
  quote jsonb;
begin
  select * into workspace from private.supplier_workspaces where id=p_workspace_id;
  if workspace.id is null then return false; end if;
  select * into tce from private.tce_workspaces where id=workspace.tce_workspace_id
    and organization_id=workspace.organization_id and project_id=workspace.project_id;
  if tce.id is null or not exists(select from private.tce_settings where id and read_enabled)
     or not exists(select from private.bim_settings where id and reconstruction_enabled
       and not import_enabled and not export_enabled)
     or private.tce_access_enabled(workspace.organization_id) is not true then return false; end if;
  select * into bim from private.bim_workspaces where organization_id=workspace.organization_id
    and project_id=workspace.project_id;
  if bim.id is null or private.bim_sources_valid(bim.id) is not true
     or private.bim_scale_status(bim)<>'verified' then return false; end if;
  select revision.source_fingerprint into fingerprint from private.bim_workspace_revisions revision
    where revision.workspace_id=bim.id and revision.revision=bim.authorized_revision;
  if fingerprint is null or private.tce_sources_match(tce.id,bim.id,bim.authorized_revision,fingerprint) is not true
     or not exists(select from private.bim_control_confirmations confirmation
       where confirmation.id=bim.last_confirmation_id and confirmation.workspace_id=bim.id
         and confirmation.result_lock_version=bim.lock_version
         and confirmation.revision=bim.authorized_revision)
     or (select count(*) from private.tce_line_sources source
       where source.workspace_id=tce.id and source.code='EL-01'
         and source.quantity_origin='manual' and source.unit='u')<>1
     or not exists(select from public.estimates estimate where estimate.id=tce.quote_id
       and estimate.organization_id=workspace.organization_id and estimate.project_id=workspace.project_id
       and estimate.estimate_kind='quote' and estimate.quote_status='accepted') then return false; end if;
  quote:=private.tce_quote_snapshot(tce.quote_id);
  return quote is not null and quote->>'number'='DEV-TCE-001'
    and (quote->>'version')::integer=1 and quote->>'status'='accepted'
    and (select count(*)=1 from jsonb_array_elements(quote->'items') item
      where item->>'code'='EL-01' and (item->>'quantity')::numeric=21
        and item->>'unit'='u' and item->>'id'='16800000-0000-4000-c000-000000000004'
        and coalesce((item->>'option')::boolean,false)=false) is true;
end;
$$;

create function public.get_supplier_workspace(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' set timezone='UTC' as $$
declare
  actor uuid:=auth.uid();
  organization uuid;
  actor_role text;
  settings private.supplier_settings%rowtype;
  workspace private.supplier_workspaces%rowtype;
  fingerprint text;
  sources jsonb;
  history jsonb;
begin
  if actor is null or p_project_id is null then raise insufficient_privilege; end if;
  select project.organization_id,membership.role into organization,actor_role
  from public.projects project join public.organization_members membership
    on membership.organization_id=project.organization_id and membership.user_id=actor
  where project.id=p_project_id;
  if organization is null or actor_role not in ('owner','admin') then raise insufficient_privilege; end if;
  select * into strict settings from private.supplier_settings where id;
  select * into workspace from private.supplier_workspaces candidate
    where candidate.project_id=p_project_id and candidate.organization_id=organization;
  if workspace.id is null or not settings.read_enabled
     or private.supplier_access_enabled(organization) is not true
     or private.supplier_sources_valid(workspace.id) is not true
     or private.supplier_tce_need_valid(workspace.id) is not true then return null; end if;
  fingerprint:=private.supplier_source_fingerprint(workspace.id);
  select jsonb_agg(jsonb_build_object('code',source.code,
    'documentVersionId',source.document_version_id,'sha256',source.sha256_hex,
    'bytes',source.file_size_bytes,'page',source.page_number) order by source.source_order)
    into sources from private.supplier_sources source where source.workspace_id=workspace.id;
  select coalesce(jsonb_agg(jsonb_build_object('code',approval.code,'revision',approval.revision,
    'requestId',approval.request_id,'approvedAt',approval.approved_at,'received',approval.received,
    'unitCents',approval.unit_cents,'documentVersionId',approval.document_version_id,
    'sha256',approval.sha256_hex) order by approval.revision),'[]'::jsonb)
    into history from private.supplier_approvals approval where approval.workspace_id=workspace.id;
  return jsonb_build_object('projectId',p_project_id,'organizationId',organization,
    'revision',workspace.current_revision,
    'canSave',settings.write_enabled and workspace.current_revision<5,
    'need',jsonb_build_object('code','EL-01','quantity',21,'quote','DEV-TCE-001','version',1),
    'fingerprint',fingerprint,'sources',sources,'history',history);
end;
$$;

create function public.approve_supplier_document(
  p_project_id uuid,p_expected_revision integer,p_fingerprint text,
  p_document_version_id uuid,p_sha256 text,p_unit_cents integer,
  p_received integer,p_request_id uuid
) returns jsonb language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
  actor uuid:=auth.uid();
  organization uuid;
  actor_role text;
  settings private.supplier_settings%rowtype;
  tce_settings private.tce_settings%rowtype;
  bim_settings private.bim_settings%rowtype;
  workspace private.supplier_workspaces%rowtype;
  tce private.tce_workspaces%rowtype;
  bim private.bim_workspaces%rowtype;
  source private.supplier_sources%rowtype;
  existing private.supplier_approvals%rowtype;
  invoice private.supplier_approvals%rowtype;
  fingerprint text;
  bim_fingerprint text;
  quote jsonb;
  request_hash text;
  next_revision integer;
begin
  if actor is null or p_project_id is null or p_expected_revision is null
     or p_expected_revision not between 0 and 5 or p_fingerprint is null
     or p_fingerprint !~ '^[0-9a-f]{64}$' or p_document_version_id is null
     or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
     or p_unit_cents is null or p_unit_cents<=0 or p_received is null or p_request_id is null then
    raise exception 'SUPPLIER_INPUT_INVALID' using errcode='22023';
  end if;
  request_hash:=encode(pg_catalog.sha256(convert_to(jsonb_build_array(
    p_project_id,p_expected_revision,p_fingerprint,p_document_version_id,
    p_sha256,p_unit_cents,p_received,p_request_id)::text,'UTF8')),'hex');

  perform 1 from private.commercial_access_revision where id for share;
  select * into strict bim_settings from private.bim_settings where id for share;
  select * into strict tce_settings from private.tce_settings where id for share;
  select * into strict settings from private.supplier_settings where id for share;
  select project.organization_id,membership.role into organization,actor_role
  from public.projects project join public.organization_members membership
    on membership.organization_id=project.organization_id and membership.user_id=actor
  where project.id=p_project_id for share of project,membership;
  if organization is null or actor_role not in ('owner','admin') then raise insufficient_privilege; end if;
  select * into workspace from private.supplier_workspaces candidate
    where candidate.project_id=p_project_id and candidate.organization_id=organization for update;
  if workspace.id is null then raise exception 'SUPPLIER_WORKSPACE_MISSING' using errcode='P1702'; end if;
  if not settings.read_enabled or private.supplier_access_enabled(organization) is not true then
    raise exception 'SUPPLIER_ACCESS_CLOSED' using errcode='42501';
  end if;
  if not settings.write_enabled then raise exception 'SUPPLIER_WRITE_CLOSED' using errcode='42501'; end if;

  select * into tce from private.tce_workspaces candidate where candidate.id=workspace.tce_workspace_id
    and candidate.organization_id=organization and candidate.project_id=p_project_id for share;
  select * into bim from private.bim_workspaces candidate where candidate.organization_id=organization
    and candidate.project_id=p_project_id for share;
  if tce.id is null or bim.id is null or not tce_settings.read_enabled
     or not bim_settings.reconstruction_enabled or private.tce_access_enabled(organization) is not true
     or private.bim_lock_sources_for_confirmation(bim.id) is not true
     or private.bim_scale_status(bim)<>'verified' then
    raise exception 'SUPPLIER_SOURCE_INVALID' using errcode='P1703';
  end if;
  perform locked_source.code from private.tce_line_sources locked_source
    where locked_source.workspace_id=tce.id order by locked_source.line_order for share of locked_source;
  select revision.source_fingerprint into bim_fingerprint from private.bim_workspace_revisions revision
    where revision.workspace_id=bim.id and revision.revision=bim.authorized_revision for share;
  perform 1 from private.bim_control_confirmations confirmation
    where confirmation.id=bim.last_confirmation_id and confirmation.workspace_id=bim.id
      and confirmation.result_lock_version=bim.lock_version and confirmation.revision=bim.authorized_revision for share;
  if not found or bim_fingerprint is null
     or private.tce_sources_match(tce.id,bim.id,bim.authorized_revision,bim_fingerprint) is not true
     or (select count(*) from private.tce_line_sources line where line.workspace_id=tce.id
       and line.code='EL-01' and line.quantity_origin='manual' and line.unit='u')<>1 then
    raise exception 'SUPPLIER_SOURCE_INVALID' using errcode='P1703';
  end if;
  perform 1 from public.estimates estimate where estimate.id=tce.quote_id
    and estimate.organization_id=organization and estimate.project_id=p_project_id
    and estimate.estimate_kind='quote' and estimate.quote_status='accepted' for share;
  if not found then raise exception 'SUPPLIER_SOURCE_INVALID' using errcode='P1703'; end if;
  quote:=private.tce_quote_snapshot(tce.quote_id);
  if quote is null or quote->>'number'<>'DEV-TCE-001' or (quote->>'version')::integer<>1
     or quote->>'status'<>'accepted' or (select count(*)<>1 from jsonb_array_elements(quote->'items') item
       where item->>'code'='EL-01' and (item->>'quantity')::numeric=21 and item->>'unit'='u'
         and item->>'id'='16800000-0000-4000-c000-000000000004'
         and coalesce((item->>'option')::boolean,false)=false) then
    raise exception 'SUPPLIER_SOURCE_INVALID' using errcode='P1703';
  end if;

  perform document.id from private.supplier_sources locked
    join public.plan_document_versions version on version.id=locked.document_version_id
    join public.plan_documents document on document.id=version.document_id
    where locked.workspace_id=workspace.id order by document.id for share of document;
  perform version.id from private.supplier_sources locked
    join public.plan_document_versions version on version.id=locked.document_version_id
    where locked.workspace_id=workspace.id order by version.id for share of version;
  perform scan.id from private.supplier_sources locked
    join private.plan_scan_jobs scan on scan.version_id=locked.document_version_id
    where locked.workspace_id=workspace.id order by scan.id for share of scan;
  perform locked.code from private.supplier_sources locked where locked.workspace_id=workspace.id
    order by locked.source_order for share of locked;

  if not settings.read_enabled or not settings.write_enabled
     or private.supplier_access_enabled(organization) is not true then
    raise exception 'SUPPLIER_ACCESS_CLOSED' using errcode='42501';
  end if;
  if private.supplier_sources_valid(workspace.id) is not true
     or private.supplier_tce_need_valid(workspace.id) is not true then
    raise exception 'SUPPLIER_SOURCE_INVALID' using errcode='P1703';
  end if;
  select * into existing from private.supplier_approvals approval
    where approval.workspace_id=workspace.id and approval.request_id=p_request_id;
  if existing.id is not null then
    if existing.actor_user_id<>actor or existing.request_hash<>request_hash then
      raise exception 'SUPPLIER_IDEMPOTENCY_CONFLICT' using errcode='P1707';
    end if;
    return jsonb_build_object('code',existing.code,'revision',existing.revision,
      'requestId',existing.request_id);
  end if;
  if workspace.current_revision<>p_expected_revision then
    raise exception 'SUPPLIER_STALE' using errcode='P1701';
  end if;
  fingerprint:=private.supplier_source_fingerprint(workspace.id);
  if fingerprint is distinct from p_fingerprint then
    raise exception 'SUPPLIER_SOURCE_STALE' using errcode='P1704';
  end if;
  select * into source from private.supplier_sources candidate
    where candidate.workspace_id=workspace.id and candidate.document_version_id=p_document_version_id;
  if source.code is null or source.sha256_hex<>p_sha256
     or source.unit_cents<>p_unit_cents or source.expected_received<>p_received then
    raise exception 'SUPPLIER_DOCUMENT_STALE' using errcode='P1705';
  end if;
  if source.code='C' then
    select * into invoice from private.supplier_approvals approval
      where approval.workspace_id=workspace.id and approval.code='F' for share;
    if invoice.id is null or invoice.document_number<>source.related_number then
      raise exception 'SUPPLIER_DOCUMENT_ORDER_INVALID' using errcode='P1706';
    end if;
  end if;
  next_revision:=workspace.current_revision+1;
  insert into private.supplier_approvals(
    workspace_id,organization_id,project_id,code,revision,request_id,request_hash,
    actor_user_id,received,unit_cents,document_version_id,sha256_hex,supplier,
    document_number,document_date,kind,payment_status,related_approval_id
  ) values (
    workspace.id,organization,p_project_id,source.code,next_revision,p_request_id,request_hash,
    actor,p_received,p_unit_cents,source.document_version_id,source.sha256_hex,source.supplier,
    source.document_number,source.document_date,source.kind,'none',invoice.id
  );
  update private.supplier_workspaces set current_revision=next_revision,updated_at=clock_timestamp()
    where id=workspace.id;
  return jsonb_build_object('code',source.code,'revision',next_revision,'requestId',p_request_id);
end;
$$;

revoke all on function private.supplier_reject_mutation(),
  private.supplier_access_enabled(uuid),private.supplier_source_fingerprint(uuid),
  private.supplier_sources_valid(uuid),private.supplier_tce_need_valid(uuid),
  public.get_supplier_workspace(uuid),
  public.approve_supplier_document(uuid,integer,text,uuid,text,integer,integer,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.get_supplier_workspace(uuid),
  public.approve_supplier_document(uuid,integer,text,uuid,text,integer,integer,uuid)
  to authenticated;
