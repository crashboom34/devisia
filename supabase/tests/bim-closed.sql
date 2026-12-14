\set ON_ERROR_STOP on
begin;
set local statement_timeout='30s';

create function pg_temp.bim_verify(ok boolean, label text) returns text language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'BIM closed test failed: %', label; end if;
  return 'OK BIM closed ' || label;
end $$;

select pg_temp.bim_verify(
  current_database() ~ '^devisia137_bim15_[a-z0-9_]+$'
    and inet_server_addr()='127.0.0.1'::inet
    and current_setting('server_version_num')::integer between 170000 and 179999,
  'disposable local PostgreSQL 17 target');

select pg_temp.bim_verify(
  (select count(*)=1 and bool_and(mode='closed' and available and editable
     and parent_feature_key='plans_metres' and secondary_parent_feature_key='plans_3d')
   from private.beta_features where feature_key='plan_bim_reconstruction')
  and (select mode='closed' and not available and not editable
       from private.beta_features where feature_key='plan_bim_import')
  and not exists(select from private.beta_features where feature_key='plan_bim_export'),
  'one reconstruction permission and locked import/export');

select pg_temp.bim_verify(
  (select not reconstruction_enabled and not confirmation_enabled
      and not import_enabled and not export_enabled
   from private.bim_settings where id)
  and (select count(*)=0 from private.bim_synthetic_source_allowlist)
  and (select count(*)=0 from private.bim_workspaces)
  and (select count(*)=0 from private.bim_control_confirmations),
  'local switches and private fixture tables fail closed');

select pg_temp.bim_verify(
  not (private.commercial_feature_decision('13700000-0000-4000-8000-000000000002',
        'plan_bim_reconstruction',statement_timestamp())->>'enabled')::boolean
  and not (private.commercial_feature_decision('13700000-0000-4000-8000-000000000003',
        'plan_bim_reconstruction',statement_timestamp())->>'enabled')::boolean
  and not (private.commercial_feature_decision('13700000-0000-4000-8000-000000000004',
        'plan_bim_reconstruction',statement_timestamp())->>'enabled')::boolean,
  'Starter Business and Pro are closed');

select set_config(
  'request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
with admin_view as (
  select public.list_commercial_access_admin() payload
)
select pg_temp.bim_verify(
  (select count(*)=1 and bool_and(
      feature->>'mode'='closed'
      and (feature->>'available')::boolean
      and (feature->>'editable')::boolean
      and feature->'dependency_keys'='["plans_metres","plans_3d"]'::jsonb)
   from admin_view
   cross join lateral jsonb_array_elements(payload->'features') feature
   where feature->>'feature_key'='plan_bim_reconstruction')
  and (select count(*)=3 and bool_and(not (entry->>'enabled')::boolean)
       from admin_view
       cross join lateral jsonb_array_elements(payload->'matrix') entry
       where entry->>'feature_key'='plan_bim_reconstruction')
  and (select count(*)=3 and bool_and(not (offer.value ? 'Reconstruction BIM vérifiable'))
       from admin_view cross join lateral jsonb_each(payload->'offers') offer)
  and (select count(*)=1 and bool_and(
      feature->>'mode'='closed'
      and not (feature->>'available')::boolean
      and not (feature->>'editable')::boolean)
   from admin_view
   cross join lateral jsonb_array_elements(payload->'features') feature
   where feature->>'feature_key'='plan_bim_import'),
  'admin catalogue exposes one configurable BIM reconstruction row, three disabled offers and locked import');
reset role;

select pg_temp.bim_verify(
  not has_table_privilege('anon','private.bim_workspaces','select,insert,update,delete')
  and not has_table_privilege('authenticated','private.bim_workspaces','select,insert,update,delete')
  and not has_table_privilege('service_role','private.bim_workspaces','select,insert,update,delete')
  and not has_table_privilege('authenticated','private.bim_synthetic_source_allowlist','select,insert,update,delete')
  and not has_table_privilege('authenticated','private.bim_control_confirmations','select,insert,update,delete')
  and not has_function_privilege('anon',
    'private.bim_lock_sources_for_confirmation(uuid)','execute')
  and not has_function_privilege('authenticated',
    'private.bim_lock_sources_for_confirmation(uuid)','execute')
  and not has_function_privilege('service_role',
    'private.bim_lock_sources_for_confirmation(uuid)','execute')
  and not has_function_privilege('anon','public.get_bim_workspace(uuid)','execute')
  and not has_function_privilege('service_role','public.get_bim_workspace(uuid)','execute')
  and not has_function_privilege('anon',
    'public.confirm_bim_control_measurement(uuid,bigint,uuid[],integer,uuid)','execute')
  and not has_function_privilege('service_role',
    'public.confirm_bim_control_measurement(uuid,bigint,uuid[],integer,uuid)','execute')
  and has_function_privilege('authenticated','public.get_bim_workspace(uuid)','execute')
  and has_function_privilege('authenticated',
    'public.confirm_bim_control_measurement(uuid,bigint,uuid[],integer,uuid)','execute'),
  'least privilege RPC surface');

select pg_temp.bim_verify(
  (select count(*)=6 and bool_and(relrowsecurity)
   from pg_class relation join pg_namespace namespace on namespace.oid=relation.relnamespace
   where namespace.nspname='private' and relation.relname in (
     'bim_settings','bim_synthetic_source_allowlist','bim_workspaces',
     'bim_workspace_sources','bim_workspace_revisions','bim_control_confirmations'
   )),
  'RLS is enabled on every private BIM relation');

select pg_temp.bim_verify(
  (select ai_stopped and not provider_calls_allowed from private.vision_settings where id),
  'Vision provider stops are unchanged');

rollback;
