/*
  BIM V1.5 synthetic reconstruction workspace.

  Installation is fail-closed. It adds one commercial permission, keeps BIM
  import closed, creates no export capability, and exposes no insert/import RPC.
  Only disposable local fixtures may populate the private allowlist/workspace.
*/

insert into private.beta_features(
  feature_key, name, description, category, mode, available, editable,
  base_access, parent_feature_key, secondary_parent_feature_key,
  requires_plans_switch, terms
) values (
  'plan_bim_reconstruction', 'Reconstruction BIM vérifiable',
  'Inspecter une reconstruction géométrique synthétique reliée aux sources validées.',
  'Visualisation 3D', 'closed', true, true, false,
  'plans_metres', 'plans_3d', true,
  'Plans & Métrés et Visualisation 3D restent obligatoires. Import et export BIM sont exclus.'
);

do $$
begin
  if not exists(
    select from private.beta_features
    where feature_key = 'plan_bim_import' and mode = 'closed'
      and not available and not editable
  ) or exists(
    select from private.beta_features where feature_key = 'plan_bim_export'
  ) then
    raise exception 'BIM import/export gates are not fail-closed' using errcode = '55000';
  end if;
end;
$$;

create table private.bim_settings (
  id boolean primary key default true check (id),
  reconstruction_enabled boolean not null default false,
  confirmation_enabled boolean not null default false,
  import_enabled boolean not null default false check (not import_enabled),
  export_enabled boolean not null default false check (not export_enabled),
  max_confirmation_history integer not null default 32
    check (max_confirmation_history between 1 and 100),
  updated_at timestamptz not null default now()
);
insert into private.bim_settings(id) values (true);

-- Empty outside disposable fixtures. There is deliberately no write RPC and
-- no grant, including for service_role.
create table private.bim_synthetic_source_allowlist (
  source_id uuid primary key,
  document_version_id uuid not null,
  document_id uuid not null,
  document_name text not null check (char_length(btrim(document_name)) between 1 and 180),
  document_version integer not null check (document_version > 0),
  page_number integer not null check (page_number > 0),
  sha256_hex text not null check (sha256_hex ~ '^[0-9a-f]{64}$'),
  unique(document_version_id, page_number),
  unique(document_id, document_version, page_number)
);

create table private.bim_workspaces (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  fixture_key text not null check (fixture_key = 'maison_des_pins_v1'),
  authorized_revision integer not null default 1 check (authorized_revision > 0),
  lock_version bigint not null default 1 check (lock_version > 0),
  scale_source_id uuid not null,
  control_source_id uuid not null,
  scale_reference_points integer check (scale_reference_points > 0),
  scale_reference_mm integer check (scale_reference_mm > 0),
  control_reference_points integer check (control_reference_points > 0),
  control_expected_mm integer check (control_expected_mm > 0),
  control_tolerance_mm integer not null default 10 check (control_tolerance_mm between 0 and 100),
  last_confirmation_id uuid,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(project_id),
  unique(id, organization_id, project_id),
  constraint bim_workspaces_project_organization_fk
    foreign key (project_id, organization_id)
    references public.projects(id, organization_id) on delete cascade
);

create table private.bim_workspace_sources (
  id uuid not null unique,
  workspace_id uuid not null,
  organization_id uuid not null,
  project_id uuid not null,
  source_order smallint not null check (source_order between 1 and 16),
  source_role text not null check (source_role in ('plan', 'facade')),
  document_version_id uuid not null references public.plan_document_versions(id) on delete restrict,
  document_id uuid not null references public.plan_documents(id) on delete restrict,
  document_name text not null check (char_length(btrim(document_name)) between 1 and 180),
  document_version integer not null check (document_version > 0),
  page_number integer not null check (page_number > 0),
  sha256_hex text not null check (sha256_hex ~ '^[0-9a-f]{64}$'),
  primary key (workspace_id, id),
  unique(workspace_id, source_order),
  unique(workspace_id, document_version_id, page_number),
  constraint bim_workspace_sources_workspace_tenant_fk
    foreign key (workspace_id, organization_id, project_id)
    references private.bim_workspaces(id, organization_id, project_id) on delete cascade,
  constraint bim_workspace_sources_project_organization_fk
    foreign key (project_id, organization_id)
    references public.projects(id, organization_id) on delete cascade
);

alter table private.bim_workspaces
  add constraint bim_workspaces_scale_source_fk
    foreign key (id, scale_source_id)
    references private.bim_workspace_sources(workspace_id, id)
    deferrable initially deferred,
  add constraint bim_workspaces_control_source_fk
    foreign key (id, control_source_id)
    references private.bim_workspace_sources(workspace_id, id)
    deferrable initially deferred;

