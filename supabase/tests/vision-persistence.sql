\set ON_ERROR_STOP on
-- Disposable PostgreSQL 17 database only. Every fixture change is rolled back.
begin;
set local statement_timeout = '30s';

\set super '13700000-0000-4000-8000-000000000001'
\set owner '13700000-0000-4000-8000-000000000002'
\set member '13700000-0000-4000-8000-000000000005'
\set outsider '13700000-0000-4000-8000-000000000003'
\set project '13700000-0000-4000-9000-000000000002'
\set foreign_project '13700000-0000-4000-9000-000000000003'
\set budget_project '14700000-0000-4000-9000-000000000002'

create function pg_temp.vision_verify(ok boolean, label text) returns text language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'Vision persistence failed: %', label; end if;
  return 'OK V1.4 DB ' || label;
end $$;

create function pg_temp.vision_denied(command text) returns boolean language plpgsql as $$
begin
  execute command;
  return false;
exception
  when insufficient_privilege or invalid_parameter_value or check_violation or unique_violation then return true;
end $$;

select pg_temp.vision_verify(
  current_database() like 'devisia137_vision14%_workspace'
    and inet_server_addr() = '127.0.0.1'::inet
    and current_setting('server_version_num')::integer between 170000 and 179999,
  'fresh local PostgreSQL 17 database'
);

select coalesce(md5(string_agg(to_jsonb(row)::text, '' order by row.id)), 'NULL') as ai_limits_before
from public.ai_budget_limits row \gset
select coalesce(md5(string_agg(to_jsonb(row)::text, '' order by row.id)), 'NULL') as ai_reservations_before
from public.ai_budget_reservations row \gset
select coalesce(md5(string_agg(to_jsonb(row)::text, '' order by row.id)), 'NULL') as ai_usage_before
from public.ai_usage_events row \gset

select pg_temp.vision_verify(
  (select count(*) = 2 and bool_and(mode = 'closed' and not available and not editable)
   from private.beta_features where feature_key in ('plan_vision', 'architectural_render')),
  'commercial and remote rendering access remain closed by default'
);
select pg_temp.vision_verify(
  (select simulation_enabled and ai_stopped and not provider_calls_allowed
     and monthly_variant_limit = 12 and monthly_simulated_budget_micros = 400000
   from private.vision_settings where id),
  'simulation settings are fail-closed for every provider call'
);
select pg_temp.vision_verify(
  not has_table_privilege('anon', 'public.vision_variants', 'select,insert,update,delete')
    and not has_table_privilege('authenticated', 'public.vision_variants', 'insert,update,delete')
    and not has_table_privilege('service_role', 'public.vision_variants', 'insert,update,delete')
    and not has_table_privilege('authenticated', 'private.vision_synthetic_source_allowlist', 'select,insert,update,delete')
    and not has_table_privilege('service_role', 'private.vision_synthetic_source_allowlist', 'select,insert,update,delete')
    and not has_function_privilege('anon', 'public.get_vision_workspace(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.get_vision_simulation_admin()', 'execute')
    and not has_function_privilege('service_role', 'public.get_vision_simulation_admin()', 'execute')
    and not has_function_privilege('anon',
      'public.save_vision_variant(uuid,uuid,text,text,jsonb,jsonb)', 'execute')
    and not has_function_privilege('service_role',
      'public.save_vision_variant(uuid,uuid,text,text,jsonb,jsonb)', 'execute'),
  'no anonymous, direct client, or service-role write path'
);

-- Synthetic validated sources for two projects of one organization and one foreign project.
insert into public.projects(id, title, organization_id, user_id) values
  (:'budget_project', 'Chantier budget Vision', :'owner', :'owner');

insert into public.plan_documents(
  id, organization_id, project_id, original_file_name, media_type, classification, created_by
) values
  ('14700000-0000-4000-b000-000000000001', :'owner', :'project', 'Plan niveau 0.pdf', 'application/pdf', 'floor_plan', :'owner'),
  ('14700000-0000-4000-b000-000000000002', :'owner', :'project', 'Façade sud.pdf', 'application/pdf', 'facade', :'owner'),
  ('14700000-0000-4000-b000-000000000003', :'owner', :'project', 'Coupe AA.pdf', 'application/pdf', 'section', :'owner'),
  ('14700000-0000-4000-b000-000000000004', :'owner', :'budget_project', 'Plan budget.pdf', 'application/pdf', 'floor_plan', :'owner'),
  ('14700000-0000-4000-b000-000000000005', :'owner', :'budget_project', 'Façade budget.pdf', 'application/pdf', 'facade', :'owner'),
  ('14700000-0000-4000-b000-000000000006', :'outsider', :'foreign_project', 'Plan étranger.pdf', 'application/pdf', 'floor_plan', :'outsider');

