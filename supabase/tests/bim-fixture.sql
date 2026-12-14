\set ON_ERROR_STOP on
/* Local-only BIM fixture. Never run outside a named disposable BIM database. */
begin;
set local statement_timeout = '30s';
set constraints all deferred;

do $$
begin
  if current_database() !~ '^devisia137_bim15_[a-z0-9_]+$'
     or inet_server_addr() <> '127.0.0.1'::inet
     or current_setting('server_version_num')::integer not between 170000 and 179999 then
    raise exception 'BIM fixture requires a named disposable local PostgreSQL 17 database';
  end if;
  if not exists(select from private.bim_settings where id and not reconstruction_enabled and not confirmation_enabled)
     or not exists(select from private.beta_features where feature_key='plan_bim_reconstruction' and mode='closed')
     or not exists(select from private.beta_features where feature_key='plan_bim_import' and mode='closed' and not available)
     or exists(select from private.beta_features where feature_key='plan_bim_export') then
    raise exception 'BIM migration or closed gates missing';
  end if;
  if (select count(*) from public.plan_document_versions
      where id in ('14800000-0000-4000-c000-000000000001','14800000-0000-4000-c000-000000000002')
        and validation_status='validated' and deleted_at is null) <> 2 then
    raise exception 'The two sealed Vision document versions are required';
  end if;
end $$;

insert into private.bim_synthetic_source_allowlist(
  source_id, document_version_id, document_id, document_name,
  document_version, page_number, sha256_hex
) values
  ('15800000-0000-4000-d000-000000000001',
   '14800000-0000-4000-c000-000000000001',
   '14800000-0000-4000-b000-000000000001',
   'Maison des pins – niveau 0.pdf', 1, 1,
   '6d6357657d4392ccc55eae39aced8f8d1a1b789f7d159f71d2bfee7b178eb3bc'),
  ('15800000-0000-4000-d000-000000000002',
   '14800000-0000-4000-c000-000000000002',
   '14800000-0000-4000-b000-000000000002',
   'Maison des pins – façade sud.pdf', 1, 1,
   'ff41d34cb2290c9707ffdb453cc13c291f009bc7a7088e9ae43316e58c7a7f47');

insert into private.bim_workspaces(
  id, organization_id, project_id, fixture_key,
  authorized_revision, lock_version, scale_source_id, control_source_id,
  scale_reference_points, scale_reference_mm,
  control_reference_points, control_expected_mm, control_tolerance_mm, created_by
) values (
  '15800000-0000-4000-a000-000000000001',
  '13700000-0000-4000-8000-000000000002',
  '13700000-0000-4000-9000-000000000002',
  'maison_des_pins_v1', 1, 1,
  '15800000-0000-4000-d000-000000000001',
  '15800000-0000-4000-d000-000000000001',
  594, 10800, 352, 6400, 10,
  '13700000-0000-4000-8000-000000000002'
);

insert into private.bim_workspace_sources(
  id, workspace_id, organization_id, project_id, source_order, source_role,
  document_version_id, document_id, document_name, document_version,
  page_number, sha256_hex
) values
  ('15800000-0000-4000-d000-000000000001',
   '15800000-0000-4000-a000-000000000001',
   '13700000-0000-4000-8000-000000000002',
   '13700000-0000-4000-9000-000000000002', 1, 'plan',
   '14800000-0000-4000-c000-000000000001',
   '14800000-0000-4000-b000-000000000001',
   'Maison des pins – niveau 0.pdf', 1, 1,
   '6d6357657d4392ccc55eae39aced8f8d1a1b789f7d159f71d2bfee7b178eb3bc'),
  ('15800000-0000-4000-d000-000000000002',
   '15800000-0000-4000-a000-000000000001',
   '13700000-0000-4000-8000-000000000002',
   '13700000-0000-4000-9000-000000000002', 2, 'facade',
   '14800000-0000-4000-c000-000000000002',
   '14800000-0000-4000-b000-000000000002',
   'Maison des pins – façade sud.pdf', 1, 1,
   'ff41d34cb2290c9707ffdb453cc13c291f009bc7a7088e9ae43316e58c7a7f47');

insert into private.bim_workspace_revisions(
  workspace_id, revision, source_fingerprint, geometry, created_by
) values (
  '15800000-0000-4000-a000-000000000001', 1,
  encode(extensions.digest(convert_to(
    '14800000-0000-4000-c000-000000000001:6d6357657d4392ccc55eae39aced8f8d1a1b789f7d159f71d2bfee7b178eb3bc|14800000-0000-4000-c000-000000000002:ff41d34cb2290c9707ffdb453cc13c291f009bc7a7088e9ae43316e58c7a7f47',
    'UTF8'), 'sha256'), 'hex'),
  '{"schemaVersion":1,"fixture":"RIVE-03","widthMm":10800,"depthMm":6400,"ceilingMm":2800,"topMm":3280}'::jsonb,
  '13700000-0000-4000-8000-000000000002'
);

-- A second organization for the existing member shared by two companies.
insert into public.projects(id, title, organization_id, user_id)
values ('15800000-0000-4000-9000-000000000005', 'Témoin seconde entreprise BIM',
  '13700000-0000-4000-8000-000000000005',
  '13700000-0000-4000-8000-000000000005');

update private.bim_settings set reconstruction_enabled=true, confirmation_enabled=true where id;
update private.plan_measurement_settings set enabled=true where id;
update private.beta_features set mode='beta', available=true
where feature_key in ('plans_metres','plans_3d','plan_bim_reconstruction');
insert into private.beta_organization_access(
  feature_key, organization_id, starts_at, actor_user_id, reason, legacy_beta_only
) select feature_key, '13700000-0000-4000-8000-000000000002',
    now()-interval '1 minute', '13700000-0000-4000-8000-000000000002',
    'Disposable BIM V1.5 fixture', false
  from unnest(array['plans_metres','plans_3d','plan_bim_reconstruction']) feature_key
on conflict (feature_key, organization_id) do update set
  starts_at=excluded.starts_at, expires_at=null, revoked_at=null,
  actor_user_id=excluded.actor_user_id, reason=excluded.reason,
  effect='allow', legacy_beta_only=false;

do $$
begin
  if not private.bim_sources_valid('15800000-0000-4000-a000-000000000001')
     or private.bim_scale_status((select workspace from private.bim_workspaces workspace
       where id='15800000-0000-4000-a000-000000000001')) <> 'verified'
     or not exists(select from private.beta_features where feature_key='plan_bim_import'
       and mode='closed' and not available and not editable)
     or exists(select from private.beta_features where feature_key='plan_bim_export')
     or not exists(select from private.vision_settings where id and ai_stopped and not provider_calls_allowed) then
    raise exception 'BIM fixture changed a closed gate or contains invalid sources';
  end if;
end $$;

commit;

select jsonb_build_object(
  'ownerId','13700000-0000-4000-8000-000000000002',
  'memberId','13700000-0000-4000-8000-000000000005',
  'organizationId','13700000-0000-4000-8000-000000000002',
  'projectId','13700000-0000-4000-9000-000000000002',
  'workspaceId','15800000-0000-4000-a000-000000000001',
  'sourceIds',jsonb_build_array(
    '15800000-0000-4000-d000-000000000001',
    '15800000-0000-4000-d000-000000000002'
  ),
  'expectedMm',6400,
  'toleranceMm',10
) as bim_fixture;