create table private.bim_workspace_revisions (
  workspace_id uuid not null references private.bim_workspaces(id) on delete cascade,
  revision integer not null check (revision > 0),
  source_fingerprint text not null check (source_fingerprint ~ '^[0-9a-f]{64}$'),
  geometry jsonb not null check (
    jsonb_typeof(geometry) = 'object'
    and octet_length(geometry::text) between 2 and 65536
  ),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key(workspace_id, revision)
);

alter table private.bim_workspaces
  add constraint bim_workspaces_authorized_revision_fk
    foreign key (id, authorized_revision)
    references private.bim_workspace_revisions(workspace_id, revision)
    deferrable initially deferred;

create table private.bim_control_confirmations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  organization_id uuid not null,
  project_id uuid not null,
  revision integer not null,
  requested_lock_version bigint not null check (requested_lock_version > 0),
  result_lock_version bigint not null check (result_lock_version = requested_lock_version + 1),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  idempotency_key uuid not null,
  source_ids uuid[] not null check (
    array_ndims(source_ids) = 1 and cardinality(source_ids) between 2 and 16
  ),
  previous_measurement_mm integer check (previous_measurement_mm > 0),
  measurement_mm integer not null check (measurement_mm > 0),
  expected_mm integer not null check (expected_mm > 0),
  tolerance_mm integer not null check (tolerance_mm between 0 and 100),
  created_at timestamptz not null default clock_timestamp(),
  unique(workspace_id, actor_user_id, idempotency_key),
  unique(workspace_id, result_lock_version),
  constraint bim_control_confirmations_workspace_tenant_fk
    foreign key (workspace_id, organization_id, project_id)
    references private.bim_workspaces(id, organization_id, project_id) on delete cascade,
  constraint bim_control_confirmations_revision_fk
    foreign key (workspace_id, revision)
    references private.bim_workspace_revisions(workspace_id, revision) on delete restrict,
  constraint bim_control_confirmations_within_tolerance check (
    measurement_mm between expected_mm - tolerance_mm and expected_mm + tolerance_mm
  )
);

alter table private.bim_workspaces
  add constraint bim_workspaces_last_confirmation_fk
    foreign key (last_confirmation_id)
    references private.bim_control_confirmations(id) on delete restrict
    deferrable initially deferred;

create index bim_workspace_sources_project_idx
  on private.bim_workspace_sources(project_id, workspace_id, source_order);
create index bim_control_confirmations_history_idx
  on private.bim_control_confirmations(workspace_id, created_at, id);

alter table private.bim_settings enable row level security;
alter table private.bim_synthetic_source_allowlist enable row level security;
alter table private.bim_workspaces enable row level security;
alter table private.bim_workspace_sources enable row level security;
alter table private.bim_workspace_revisions enable row level security;
alter table private.bim_control_confirmations enable row level security;
revoke all on private.bim_settings, private.bim_synthetic_source_allowlist,
  private.bim_workspaces, private.bim_workspace_sources,
  private.bim_workspace_revisions, private.bim_control_confirmations
  from public, anon, authenticated, service_role;