insert into public.plan_document_versions(
  id, document_id, organization_id, project_id, version_number, storage_path,
  file_size_bytes, sha256_hex, page_count, validation_status, created_by, validated_at
) values
  ('14700000-0000-4000-c000-000000000001', '14700000-0000-4000-b000-000000000001', :'owner', :'project', 2,
   '14700000-0000-4000-8000-000000000002/13700000-0000-4000-9000-000000000002/14700000-0000-4000-b000-000000000001/14700000-0000-4000-c000-000000000001',
   1200, repeat('1', 64), 3, 'validated', :'owner', now()),
  ('14700000-0000-4000-c000-000000000002', '14700000-0000-4000-b000-000000000002', :'owner', :'project', 1,
   '14700000-0000-4000-8000-000000000002/13700000-0000-4000-9000-000000000002/14700000-0000-4000-b000-000000000002/14700000-0000-4000-c000-000000000002',
   1300, repeat('2', 64), 2, 'validated', :'owner', now()),
  ('14700000-0000-4000-c000-000000000003', '14700000-0000-4000-b000-000000000003', :'owner', :'project', 1,
   '14700000-0000-4000-8000-000000000002/13700000-0000-4000-9000-000000000002/14700000-0000-4000-b000-000000000003/14700000-0000-4000-c000-000000000003',
   1400, repeat('3', 64), 1, 'quarantined', :'owner', null),
  ('14700000-0000-4000-c000-000000000004', '14700000-0000-4000-b000-000000000004', :'owner', :'budget_project', 1,
   '14700000-0000-4000-8000-000000000002/14700000-0000-4000-9000-000000000002/14700000-0000-4000-b000-000000000004/14700000-0000-4000-c000-000000000004',
   1500, repeat('4', 64), 1, 'validated', :'owner', now()),
  ('14700000-0000-4000-c000-000000000005', '14700000-0000-4000-b000-000000000005', :'owner', :'budget_project', 1,
   '14700000-0000-4000-8000-000000000002/14700000-0000-4000-9000-000000000002/14700000-0000-4000-b000-000000000005/14700000-0000-4000-c000-000000000005',
   1600, repeat('5', 64), 1, 'validated', :'owner', now()),
  ('14700000-0000-4000-c000-000000000006', '14700000-0000-4000-b000-000000000006', :'outsider', :'foreign_project', 1,
   '13700000-0000-4000-8000-000000000003/13700000-0000-4000-9000-000000000003/14700000-0000-4000-b000-000000000006/14700000-0000-4000-c000-000000000006',
   1700, repeat('6', 64), 1, 'validated', :'outsider', now());

insert into private.vision_synthetic_source_allowlist(sha256_hex, label)
select repeat(value::text, 64), 'Synthetic test source ' || value
from generate_series(1, 6) value;

-- Local-only commercial opening. The migration itself changes no entitlement or switch.
update private.plan_measurement_settings set enabled = true where id;
update private.beta_features set mode = 'beta'
  where feature_key = 'plans_metres';
update private.beta_features set available = true, mode = 'beta'
  where feature_key = 'plan_vision';
insert into private.beta_organization_access(
  feature_key, organization_id, starts_at, actor_user_id, reason, legacy_beta_only
) values
  ('plans_metres', :'owner', now() - interval '1 minute', :'owner', 'Synthetic Vision database test', false),
  ('plan_vision', :'owner', now() - interval '1 minute', :'owner', 'Synthetic Vision database test', false);

set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', :'owner', 'role', 'authenticated')::text, true);
select pg_temp.vision_verify(
  (public.get_vision_workspace(:'project')->>'accessEnabled')::boolean
    and (public.get_vision_workspace(:'project')->>'aiStopped')::boolean
    and not (public.get_vision_workspace(:'project')->>'providerCallsAllowed')::boolean
    and public.get_vision_workspace(:'project')->'variants' = '[]'::jsonb
    and (select count(*) = 2 and bool_and(value ? 'compatibleRoles'
      and not (value ?| array['storagePath', 'url']))
      from jsonb_array_elements(public.get_vision_workspace(:'project')->'sources')),
  'authorized workspace exposes validated sources and simulation state'
);

