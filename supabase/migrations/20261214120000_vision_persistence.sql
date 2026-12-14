/*
  Vision V1.4 persistent simulation history.

  This migration does not enable plan_vision or architectural_render, does not
  create a provider route, and never writes to the real AI budget or usage
  tables. It persists only synthetic, server-priced projections whose sources
  are validated plan document versions from the same project and organization.
*/

create table private.vision_settings (
  id boolean primary key default true check (id),
  simulation_enabled boolean not null default true,
  ai_stopped boolean not null default true check (ai_stopped),
  provider_calls_allowed boolean not null default false check (not provider_calls_allowed),
  monthly_variant_limit integer not null default 12 check (monthly_variant_limit between 1 and 100),
  monthly_simulated_budget_micros bigint not null default 400000
    check (monthly_simulated_budget_micros between 1 and 100000000),
  max_sources integer not null default 16 check (max_sources between 2 and 32),
  updated_at timestamptz not null default now()
);

insert into private.vision_settings(id) values (true);
alter table private.vision_settings enable row level security;
revoke all on private.vision_settings from public, anon, authenticated, service_role;

-- Empty in every real environment. Disposable fixtures may insert only the
-- hashes of deterministic synthetic sheets. No RPC or service grant adds one.
create table private.vision_synthetic_source_allowlist (
  sha256_hex text primary key check (sha256_hex ~ '^[0-9a-f]{64}$'),
  label text not null check (char_length(btrim(label)) between 1 and 180),
  created_at timestamptz not null default now()
);
alter table private.vision_synthetic_source_allowlist enable row level security;
revoke all on private.vision_synthetic_source_allowlist
  from public, anon, authenticated, service_role;

create table public.vision_variants (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  operation_key uuid not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  label text not null check (char_length(btrim(label)) between 1 and 120),
  view_kind text not null check (view_kind in ('exterior', 'interior')),
  mode text not null default 'simulation' check (mode = 'simulation'),
  parameters jsonb not null check (
    jsonb_typeof(parameters) = 'object' and octet_length(parameters::text) <= 8192
  ),
  request_fingerprint text not null check (request_fingerprint ~ '^[0-9a-f]{64}$'),
  simulated_cost_micros bigint not null check (simulated_cost_micros > 0),
  actual_cost_micros bigint check (actual_cost_micros is null),
  created_at timestamptz not null default now(),
  unique (organization_id, created_by, operation_key),
  unique (id, organization_id, project_id),
  constraint vision_variants_project_organization_fk
    foreign key (project_id, organization_id)
    references public.projects(id, organization_id) on delete cascade
);

create table public.vision_variant_sources (
  variant_id uuid not null,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  source_order smallint not null check (source_order between 1 and 32),
  document_version_id uuid not null references public.plan_document_versions(id) on delete restrict,
  document_id uuid not null references public.plan_documents(id) on delete restrict,
  document_name text not null check (char_length(btrim(document_name)) between 1 and 180),
  document_version integer not null check (document_version > 0),
  page_number integer not null check (page_number > 0),
  page_count integer not null check (page_count > 0),
  classification text not null,
  source_role text not null check (source_role in ('plan', 'facade', 'section', 'reference')),
  sha256_hex text not null check (sha256_hex ~ '^[0-9a-f]{64}$'),
  validated_at timestamptz not null,
  primary key (variant_id, source_order),
  unique (variant_id, document_version_id, page_number, source_role),
  constraint vision_variant_sources_variant_tenant_fk
    foreign key (variant_id, organization_id, project_id)
    references public.vision_variants(id, organization_id, project_id) on delete cascade,
  constraint vision_variant_sources_project_organization_fk
    foreign key (project_id, organization_id)
    references public.projects(id, organization_id) on delete cascade,
  constraint vision_variant_sources_role_classification check (
    (source_role = 'plan' and classification in ('architectural_plan', 'site_plan', 'floor_plan', 'foundation'))
    or (source_role = 'facade' and classification = 'facade')
    or (source_role = 'section' and classification = 'section')
    or (source_role = 'reference' and classification in ('photo', 'other'))
  )
);

create index vision_variants_project_history_idx
  on public.vision_variants(project_id, created_at desc, id desc);
