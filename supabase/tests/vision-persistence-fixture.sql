\set ON_ERROR_STOP on
/*
  Reusable Vision E2E fixture for a disposable PostgreSQL 17 clone prepared by
  commercial-rehearse.py. It opens only plan_vision for one synthetic tenant.
  architectural_render, the AI stop, and provider calls remain closed.
*/
begin;
set local statement_timeout = '30s';

do $$
begin
  if current_database() !~ '^devisia137_vision14_demo([a-z0-9_]*)$'
     or inet_server_addr() <> '127.0.0.1'::inet
     or current_setting('server_version_num')::integer not between 170000 and 179999 then
    raise exception 'Vision fixture requires a named disposable local PostgreSQL 17 database';
  end if;
  if not exists(select from private.vision_settings where id and ai_stopped and not provider_calls_allowed) then
    raise exception 'Vision persistence migration or fail-closed settings missing';
  end if;
  if not exists(select from private.beta_features
    where feature_key = 'architectural_render' and mode = 'closed' and not available and not editable) then
    raise exception 'architectural_render must remain closed';
  end if;
end $$;

-- Only the deterministic local sheets produced by scripts/vision/synthetic-sheets.mjs.
insert into private.vision_synthetic_source_allowlist(sha256_hex, label) values
  ('6d6357657d4392ccc55eae39aced8f8d1a1b789f7d159f71d2bfee7b178eb3bc', 'RIVE-03 plan'),
  ('ff41d34cb2290c9707ffdb453cc13c291f009bc7a7088e9ae43316e58c7a7f47', 'RIVE-03 facade')
on conflict (sha256_hex) do nothing;

insert into public.plan_documents(
  id, organization_id, project_id, original_file_name, media_type, classification, created_by
) values
  ('14800000-0000-4000-b000-000000000001',
   '13700000-0000-4000-8000-000000000002',
   '13700000-0000-4000-9000-000000000002',
   'Maison des pins – niveau 0.pdf', 'application/pdf', 'floor_plan',
   '13700000-0000-4000-8000-000000000002'),
  ('14800000-0000-4000-b000-000000000002',
   '13700000-0000-4000-8000-000000000002',
   '13700000-0000-4000-9000-000000000002',
   'Maison des pins – façade sud.pdf', 'application/pdf', 'facade',
   '13700000-0000-4000-8000-000000000002')
on conflict (id) do nothing;

insert into public.plan_document_versions(
  id, document_id, organization_id, project_id, version_number, storage_path,
  file_size_bytes, sha256_hex, page_count, validation_status, created_by, validated_at
) values
  ('14800000-0000-4000-c000-000000000001',
   '14800000-0000-4000-b000-000000000001',
   '13700000-0000-4000-8000-000000000002',
   '13700000-0000-4000-9000-000000000002', 1,
   '13700000-0000-4000-8000-000000000002/13700000-0000-4000-9000-000000000002/14800000-0000-4000-b000-000000000001/14800000-0000-4000-c000-000000000001',
   1718, '6d6357657d4392ccc55eae39aced8f8d1a1b789f7d159f71d2bfee7b178eb3bc', 1, 'validated',
   '13700000-0000-4000-8000-000000000002', now()),
  ('14800000-0000-4000-c000-000000000002',
   '14800000-0000-4000-b000-000000000002',
   '13700000-0000-4000-8000-000000000002',
   '13700000-0000-4000-9000-000000000002', 1,
   '13700000-0000-4000-8000-000000000002/13700000-0000-4000-9000-000000000002/14800000-0000-4000-b000-000000000002/14800000-0000-4000-c000-000000000002',
   1659, 'ff41d34cb2290c9707ffdb453cc13c291f009bc7a7088e9ae43316e58c7a7f47', 1, 'validated',
   '13700000-0000-4000-8000-000000000002', now())
on conflict (id) do nothing;

update private.plan_measurement_settings set enabled = true where id;
update private.beta_features set mode = 'beta' where feature_key = 'plans_metres';
update private.beta_features set available = true, mode = 'beta' where feature_key = 'plan_vision';

insert into private.beta_organization_access(
  feature_key, organization_id, starts_at, actor_user_id, reason, legacy_beta_only
) values
  ('plans_metres', '13700000-0000-4000-8000-000000000002', now() - interval '1 minute',
   '13700000-0000-4000-8000-000000000002', 'Disposable Vision E2E fixture', false),
  ('plan_vision', '13700000-0000-4000-8000-000000000002', now() - interval '1 minute',
   '13700000-0000-4000-8000-000000000002', 'Disposable Vision E2E fixture', false)
on conflict (feature_key, organization_id) do update set
  starts_at = excluded.starts_at,
  expires_at = null,
  revoked_at = null,
  actor_user_id = excluded.actor_user_id,
  reason = excluded.reason,
  effect = 'allow',
  legacy_beta_only = false;

do $$
begin
  if not exists(select from private.beta_features
    where feature_key = 'architectural_render' and mode = 'closed' and not available and not editable) then
    raise exception 'Fixture changed architectural_render unexpectedly';
  end if;
  if not exists(select from private.vision_settings
    where id and ai_stopped and not provider_calls_allowed) then
    raise exception 'Fixture changed the Vision AI stop unexpectedly';
  end if;
end $$;

commit;

select jsonb_build_object(
  'actorId', '13700000-0000-4000-8000-000000000002',
  'organizationId', '13700000-0000-4000-8000-000000000002',
  'projectId', '13700000-0000-4000-9000-000000000002',
  'planVersionId', '14800000-0000-4000-c000-000000000001',
  'facadeVersionId', '14800000-0000-4000-c000-000000000002',
  'aiStopped', true,
  'providerCallsAllowed', false
) as vision_e2e_fixture;