select public.save_vision_variant(
  :'project', '14700000-0000-4000-d000-000000000001', 'Façade sable', 'exterior',
  '[{"documentVersionId":"14700000-0000-4000-c000-000000000001","page":1,"role":"plan"},
    {"documentVersionId":"14700000-0000-4000-c000-000000000002","page":2,"role":"facade"}]'::jsonb,
  '{"schemaVersion":1,"model":"sunburst","imageCount":1,"finish":{"facade":"mineral","tone":"sand","frame":"black","decor":"linen"}}'::jsonb
) as first_variant \gset

select pg_temp.vision_verify(
  (:'first_variant'::jsonb->>'label') = 'Façade sable'
    and :'first_variant'::jsonb->'cost' = '{"kind":"simulated","estimatedMicros":39508,"actualMicros":null}'::jsonb
    and jsonb_array_length(:'first_variant'::jsonb->'sources') = 2
    and :'first_variant'::jsonb->'sources'->0->>'sha256Hex' = repeat('1', 64),
  'variant persists cost distinction and immutable provenance'
);

select public.save_vision_variant(
  :'project', '14700000-0000-4000-d000-000000000001', 'Façade sable', 'exterior',
  '[{"documentVersionId":"14700000-0000-4000-c000-000000000001","page":1,"role":"plan"},
    {"documentVersionId":"14700000-0000-4000-c000-000000000002","page":2,"role":"facade"}]'::jsonb,
  '{"schemaVersion":1,"model":"sunburst","imageCount":1,"finish":{"facade":"mineral","tone":"sand","frame":"black","decor":"linen"}}'::jsonb
) as repeated_variant \gset
select pg_temp.vision_verify(
  :'repeated_variant'::jsonb->>'id' = :'first_variant'::jsonb->>'id'
    and (select count(*) = 1 from public.vision_variants where project_id = :'project'),
  'idempotent replay creates no second history or cost'
);

select pg_temp.vision_verify(pg_temp.vision_denied(format(
  'select public.save_vision_variant(%L,%L,%L,%L,%L::jsonb,%L::jsonb)',
  :'project', '14700000-0000-4000-d000-000000000001', 'Conflicting replay', 'exterior',
  '[{"documentVersionId":"14700000-0000-4000-c000-000000000001","page":2,"role":"plan"},{"documentVersionId":"14700000-0000-4000-c000-000000000002","page":2,"role":"facade"}]',
  '{"schemaVersion":1,"model":"sunburst","imageCount":1,"finish":{"facade":"mineral","tone":"sand","frame":"black","decor":"linen"}}')),
  'same operation key with different source selection is rejected');

select pg_temp.vision_verify(pg_temp.vision_denied('select public.get_vision_simulation_admin()'),
  'an authorized project member cannot read the global administrative indicators');
select set_config('request.jwt.claims', jsonb_build_object('sub', :'outsider', 'role', 'authenticated')::text, true);
select pg_temp.vision_verify(pg_temp.vision_denied('select public.get_vision_simulation_admin()'),
  'a standard administrator cannot inspect the Vision control center');
select set_config('request.jwt.claims', jsonb_build_object('sub', :'super', 'role', 'authenticated')::text, true);
select public.get_vision_simulation_admin() as control \gset
select pg_temp.vision_verify(
  (select count(*)=11 from jsonb_object_keys(:'control'::jsonb))
  and (:'control'::jsonb - 'periodStart') = '{
    "simulationEnabled":true, "aiStopped":true, "providerCallsAllowed":false,
    "remoteRenderClosed":true, "visionAvailable":true, "visionMode":"beta",
    "limitPerProject":12, "budgetPerProjectMicros":400000, "totalVariants":1, "totalSimulatedMicros":39508
  }'::jsonb and (:'control'::jsonb ->> 'periodStart')::timestamptz = date_trunc('month',now() at time zone 'UTC') at time zone 'UTC',
  'super admin receives only aggregate counters and a closed remote renderer');
select set_config('request.jwt.claims', jsonb_build_object('sub', :'owner', 'role', 'authenticated')::text, true);