create index vision_variants_project_period_idx
  on public.vision_variants(project_id, created_at);
create index vision_variants_month_idx on public.vision_variants(created_at);
create index vision_variant_sources_project_idx
  on public.vision_variant_sources(project_id, variant_id, source_order);

alter table public.vision_variants enable row level security;
alter table public.vision_variant_sources enable row level security;

create function private.vision_variant_is_synthetic(
  p_variant_id uuid, p_organization_id uuid, p_project_id uuid
)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_org_member(p_organization_id)
  and private.plan_measurement_enabled()
  and private.has_entitlement(p_organization_id, 'plans_metres')
  and private.has_entitlement(p_organization_id, 'plan_vision')
  and exists(select from private.vision_settings settings
    where settings.id and settings.simulation_enabled and settings.ai_stopped
      and not settings.provider_calls_allowed)
  and exists(
    select from public.vision_variant_sources source
    where source.variant_id = p_variant_id
      and source.organization_id = p_organization_id
      and source.project_id = p_project_id
  ) and not exists(
    select from public.vision_variant_sources source
    left join private.vision_synthetic_source_allowlist allowed
      on allowed.sha256_hex = source.sha256_hex
    left join public.plan_document_versions live
      on live.id = source.document_version_id and live.document_id = source.document_id
      and live.organization_id = source.organization_id and live.project_id = source.project_id
      and live.deleted_at is null and live.validation_status = 'validated'
      and live.sha256_hex = source.sha256_hex and live.page_count = source.page_count
      and live.version_number = source.document_version and live.validated_at = source.validated_at
    left join public.plan_documents document
      on document.id = source.document_id and document.project_id = source.project_id
      and document.organization_id = source.organization_id and document.deleted_at is null
      and document.classification = source.classification
    where source.variant_id = p_variant_id
      and source.organization_id = p_organization_id
      and source.project_id = p_project_id
      and (allowed.sha256_hex is null or live.id is null or document.id is null)
  )
$$;

create policy "Members read authorized Vision variants" on public.vision_variants
for select to authenticated using (
  private.vision_variant_is_synthetic(id, organization_id, project_id)
);
create policy "Members read authorized Vision sources" on public.vision_variant_sources
for select to authenticated using (
  private.vision_variant_is_synthetic(variant_id, organization_id, project_id)
);

revoke all on public.vision_variants, public.vision_variant_sources
  from public, anon, authenticated, service_role;
grant select on public.vision_variants, public.vision_variant_sources to authenticated;
grant execute on function private.vision_variant_is_synthetic(uuid, uuid, uuid) to authenticated;

-- A single read-only view for both control centers. Return no document,
-- organization, actor, route, key, full model configuration or prompt.
create function public.get_vision_simulation_admin()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  period timestamptz := private.vision_period_start(statement_timestamp());
  result jsonb;
begin
  if auth.uid() is null or public.is_super_admin() is not true then
    raise insufficient_privilege;
  end if;
  select jsonb_build_object(
    'periodStart', period,
    'simulationEnabled', s.simulation_enabled,
    'aiStopped', s.ai_stopped,
    'providerCallsAllowed', s.provider_calls_allowed,
    'remoteRenderClosed', render.mode = 'closed' and not render.available and not render.editable,
    'visionAvailable', vision.available,
    'visionMode', vision.mode,
    'limitPerProject', s.monthly_variant_limit,
    'budgetPerProjectMicros', s.monthly_simulated_budget_micros,
    'totalVariants', usage.total,
    'totalSimulatedMicros', usage.cost
  ) into strict result
  from private.vision_settings s
  join private.beta_features vision on vision.feature_key = 'plan_vision'
  join private.beta_features render on render.feature_key = 'architectural_render'
  cross join (
    select count(*) as total, coalesce(sum(simulated_cost_micros), 0) as cost
    from public.vision_variants
    where created_at >= period and created_at < period + interval '1 month'
  ) usage
  where s.id;
  return result;
end $$;
revoke all on function public.get_vision_simulation_admin() from public, anon, authenticated, service_role;
grant execute on function public.get_vision_simulation_admin() to authenticated;

create function private.vision_period_start(p_at timestamptz)
returns timestamptz language sql immutable strict parallel safe set search_path = '' as $$
  select date_trunc('month', p_at at time zone 'UTC') at time zone 'UTC'
