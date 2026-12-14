\set ON_ERROR_STOP on
begin;
set local statement_timeout='30s';

create function pg_temp.tce_verify(ok boolean, label text) returns text language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'TCE closed test failed: %', label; end if;
  return 'OK TCE closed ' || label;
end $$;

select pg_temp.tce_verify(
  current_database() ~ '^devisia137_tce16_[a-z0-9_]+$'
    and inet_server_addr()='127.0.0.1'::inet
    and current_setting('server_version_num')::integer between 170000 and 179999,
  'disposable local PostgreSQL 17 target');

select pg_temp.tce_verify(
  (select count(*)=1 and bool_and(mode='closed' and available and editable
     and not base_access and parent_feature_key='plan_bim_reconstruction'
     and secondary_parent_feature_key is null)
   from private.beta_features where feature_key='tce_costing')
  and (select mode='beta' and available and editable
       from private.beta_features where feature_key='plan_bim_reconstruction')
  and (select mode='closed' and not available and not editable
       from private.beta_features where feature_key='plan_bim_import')
  and not exists(select from private.beta_features where feature_key='plan_bim_export'),
  'one configurable TCE permission and unchanged BIM gates');

select pg_temp.tce_verify(
  (select not read_enabled and not write_enabled from private.tce_settings where id)
  and (select count(*)=0 from private.tce_workspaces)
  and (select count(*)=0 from private.tce_line_sources)
  and (select count(*)=0 from private.tce_revisions)
  and (select count(*)=0 from private.tce_revision_lines)
  and (select count(*)=0 from private.tce_revision_bindings),
  'private settings and fixture tables fail closed');

select pg_temp.tce_verify(
  not (private.commercial_feature_decision('13700000-0000-4000-8000-000000000002',
        'tce_costing',statement_timestamp())->>'enabled')::boolean
  and not (private.commercial_feature_decision('13700000-0000-4000-8000-000000000003',
        'tce_costing',statement_timestamp())->>'enabled')::boolean
  and not (private.commercial_feature_decision('13700000-0000-4000-8000-000000000004',
        'tce_costing',statement_timestamp())->>'enabled')::boolean,
  'Starter Business and Pro are closed');

select set_config(
  'request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
with admin_view as (select public.list_commercial_access_admin() payload)
select pg_temp.tce_verify(
  (select count(*)=1 and bool_and(
      feature->>'mode'='closed'
      and (feature->>'available')::boolean
      and (feature->>'editable')::boolean
      and feature->'dependency_keys'='["plan_bim_reconstruction"]'::jsonb)
   from admin_view cross join lateral jsonb_array_elements(payload->'features') feature
   where feature->>'feature_key'='tce_costing')
  and (select count(*)=3 and bool_and(not (entry->>'enabled')::boolean)
       from admin_view cross join lateral jsonb_array_elements(payload->'matrix') entry
       where entry->>'feature_key'='tce_costing')
  and (select count(*)=3 and bool_and(not (offer.value ? 'Chiffrage TCE contrôlé'))
       from admin_view cross join lateral jsonb_each(payload->'offers') offer),
  'admin catalogue exposes one configurable TCE row and three disabled offers');
reset role;

select pg_temp.tce_verify(
  (select count(*)=6 and bool_and(relation.relrowsecurity)
   from pg_class relation join pg_namespace namespace on namespace.oid=relation.relnamespace
   where namespace.nspname='private' and relation.relkind='r' and relation.relname in (
     'tce_settings','tce_workspaces','tce_line_sources','tce_revisions',
     'tce_revision_lines','tce_revision_bindings'))
  and not has_table_privilege('anon','private.tce_workspaces','select,insert,update,delete')
  and not has_table_privilege('authenticated','private.tce_workspaces','select,insert,update,delete')
  and not has_table_privilege('service_role','private.tce_revisions','select,insert,update,delete')
  and not has_function_privilege('anon','public.get_project_tce_workspace(uuid)','execute')
  and not has_function_privilege('service_role','public.get_project_tce_workspace(uuid)','execute')
  and not has_function_privilege('anon',
    'public.save_project_tce_revision(uuid,integer,integer,text,text,uuid,date,jsonb)','execute')
  and not has_function_privilege('service_role',
    'public.save_project_tce_revision(uuid,integer,integer,text,text,uuid,date,jsonb)','execute')
  and has_function_privilege('authenticated','public.get_project_tce_workspace(uuid)','execute')
  and has_function_privilege('authenticated',
    'public.save_project_tce_revision(uuid,integer,integer,text,text,uuid,date,jsonb)','execute'),
  'RLS and least privilege RPC surface');

select pg_temp.tce_verify(
  (select ai_stopped and not provider_calls_allowed from private.vision_settings where id)
  and (select not import_enabled and not export_enabled from private.bim_settings where id),
  'Vision and BIM exchange stops are unchanged');

rollback;