-- Reuse the same operation and identity to prove that a stale variant cannot
-- be retrieved through replay, table reads or the SECURITY DEFINER RPC.
reset role;
create function pg_temp.hidden_study(expect_closed boolean, hidden_doc uuid)
returns boolean language sql as $$
  with w as (select public.get_vision_workspace('13700000-0000-4000-9000-000000000002') value)
  select (not expect_closed or (value->>'accessEnabled'='false' and value->'sources'='[]'::jsonb))
    and (hidden_doc is null or not exists(
      select from jsonb_array_elements(value->'sources') entry
      where entry->>'documentVersionId' = hidden_doc::text))
    and value->'variants' = '[]'::jsonb
    and not exists(select from public.vision_variants)
    and not exists(select from public.vision_variant_sources)
    and pg_temp.vision_denied($replay$
      select public.save_vision_variant(
        '13700000-0000-4000-9000-000000000002','14700000-0000-4000-d000-000000000001',
        'Façade sable','exterior',
        '[{"documentVersionId":"14700000-0000-4000-c000-000000000001","page":1,"role":"plan"},
          {"documentVersionId":"14700000-0000-4000-c000-000000000002","page":2,"role":"facade"}]'::jsonb,
        '{"schemaVersion":1,"model":"sunburst","imageCount":1,"finish":{"facade":"mineral","tone":"sand","frame":"black","decor":"linen"}}'::jsonb)
    $replay$)
  from w
$$;
savepoint plans_closed;
update private.beta_features set mode = 'closed' where feature_key = 'plans_metres';
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', :'owner', 'role', 'authenticated')::text, true);
select pg_temp.vision_verify(pg_temp.hidden_study(true, null),
  'Plans closed while Vision remains granted blocks direct reads and replay');
rollback to plans_closed;
release savepoint plans_closed;

savepoint simulation_suspended;
update private.vision_settings set simulation_enabled = false where id;
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', :'owner', 'role', 'authenticated')::text, true);
select pg_temp.vision_verify(pg_temp.hidden_study(true, null),
  'global simulation stop blocks direct reads and replay');
rollback to simulation_suspended;
release savepoint simulation_suspended;

-- The Plans subsystem makes successful validation terminal. A service
-- cannot change a validated version back to quarantine or replace the digest.
do $$
begin
  begin
    update public.plan_document_versions set validation_status = 'quarantined'
      where id = '14700000-0000-4000-c000-000000000001';
    raise exception 'Expected a terminal validation decision';
  exception when sqlstate '55000' then
    if sqlerrm <> 'Document validation is terminal' then raise; end if;
  end;
  begin
    update public.plan_document_versions set sha256_hex = repeat('3',64)
      where id = '14700000-0000-4000-c000-000000000001';
    raise exception 'Expected an immutable source digest';
  exception when sqlstate '55000' then
    if sqlerrm <> 'Document validation is terminal' then raise; end if;
  end;
end $$;
select pg_temp.vision_verify((select validation_status = 'validated' and sha256_hex = repeat('1',64)
  from public.plan_document_versions where id = '14700000-0000-4000-c000-000000000001'),
  'validated document cannot go back to quarantine or change its digest');

savepoint removed;
update public.plan_documents set deleted_at = now() where id = '14700000-0000-4000-b000-000000000002';
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', :'owner', 'role', 'authenticated')::text, true);
select pg_temp.vision_verify(pg_temp.hidden_study(false, '14700000-0000-4000-c000-000000000002'),
  'removed document blocks direct reads and replay');
rollback to removed;
release savepoint removed;

savepoint revision_removed;
update public.plan_document_versions set deleted_at = now() where id = '14700000-0000-4000-c000-000000000002';
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', :'owner', 'role', 'authenticated')::text, true);
select pg_temp.vision_verify(pg_temp.hidden_study(false, '14700000-0000-4000-c000-000000000002'),
  'removed version blocks direct reads and replay');
rollback to revision_removed;
release savepoint revision_removed;

-- Model an inconsistent imported provenance without disabling a trigger.
savepoint stale_source;
update public.vision_variant_sources set sha256_hex = repeat('3',64) where source_role='plan';
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', :'owner', 'role', 'authenticated')::text, true);
select pg_temp.vision_verify(pg_temp.hidden_study(false, null),
  'wrong provenance digest blocks direct reads and replay even if both hashes are allowed');
rollback to stale_source;
release savepoint stale_source;