$$;

-- Keep the database calculation byte-for-byte aligned with lib/vision/rules.ts.
-- These are public documented reference costs, never a provider authorization.
create function private.vision_reference_cost(p_parameters jsonb)
returns bigint language plpgsql immutable strict parallel safe set search_path = '' as $$
declare
  finish jsonb := p_parameters -> 'finish';
  model text := p_parameters ->> 'model';
  image_count integer;
  unit_cost bigint;
begin
  if jsonb_typeof(p_parameters) <> 'object'
     or not (p_parameters ?& array['schemaVersion', 'model', 'imageCount', 'finish'])
     or exists(
       select from jsonb_object_keys(p_parameters) key
       where key <> all(array['schemaVersion', 'model', 'imageCount', 'finish'])
     )
     or jsonb_typeof(p_parameters -> 'schemaVersion') <> 'number'
     or p_parameters ->> 'schemaVersion' <> '1'
     or jsonb_typeof(p_parameters -> 'model') <> 'string'
     or jsonb_typeof(p_parameters -> 'imageCount') <> 'number'
     or coalesce(p_parameters ->> 'imageCount', '') !~ '^[1-4]$'
     or jsonb_typeof(finish) <> 'object'
     or not (finish ?& array['facade', 'tone', 'frame', 'decor'])
     or exists(
       select from jsonb_object_keys(finish) key
       where key <> all(array['facade', 'tone', 'frame', 'decor'])
     )
     or jsonb_typeof(finish -> 'facade') <> 'string'
     or jsonb_typeof(finish -> 'tone') <> 'string'
     or jsonb_typeof(finish -> 'frame') <> 'string'
     or jsonb_typeof(finish -> 'decor') <> 'string'
     or finish ->> 'facade' not in ('mineral', 'wood', 'stone')
     or finish ->> 'tone' not in ('sand', 'chalk', 'clay', 'sage', 'basalt')
     or finish ->> 'frame' not in ('black', 'oak', 'white')
     or finish ->> 'decor' not in ('linen', 'velvet', 'amber') then
    raise exception 'Invalid Vision simulation parameters' using errcode = '22023';
  end if;

  image_count := (p_parameters ->> 'imageCount')::integer;
  unit_cost := case model
    when 'sunburst' then 39508
    when 'flare' then 39508
    when 'gemini' then 36654
    else null
  end;
  if unit_cost is null then
    raise exception 'Unknown Vision reference model' using errcode = '22023';
  end if;
  return unit_cost * image_count;
end;
$$;

create function private.vision_variant_json(p_variant_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', variant.id,
    'operationKey', variant.operation_key,
    'label', variant.label,
    'viewKind', variant.view_kind,
    'mode', variant.mode,
    'parameters', variant.parameters,
    'cost', jsonb_build_object(
      'kind', 'simulated',
      'estimatedMicros', variant.simulated_cost_micros,
      'actualMicros', variant.actual_cost_micros
    ),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object(
        'documentVersionId', source.document_version_id,
        'documentId', source.document_id,
        'name', source.document_name,
        'version', source.document_version,
        'page', source.page_number,
        'pageCount', source.page_count,
        'classification', source.classification,
        'sha256Hex', source.sha256_hex,
        'role', source.source_role,
        'validatedAt', source.validated_at
      ) order by source.source_order)
      from public.vision_variant_sources source
      where source.variant_id = variant.id
        and source.organization_id = variant.organization_id
        and source.project_id = variant.project_id
    ), '[]'::jsonb),
    'createdAt', variant.created_at
  )
  from public.vision_variants variant
  where variant.id = p_variant_id
$$;