create function private.bim_sources_valid(p_workspace_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select count(*) >= 2 and bool_and(
    allowed.source_id is not null
    and live.id is not null
    and document.id is not null
  )
  from private.bim_workspace_sources source
  left join private.bim_synthetic_source_allowlist allowed
    on row(allowed.source_id, allowed.document_version_id, allowed.document_id,
           allowed.document_name, allowed.document_version, allowed.page_number, allowed.sha256_hex)
       = row(source.id, source.document_version_id, source.document_id,
           source.document_name, source.document_version, source.page_number, source.sha256_hex)
  left join public.plan_document_versions live
    on live.id = source.document_version_id
    and live.document_id = source.document_id
    and live.organization_id = source.organization_id
    and live.project_id = source.project_id
    and live.version_number = source.document_version
    and live.sha256_hex = source.sha256_hex
    and live.page_count >= source.page_number
    and live.validation_status = 'validated'
    and live.validated_at is not null
    and live.deleted_at is null
  left join public.plan_documents document
    on document.id = source.document_id
    and document.organization_id = source.organization_id
    and document.project_id = source.project_id
    and document.original_file_name = source.document_name
    and document.deleted_at is null
  where source.workspace_id = p_workspace_id
$$;

-- Lock in the same document -> version order as delete_plan_document(). The
-- source snapshots and allowlist are private, but locking them too makes the
-- final validity reread complete even against a privileged local fixture edit.
create function private.bim_lock_sources_for_confirmation(p_workspace_id uuid)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
begin
  perform source.id
  from private.bim_workspace_sources source
  where source.workspace_id = p_workspace_id
  order by source.source_order, source.id
  for share of source;

  perform document.id
  from private.bim_workspace_sources source
  join public.plan_documents document on document.id = source.document_id
  where source.workspace_id = p_workspace_id
  order by document.id, source.source_order
  for share of document;

  perform version.id
  from private.bim_workspace_sources source
  join public.plan_document_versions version on version.id = source.document_version_id
  where source.workspace_id = p_workspace_id
  order by version.id, source.source_order
  for share of version;

  perform allowed.source_id
  from private.bim_workspace_sources source
  join private.bim_synthetic_source_allowlist allowed on allowed.source_id = source.id
  where source.workspace_id = p_workspace_id
  order by allowed.source_id
  for share of allowed;

  return private.bim_sources_valid(p_workspace_id);
end;
$$;

create function private.bim_access_enabled(p_organization_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_org_member(p_organization_id)
    and private.plan_measurement_enabled()
    and private.has_entitlement(p_organization_id, 'plans_metres')
    and private.has_entitlement(p_organization_id, 'plans_3d')
    and private.has_entitlement(p_organization_id, 'plan_bim_reconstruction')
    and exists(
      select from private.bim_settings settings
      where settings.id and settings.reconstruction_enabled
        and not settings.import_enabled and not settings.export_enabled
    )
$$;

create function private.bim_scale_status(p_workspace private.bim_workspaces)
returns text language sql immutable strict parallel safe set search_path = '' as $$
  select case
    when p_workspace.scale_reference_points is null
      or p_workspace.scale_reference_mm is null
      or p_workspace.control_reference_points is null
      or p_workspace.control_expected_mm is null then 'missing'
    when p_workspace.scale_reference_mm::bigint * p_workspace.control_reference_points::bigint
      <> p_workspace.control_expected_mm::bigint * p_workspace.scale_reference_points::bigint
      then 'contradictory'
    else 'verified'
  end
$$;

create function private.bim_confirmation_json(p_confirmation_id uuid, p_replay boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'status', 'confirmed',
    'projectId', confirmation.project_id,
    'workspaceRevision', confirmation.result_lock_version,
    'confirmationId', confirmation.id,
    'measurementMm', confirmation.measurement_mm,
    'expectedMm', confirmation.expected_mm,
    'toleranceMm', confirmation.tolerance_mm,
    'idempotentReplay', p_replay
  )
  from private.bim_control_confirmations confirmation
  where confirmation.id = p_confirmation_id
$$;

create function public.get_bim_workspace(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' set timezone = 'UTC' as $$
declare
  actor uuid := auth.uid();
  organization uuid;
  settings private.bim_settings%rowtype;
  workspace private.bim_workspaces%rowtype;
  access_enabled boolean := false;
  sources_valid boolean := false;
  scale_status text := 'missing';
  source_rows jsonb := '[]'::jsonb;
  revision_row jsonb;
  history_rows jsonb := '[]'::jsonb;
  latest_measurement integer;
begin
  if actor is null or p_project_id is null then raise insufficient_privilege; end if;
  select project.organization_id into organization
  from public.projects project
  where project.id = p_project_id and private.is_org_member(project.organization_id);
  if organization is null then raise insufficient_privilege; end if;

  select * into strict settings from private.bim_settings where id;
  access_enabled := private.bim_access_enabled(organization);
  select * into workspace from private.bim_workspaces candidate
    where candidate.project_id = p_project_id and candidate.organization_id = organization;

  if workspace.id is not null and access_enabled then
    sources_valid := private.bim_sources_valid(workspace.id);
    scale_status := private.bim_scale_status(workspace);
  end if;

  if workspace.id is not null and access_enabled and sources_valid then
    select coalesce(jsonb_agg(jsonb_build_object(
      'sourceId', source.id,
      'role', source.source_role,
      'name', source.document_name,
      'versionId', source.document_version_id,
      'documentId', source.document_id,
      'version', source.document_version,
      'page', source.page_number,
      'sha256Hex', source.sha256_hex,
      'status', 'validated'
    ) order by source.source_order), '[]'::jsonb)
    into source_rows from private.bim_workspace_sources source
    where source.workspace_id = workspace.id;

    if scale_status = 'verified' then
      select jsonb_build_object(
        'revision', revision.revision,
        'sourceFingerprint', revision.source_fingerprint,
        'geometry', revision.geometry,
        'createdAt', revision.created_at
      ) into revision_row
      from private.bim_workspace_revisions revision
      where revision.workspace_id = workspace.id
        and revision.revision = workspace.authorized_revision;
    end if;

    select coalesce(jsonb_agg(jsonb_build_object(
      'confirmationId', confirmation.id,
      'revision', confirmation.revision,
      'workspaceRevision', confirmation.result_lock_version,
      'previousMeasurementMm', confirmation.previous_measurement_mm,
      'measurementMm', confirmation.measurement_mm,
      'expectedMm', confirmation.expected_mm,
      'toleranceMm', confirmation.tolerance_mm,
      'createdAt', confirmation.created_at
    ) order by confirmation.created_at, confirmation.id), '[]'::jsonb),
      (array_agg(confirmation.measurement_mm order by confirmation.created_at desc, confirmation.id desc))[1]
    into history_rows, latest_measurement
    from private.bim_control_confirmations confirmation
    where confirmation.workspace_id = workspace.id;
  end if;

  return jsonb_build_object(
    'projectId', p_project_id,
    'organizationId', organization,
    'accessEnabled', access_enabled and workspace.id is not null and sources_valid,
    'blockedReason', case
      when not access_enabled then 'access_closed'
      when workspace.id is null then 'workspace_missing'
      when not sources_valid then 'source_invalid'
      when scale_status = 'missing' then 'scale_missing'
      when scale_status = 'contradictory' then 'scale_contradictory'
      else null end,
    'permission', 'plan_bim_reconstruction',
    'requiredPermissions', jsonb_build_array('plans_metres', 'plans_3d'),
    'switches', jsonb_build_object(
      'reconstructionEnabled', settings.reconstruction_enabled,
      'confirmationEnabled', settings.confirmation_enabled
    ),
    'importEnabled', false,
    'exportEnabled', false,
    'workspaceRevision', case when access_enabled and sources_valid then workspace.lock_version else null end,
    'sources', case when access_enabled and sources_valid then source_rows else '[]'::jsonb end,
    'authorizedRevision', case when access_enabled and sources_valid and scale_status = 'verified'
      then revision_row else null end,
    'controlMeasurement', case when access_enabled and sources_valid then jsonb_build_object(
      'status', scale_status,
      'scaleReferencePoints', workspace.scale_reference_points,
      'scaleReferenceMm', workspace.scale_reference_mm,
      'controlReferencePoints', workspace.control_reference_points,
      'expectedMm', workspace.control_expected_mm,
      'toleranceMm', workspace.control_tolerance_mm,
      'latestMeasurementMm', latest_measurement,
      'confirmed', latest_measurement is not null
    ) else null end,
    'corrections', case when access_enabled and sources_valid then history_rows else '[]'::jsonb end
  );
end;
$$;

create function public.confirm_bim_control_measurement(
  p_project_id uuid,
  p_expected_revision bigint,
  p_source_ids uuid[],
  p_measurement_mm integer,
  p_idempotency_key uuid
)
returns jsonb language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  actor uuid := auth.uid();
  organization uuid;
  settings private.bim_settings%rowtype;
  workspace private.bim_workspaces%rowtype;
  existing private.bim_control_confirmations%rowtype;
  confirmation_id uuid;
  prior_measurement integer;
  canonical_source_ids uuid[];
begin
  if actor is null or p_project_id is null or p_expected_revision is null
     or p_source_ids is null or p_measurement_mm is null or p_idempotency_key is null
     or p_measurement_mm not between 1 and 1000000
     or array_ndims(p_source_ids) <> 1
     or cardinality(p_source_ids) not between 2 and 16
     or exists(select from unnest(p_source_ids) source_id where source_id is null)
     or (select count(distinct source_id) from unnest(p_source_ids) source_id)
        <> cardinality(p_source_ids) then
    raise exception 'BIM_INPUT_INVALID' using errcode = '22023';
  end if;

  -- Global commercial inputs come first, followed by local settings, tenant
  -- identity, workspace, source documents and versions. Every later decision
  -- is reread after its possible wait.
  perform 1 from private.commercial_access_revision where id for share;
  select * into strict settings from private.bim_settings where id for share;
  select project.organization_id into organization
  from public.projects project
  join public.organization_members membership
    on membership.organization_id = project.organization_id
    and membership.user_id = actor
  where project.id = p_project_id
  for share of project, membership;
  if organization is null then raise insufficient_privilege; end if;

  select * into workspace from private.bim_workspaces candidate
  where candidate.project_id = p_project_id and candidate.organization_id = organization
  for update;
  if workspace.id is null then
    raise exception 'BIM_WORKSPACE_MISSING' using errcode = 'P1502';
  end if;
  if not settings.reconstruction_enabled or not settings.confirmation_enabled
     or not private.bim_access_enabled(organization) then
    raise exception 'BIM_WORKSPACE_CLOSED' using errcode = '42501';
  end if;
  if not private.bim_lock_sources_for_confirmation(workspace.id) then
    raise exception 'BIM_SOURCE_INVALID' using errcode = 'P1502';
  end if;
  -- A bounded commercial grant may expire while a source invalidation owns a
  -- lock. Re-evaluate the complete access decision after that wait.
  if not settings.reconstruction_enabled or not settings.confirmation_enabled
     or not private.bim_access_enabled(organization) then
    raise exception 'BIM_WORKSPACE_CLOSED' using errcode = '42501';
  end if;

  select * into existing from private.bim_control_confirmations confirmation
  where confirmation.workspace_id = workspace.id
    and confirmation.actor_user_id = actor
    and confirmation.idempotency_key = p_idempotency_key;
  if existing.id is not null then
    if existing.measurement_mm <> p_measurement_mm
       or existing.source_ids <> p_source_ids then
      raise exception 'BIM_IDEMPOTENCY_CONFLICT' using errcode = 'P1506';
    end if;
    return private.bim_confirmation_json(existing.id, true);
  end if;

  if workspace.lock_version <> p_expected_revision then
    raise exception 'BIM_WORKSPACE_STALE' using errcode = 'P1501';
  end if;
  if private.bim_scale_status(workspace) = 'missing' then
    raise exception 'BIM_SCALE_MISSING' using errcode = 'P1503';
  elsif private.bim_scale_status(workspace) = 'contradictory' then
    raise exception 'BIM_SCALE_CONTRADICTORY' using errcode = 'P1504';
  end if;

  select array_agg(source.id order by source.source_order)
    into canonical_source_ids
  from private.bim_workspace_sources source
  where source.workspace_id = workspace.id;
  if p_source_ids is distinct from canonical_source_ids then
    raise exception 'BIM_SOURCE_INVALID' using errcode = 'P1502';
  end if;
  if p_measurement_mm not between
      workspace.control_expected_mm - workspace.control_tolerance_mm
      and workspace.control_expected_mm + workspace.control_tolerance_mm then
    raise exception 'BIM_SCALE_CONTRADICTORY' using errcode = 'P1504';
  end if;
  if (select count(*) from private.bim_control_confirmations confirmation
      where confirmation.workspace_id = workspace.id) >= settings.max_confirmation_history then
    raise exception 'BIM_HISTORY_LIMIT' using errcode = 'P1505';
  end if;

  select confirmation.measurement_mm into prior_measurement
  from private.bim_control_confirmations confirmation
  where confirmation.workspace_id = workspace.id
  order by confirmation.created_at desc, confirmation.id desc limit 1;

  insert into private.bim_control_confirmations(
    workspace_id, organization_id, project_id, revision,
    requested_lock_version, result_lock_version, actor_user_id,
    idempotency_key, source_ids, previous_measurement_mm,
    measurement_mm, expected_mm, tolerance_mm
  ) values (
    workspace.id, organization, p_project_id, workspace.authorized_revision,
    workspace.lock_version, workspace.lock_version + 1, actor,
    p_idempotency_key, p_source_ids, prior_measurement,
    p_measurement_mm, workspace.control_expected_mm, workspace.control_tolerance_mm
  ) returning id into confirmation_id;

  update private.bim_workspaces set
    lock_version = lock_version + 1,
    last_confirmation_id = confirmation_id,
    updated_at = clock_timestamp()
  where id = workspace.id;

  return private.bim_confirmation_json(confirmation_id, false);
end;
$$;

revoke all on function private.bim_sources_valid(uuid),
  private.bim_lock_sources_for_confirmation(uuid),
  private.bim_access_enabled(uuid), private.bim_scale_status(private.bim_workspaces),
  private.bim_confirmation_json(uuid, boolean),
  public.get_bim_workspace(uuid),
  public.confirm_bim_control_measurement(uuid, bigint, uuid[], integer, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.get_bim_workspace(uuid),
  public.confirm_bim_control_measurement(uuid, bigint, uuid[], integer, uuid)
  to authenticated;