reset role;
delete from private.vision_synthetic_source_allowlist where sha256_hex = repeat('1', 64);
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', :'owner', 'role', 'authenticated')::text, true);
select pg_temp.vision_verify(
  public.get_vision_workspace(:'project')->'variants' = '[]'::jsonb
    and (select count(*) = 0 from public.vision_variants where project_id = :'project')
    and (select count(*) = 0 from public.vision_variant_sources where project_id = :'project')
    and pg_temp.vision_denied(format(
      'select public.save_vision_variant(%L,%L,%L,%L,%L::jsonb,%L::jsonb)',
      :'project', '14700000-0000-4000-d000-000000000001', 'Façade sable', 'exterior',
      '[{"documentVersionId":"14700000-0000-4000-c000-000000000001","page":1,"role":"plan"},{"documentVersionId":"14700000-0000-4000-c000-000000000002","page":2,"role":"facade"}]',
      '{"schemaVersion":1,"model":"sunburst","imageCount":1,"finish":{"facade":"mineral","tone":"sand","frame":"black","decor":"linen"}}')),
  'revoked synthetic hash hides SECURITY DEFINER history, RLS rows, and idempotent replay'
);
reset role;
insert into private.vision_synthetic_source_allowlist(sha256_hex, label)
values(repeat('1', 64), 'Synthetic test source 1');
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', :'owner', 'role', 'authenticated')::text, true);

select pg_temp.vision_verify(
  pg_temp.vision_denied(format(
    'select public.save_vision_variant(%L,gen_random_uuid(),%L,%L,%L::jsonb,%L::jsonb)',
    :'project', 'Missing facade', 'exterior',
    '[{"documentVersionId":"14700000-0000-4000-c000-000000000001","page":1,"role":"plan"}]',
    '{"schemaVersion":1,"model":"gemini","imageCount":1,"finish":{"facade":"stone","tone":"chalk","frame":"white","decor":"amber"}}'))
  and pg_temp.vision_denied(format(
    'select public.save_vision_variant(%L,gen_random_uuid(),%L,%L,%L::jsonb,%L::jsonb)',
    :'project', 'Foreign source', 'exterior',
    '[{"documentVersionId":"14700000-0000-4000-c000-000000000006","page":1,"role":"plan"},{"documentVersionId":"14700000-0000-4000-c000-000000000002","page":1,"role":"facade"}]',
    '{"schemaVersion":1,"model":"gemini","imageCount":1,"finish":{"facade":"stone","tone":"chalk","frame":"white","decor":"amber"}}'))
  and pg_temp.vision_denied(format(
    'select public.save_vision_variant(%L,gen_random_uuid(),%L,%L,%L::jsonb,%L::jsonb)',
    :'project', 'Wrong page', 'interior',
    '[{"documentVersionId":"14700000-0000-4000-c000-000000000001","page":4,"role":"plan"},{"documentVersionId":"14700000-0000-4000-c000-000000000002","page":1,"role":"facade"}]',
    '{"schemaVersion":1,"model":"gemini","imageCount":1,"finish":{"facade":"stone","tone":"chalk","frame":"white","decor":"amber"}}'))
  and pg_temp.vision_denied(format(
    'select public.save_vision_variant(%L,gen_random_uuid(),%L,%L,%L::jsonb,%L::jsonb)',
    :'project', 'Quarantined source', 'interior',
    '[{"documentVersionId":"14700000-0000-4000-c000-000000000001","page":1,"role":"plan"},{"documentVersionId":"14700000-0000-4000-c000-000000000003","page":1,"role":"facade"}]',
    '{"schemaVersion":1,"model":"gemini","imageCount":1,"finish":{"facade":"stone","tone":"chalk","frame":"white","decor":"amber"}}')),
  'invalid, foreign, unvalidated, and incomplete source sets fail closed'
);