create function public.get_vision_workspace(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' set timezone = 'UTC' as $$
declare
  actor uuid := auth.uid();
  organization uuid;
  settings private.vision_settings%rowtype;
  period_start timestamptz := private.vision_period_start(statement_timestamp());
  access_enabled boolean := false;
  used_variants integer := 0;
  used_micros bigint := 0;
  available_sources jsonb := '[]'::jsonb;
  history jsonb := '[]'::jsonb;
begin
  if actor is null then raise insufficient_privilege; end if;
  select project.organization_id into organization
  from public.projects project
  where project.id = p_project_id and private.is_org_member(project.organization_id);
  if organization is null then raise insufficient_privilege; end if;

  select * into settings from private.vision_settings where id;
  if not found then raise exception 'Vision settings missing' using errcode = '55000'; end if;
  -- Local vector studies require both Plans and Vision. The separate
  -- architectural_render entitlement is reserved for remote image rendering.
  access_enabled := coalesce(settings.simulation_enabled
    and settings.ai_stopped
    and not settings.provider_calls_allowed
    and private.plan_measurement_enabled()
    and private.has_entitlement(organization, 'plans_metres')
    and private.has_entitlement(organization, 'plan_vision'), false);

  if access_enabled then
    select count(*)::integer, coalesce(sum(variant.simulated_cost_micros), 0)::bigint
      into used_variants, used_micros
    from public.vision_variants variant
    where variant.organization_id = organization and variant.project_id = p_project_id
      and variant.created_at >= period_start
      and variant.created_at < period_start + interval '1 month';

    select coalesce(jsonb_agg(jsonb_build_object(
      'documentVersionId', source.id,
      'documentId', document.id,
      'name', document.original_file_name,
      'version', source.version_number,
      'pageCount', source.page_count,
      'classification', document.classification,
      'sha256Hex', source.sha256_hex,
      'compatibleRoles', case
        when document.classification in ('architectural_plan', 'site_plan', 'floor_plan', 'foundation') then '["plan"]'::jsonb
        when document.classification = 'facade' then '["facade"]'::jsonb
        when document.classification = 'section' then '["section"]'::jsonb
        else '["reference"]'::jsonb
      end
    ) order by document.original_file_name, source.version_number desc, source.id), '[]'::jsonb)
      into available_sources
    from public.plan_document_versions source
    join public.plan_documents document
      on document.id = source.document_id
      and document.organization_id = source.organization_id
      and document.project_id = source.project_id
    join private.vision_synthetic_source_allowlist allowed
      on allowed.sha256_hex = source.sha256_hex
    where source.organization_id = organization and source.project_id = p_project_id
      and source.validation_status = 'validated' and source.validated_at is not null and source.deleted_at is null
      and document.deleted_at is null and source.sha256_hex is not null
      and source.page_count is not null
      and document.classification in (
        'architectural_plan', 'site_plan', 'floor_plan', 'foundation',
        'facade', 'section', 'photo', 'other'
      );

    select coalesce(jsonb_agg(private.vision_variant_json(variant.id)
      order by variant.created_at desc, variant.id desc), '[]'::jsonb)
      into history
    from public.vision_variants variant
    where variant.organization_id = organization and variant.project_id = p_project_id
      and private.vision_variant_is_synthetic(variant.id, variant.organization_id, variant.project_id);
  end if;

  return jsonb_build_object(
    'projectId', p_project_id,
    'organizationId', organization,
    'accessEnabled', access_enabled,
    'aiStopped', settings.ai_stopped,
    'providerCallsAllowed', settings.provider_calls_allowed,
    'quota', jsonb_build_object(
      'periodStart', period_start,
      'limit', settings.monthly_variant_limit,
      'used', used_variants,
      'remaining', greatest(settings.monthly_variant_limit - used_variants, 0)
    ),
    'simulatedBudget', jsonb_build_object(
      'limitMicros', settings.monthly_simulated_budget_micros,
      'usedMicros', used_micros,
      'remainingMicros', greatest(settings.monthly_simulated_budget_micros - used_micros, 0)
    ),
    'sources', available_sources,
    'variants', history
  );
end;
$$;

create function public.save_vision_variant(
  p_project_id uuid,
  p_operation_key uuid,
  p_label text,
  p_view_kind text,
  p_source_selection jsonb,
  p_parameters jsonb
)
returns jsonb language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  actor uuid := auth.uid();
  organization uuid;
  settings private.vision_settings%rowtype;
  period_start timestamptz := private.vision_period_start(statement_timestamp());
  source_count integer;
  valid_source_count integer;
  distinct_source_count integer;
  plan_count integer;
  facade_count integer;
  used_variants integer;
  used_micros bigint;
  simulated_cost bigint;
  fingerprint text;
  existing public.vision_variants%rowtype;
  saved_id uuid;
begin
  if actor is null or p_project_id is null or p_operation_key is null then raise insufficient_privilege; end if;
  select project.organization_id into organization
  from public.projects project
  where project.id = p_project_id and private.is_org_member(project.organization_id)
  for share;
  if organization is null then raise insufficient_privilege; end if;

  -- The commercial revision lock serializes a closure with admission.
  perform 1 from private.commercial_access_revision where id for share;
  select * into settings from private.vision_settings where id for share;
  if not found
     or not settings.simulation_enabled
     or not settings.ai_stopped
     or settings.provider_calls_allowed
     or private.plan_measurement_enabled() is not true
     or private.has_entitlement(organization, 'plans_metres') is not true
     or private.has_entitlement(organization, 'plan_vision') is not true then
    raise exception 'Vision simulation is closed' using errcode = '42501';
  end if;

  if p_label is null or char_length(btrim(p_label)) not between 1 and 120
     or p_view_kind is null or p_view_kind not in ('exterior', 'interior') then
    raise exception 'Invalid Vision variant identity' using errcode = '22023';
  end if;
  simulated_cost := private.vision_reference_cost(p_parameters);

  if jsonb_typeof(p_source_selection) is distinct from 'array' then
    raise exception 'Vision sources must be an array' using errcode = '22023';
  end if;
  source_count := jsonb_array_length(p_source_selection);
  if source_count not between 2 and settings.max_sources
     or exists(
       select from jsonb_array_elements(p_source_selection) item
       where jsonb_typeof(item) <> 'object'
          or not (item ?& array['documentVersionId', 'page', 'role'])
          or exists(
            select from jsonb_object_keys(item) key
            where key <> all(array['documentVersionId', 'page', 'role'])
          )
          or jsonb_typeof(item -> 'documentVersionId') <> 'string'
          or coalesce(item ->> 'documentVersionId', '') !~
            '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
          or jsonb_typeof(item -> 'page') <> 'number'
          or coalesce(item ->> 'page', '') !~ '^[1-9][0-9]{0,2}$'
          or jsonb_typeof(item -> 'role') <> 'string'
          or item ->> 'role' not in ('plan', 'facade', 'section', 'reference')
     ) then
    raise exception 'Invalid Vision source selection' using errcode = '22023';
  end if;

  fingerprint := encode(sha256(convert_to(jsonb_build_array(
    p_project_id, btrim(p_label), p_view_kind, p_source_selection, p_parameters
  )::text, 'UTF8')), 'hex');

  perform pg_advisory_xact_lock(hashtextextended(organization::text || ':' || p_project_id::text, 0));
  if private.vision_period_start(clock_timestamp()) <> period_start then
    raise exception 'Vision month changed during admission' using errcode = '40001';
  end if;
  select * into existing from public.vision_variants variant
  where variant.organization_id = organization
    and variant.created_by = actor
    and variant.operation_key = p_operation_key;
  if found then
    if existing.request_fingerprint <> fingerprint then
      raise exception 'Vision operation key conflict' using errcode = '23505';
    end if;
    if private.vision_variant_is_synthetic(existing.id, existing.organization_id, existing.project_id) is not true then
      raise exception 'Vision source is no longer authorized' using errcode = '42501';
    end if;
    return private.vision_variant_json(existing.id);
  end if;

  -- Lock every matching source while checking status, tenant, page, and role.
  perform source.id
  from jsonb_array_elements(p_source_selection) item
  join public.plan_document_versions source
    on source.id = (item ->> 'documentVersionId')::uuid
  join public.plan_documents document
    on document.id = source.document_id
    and document.organization_id = source.organization_id
    and document.project_id = source.project_id
  join private.vision_synthetic_source_allowlist allowed
    on allowed.sha256_hex = source.sha256_hex
  where source.organization_id = organization and source.project_id = p_project_id
    and source.validation_status = 'validated' and source.validated_at is not null and source.deleted_at is null
    and document.deleted_at is null and source.sha256_hex is not null
    and source.page_count is not null
  for share of source, document, allowed;

  with selected as (
    select (item ->> 'documentVersionId')::uuid as version_id,
      (item ->> 'page')::integer as page_number,
      item ->> 'role' as source_role
    from jsonb_array_elements(p_source_selection) item
  ), checked as (
    select selected.*, source.id, source.page_count, document.classification
    from selected
    join public.plan_document_versions source on source.id = selected.version_id
    join public.plan_documents document
      on document.id = source.document_id
      and document.organization_id = source.organization_id
      and document.project_id = source.project_id
    join private.vision_synthetic_source_allowlist allowed
      on allowed.sha256_hex = source.sha256_hex
    where source.organization_id = organization and source.project_id = p_project_id
      and source.validation_status = 'validated' and source.validated_at is not null and source.deleted_at is null
      and document.deleted_at is null and source.sha256_hex is not null
      and source.page_count is not null and selected.page_number <= source.page_count
      and (
        (selected.source_role = 'plan' and document.classification in ('architectural_plan', 'site_plan', 'floor_plan', 'foundation'))
        or (selected.source_role = 'facade' and document.classification = 'facade')
        or (selected.source_role = 'section' and document.classification = 'section')
        or (selected.source_role = 'reference' and document.classification in ('photo', 'other'))
      )
  )
  select count(*)::integer,
    count(distinct (id, page_number, source_role))::integer,
    count(*) filter (where source_role = 'plan')::integer,
    count(*) filter (where source_role = 'facade')::integer
  into valid_source_count, distinct_source_count, plan_count, facade_count
  from checked;

  if valid_source_count <> source_count or distinct_source_count <> source_count
     or plan_count < 1 or facade_count < 1 then
    raise exception 'Validated plan and facade sources from this project are required' using errcode = '23514';
  end if;

  select count(*)::integer, coalesce(sum(variant.simulated_cost_micros), 0)::bigint
    into used_variants, used_micros
  from public.vision_variants variant
  where variant.organization_id = organization and variant.project_id = p_project_id
    and variant.created_at >= period_start
    and variant.created_at < period_start + interval '1 month';
  if used_variants >= settings.monthly_variant_limit then
    raise exception 'Vision simulated variant quota reached' using errcode = '23514';
  end if;
  if used_micros + simulated_cost > settings.monthly_simulated_budget_micros then
    raise exception 'Vision simulated budget exceeded' using errcode = '23514';
  end if;

  insert into public.vision_variants(
    organization_id, project_id, operation_key, created_by, label, view_kind,
    parameters, request_fingerprint, simulated_cost_micros, created_at
  ) values (
    organization, p_project_id, p_operation_key, actor, btrim(p_label), p_view_kind,
    p_parameters, fingerprint, simulated_cost, statement_timestamp()
  ) returning id into saved_id;

  with selected as (
    select ordinality::smallint as source_order,
      (item ->> 'documentVersionId')::uuid as version_id,
      (item ->> 'page')::integer as page_number,
      item ->> 'role' as source_role
    from jsonb_array_elements(p_source_selection) with ordinality selected(item, ordinality)
  )
  insert into public.vision_variant_sources(
    variant_id, organization_id, project_id, source_order,
    document_version_id, document_id, document_name, document_version,
    page_number, page_count, classification, source_role, sha256_hex, validated_at
  )
  select saved_id, organization, p_project_id, selected.source_order,
    source.id, document.id, document.original_file_name, source.version_number,
    selected.page_number, source.page_count, document.classification,
    selected.source_role, source.sha256_hex, source.validated_at
  from selected
  join public.plan_document_versions source on source.id = selected.version_id
  join public.plan_documents document on document.id = source.document_id
  order by selected.source_order;

  return private.vision_variant_json(saved_id);
end;
$$;

revoke all on function private.vision_period_start(timestamptz),
  private.vision_reference_cost(jsonb), private.vision_variant_json(uuid),
  private.vision_variant_is_synthetic(uuid, uuid, uuid),
  public.get_vision_workspace(uuid),
  public.save_vision_variant(uuid, uuid, text, text, jsonb, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.get_vision_workspace(uuid),
  public.save_vision_variant(uuid, uuid, text, text, jsonb, jsonb)
  to authenticated;
grant execute on function private.vision_variant_is_synthetic(uuid, uuid, uuid) to authenticated;