select pg_temp.vision_verify(
  pg_temp.vision_denied(format(
    'select public.save_vision_variant(%L,gen_random_uuid(),%L,%L,%L::jsonb,%L::jsonb)',
    :'project', 'String image count', 'exterior',
    '[{"documentVersionId":"14700000-0000-4000-c000-000000000001","page":1,"role":"plan"},{"documentVersionId":"14700000-0000-4000-c000-000000000002","page":1,"role":"facade"}]',
    '{"schemaVersion":1,"model":"gemini","imageCount":"1","finish":{"facade":"stone","tone":"chalk","frame":"white","decor":"amber"}}'))
  and pg_temp.vision_denied(format(
    'select public.save_vision_variant(%L,gen_random_uuid(),%L,%L,%L::jsonb,%L::jsonb)',
    :'project', 'Null finish', 'exterior',
    '[{"documentVersionId":"14700000-0000-4000-c000-000000000001","page":1,"role":"plan"},{"documentVersionId":"14700000-0000-4000-c000-000000000002","page":1,"role":"facade"}]',
    '{"schemaVersion":1,"model":"gemini","imageCount":1,"finish":null}'))
  and pg_temp.vision_denied(format(
    'select public.save_vision_variant(%L,gen_random_uuid(),%L,%L,%L::jsonb,%L::jsonb)',
    :'project', 'String page', 'exterior',
    '[{"documentVersionId":"14700000-0000-4000-c000-000000000001","page":"1","role":"plan"},{"documentVersionId":"14700000-0000-4000-c000-000000000002","page":1,"role":"facade"}]',
    '{"schemaVersion":1,"model":"gemini","imageCount":1,"finish":{"facade":"stone","tone":"chalk","frame":"white","decor":"amber"}}'))
  and pg_temp.vision_denied(format(
    'select public.save_vision_variant(%L,gen_random_uuid(),%L,%L,%L::jsonb,%L::jsonb)',
    :'project', 'Wrong classifications', 'exterior',
    '[{"documentVersionId":"14700000-0000-4000-c000-000000000001","page":1,"role":"facade"},{"documentVersionId":"14700000-0000-4000-c000-000000000002","page":1,"role":"plan"}]',
    '{"schemaVersion":1,"model":"gemini","imageCount":1,"finish":{"facade":"stone","tone":"chalk","frame":"white","decor":"amber"}}')),
  'JSON scalar types and source classification roles are exact'
);

-- Raise only the disposable simulation fixture to exercise the independent quota.
reset role;
update private.vision_settings set monthly_simulated_budget_micros = 1000000 where id;
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', :'owner', 'role', 'authenticated')::text, true);
-- Reach twelve variants without a client-supplied cost.
select public.save_vision_variant(
  :'project', ('14700000-0000-4000-d100-' || lpad(n::text, 12, '0'))::uuid,
  'Variante quota ' || n, 'exterior',
  '[{"documentVersionId":"14700000-0000-4000-c000-000000000001","page":1,"role":"plan"},
    {"documentVersionId":"14700000-0000-4000-c000-000000000002","page":1,"role":"facade"}]'::jsonb,
  '{"schemaVersion":1,"model":"gemini","imageCount":1,"finish":{"facade":"stone","tone":"chalk","frame":"white","decor":"amber"}}'::jsonb
)
from generate_series(2, 12) n;
select pg_temp.vision_verify(
  pg_temp.vision_denied(format(
    'select public.save_vision_variant(%L,gen_random_uuid(),%L,%L,%L::jsonb,%L::jsonb)',
    :'project', 'Thirteenth', 'exterior',
    '[{"documentVersionId":"14700000-0000-4000-c000-000000000001","page":1,"role":"plan"},{"documentVersionId":"14700000-0000-4000-c000-000000000002","page":1,"role":"facade"}]',
    '{"schemaVersion":1,"model":"gemini","imageCount":1,"finish":{"facade":"stone","tone":"chalk","frame":"white","decor":"amber"}}')),
  'variant quota is independent from simulated cost budget'
);

reset role;
update private.vision_settings set monthly_simulated_budget_micros = 400000 where id;
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', :'owner', 'role', 'authenticated')::text, true);
select public.save_vision_variant(
  :'budget_project', '14700000-0000-4000-d200-000000000001', 'Budget boundary', 'exterior',
  '[{"documentVersionId":"14700000-0000-4000-c000-000000000004","page":1,"role":"plan"},
    {"documentVersionId":"14700000-0000-4000-c000-000000000005","page":1,"role":"facade"}]'::jsonb,
  '{"schemaVersion":1,"model":"gemini","imageCount":4,"finish":{"facade":"stone","tone":"chalk","frame":"white","decor":"amber"}}'::jsonb
);
select public.save_vision_variant(
  :'budget_project', '14700000-0000-4000-d200-000000000002', 'Budget boundary 2', 'exterior',
  '[{"documentVersionId":"14700000-0000-4000-c000-000000000004","page":1,"role":"plan"},
    {"documentVersionId":"14700000-0000-4000-c000-000000000005","page":1,"role":"facade"}]'::jsonb,
  '{"schemaVersion":1,"model":"gemini","imageCount":4,"finish":{"facade":"stone","tone":"chalk","frame":"white","decor":"amber"}}'::jsonb
);
select pg_temp.vision_verify(
  pg_temp.vision_denied(format(
    'select public.save_vision_variant(%L,gen_random_uuid(),%L,%L,%L::jsonb,%L::jsonb)',
    :'budget_project', 'Over simulated budget', 'exterior',
    '[{"documentVersionId":"14700000-0000-4000-c000-000000000004","page":1,"role":"plan"},{"documentVersionId":"14700000-0000-4000-c000-000000000005","page":1,"role":"facade"}]',
    '{"schemaVersion":1,"model":"gemini","imageCount":4,"finish":{"facade":"stone","tone":"chalk","frame":"white","decor":"amber"}}')),
  'simulated budget blocks before quota and never reserves real AI cost'
);

-- A member of the same tenant can read the project history; another tenant cannot.
select set_config('request.jwt.claims', jsonb_build_object('sub', :'member', 'role', 'authenticated')::text, true);
select pg_temp.vision_verify(
  jsonb_array_length(public.get_vision_workspace(:'project')->'variants') = 12
    and (select count(*) = 12 from public.vision_variants where project_id = :'project'),
  'same-organization member reads tenant-private history'
);
select set_config('request.jwt.claims', jsonb_build_object('sub', :'outsider', 'role', 'authenticated')::text, true);
select pg_temp.vision_verify(
  pg_temp.vision_denied(format('select public.get_vision_workspace(%L)', :'project'))
    and (select count(*) = 0 from public.vision_variants where project_id = :'project')
    and pg_temp.vision_denied(format(
      'select public.save_vision_variant(%L,gen_random_uuid(),%L,%L,%L::jsonb,%L::jsonb)',
      :'project', 'Cross tenant', 'exterior',
      '[{"documentVersionId":"14700000-0000-4000-c000-000000000001","page":1,"role":"plan"},{"documentVersionId":"14700000-0000-4000-c000-000000000002","page":1,"role":"facade"}]',
      '{"schemaVersion":1,"model":"gemini","imageCount":1,"finish":{"facade":"stone","tone":"chalk","frame":"white","decor":"amber"}}')),
  'RLS and RPC both isolate another organization'
);

reset role;
update private.beta_features set mode = 'closed' where feature_key = 'plan_vision';
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', :'owner', 'role', 'authenticated')::text, true);
select pg_temp.vision_verify(
  not (public.get_vision_workspace(:'project')->>'accessEnabled')::boolean
    and public.get_vision_workspace(:'project')->'variants' = '[]'::jsonb
    and (select count(*) = 0 from public.vision_variants where project_id = :'project')
    and pg_temp.vision_denied(format(
      'select public.save_vision_variant(%L,gen_random_uuid(),%L,%L,%L::jsonb,%L::jsonb)',
      :'project', 'Stopped', 'exterior',
      '[{"documentVersionId":"14700000-0000-4000-c000-000000000001","page":1,"role":"plan"},{"documentVersionId":"14700000-0000-4000-c000-000000000002","page":1,"role":"facade"}]',
      '{"schemaVersion":1,"model":"gemini","imageCount":1,"finish":{"facade":"stone","tone":"chalk","frame":"white","decor":"amber"}}')),
  'commercial stop hides but does not delete history and blocks new variants'
);
reset role;
select pg_temp.vision_verify(
  (select count(*) = 14 and bool_and(actual_cost_micros is null and mode = 'simulation')
   from public.vision_variants),
  'history survives the stop with no actual cost or provider mode'
);

select pg_temp.vision_verify(
  (select coalesce(md5(string_agg(to_jsonb(row)::text, '' order by row.id)), 'NULL')
   from public.ai_budget_limits row) = :'ai_limits_before'
    and (select coalesce(md5(string_agg(to_jsonb(row)::text, '' order by row.id)), 'NULL')
         from public.ai_budget_reservations row) = :'ai_reservations_before'
    and (select coalesce(md5(string_agg(to_jsonb(row)::text, '' order by row.id)), 'NULL')
         from public.ai_usage_events row) = :'ai_usage_before',
  'real AI limits, reservations, and usage remain byte-for-byte unchanged'
);

rollback;
