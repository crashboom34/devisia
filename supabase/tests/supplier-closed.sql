\set ON_ERROR_STOP on
/* Fresh migration: feature and private switches must fail closed. */
begin;
create function pg_temp.supplier_verify(ok boolean,label text) returns text language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'Supplier closed test failed: %',label; end if;
  return 'OK supplier closed '||label;
end;
$$;
do $$
declare catalogue jsonb;
begin
  if current_database() !~ '^devisia137_sup17_study_[a-z0-9_]+$'
     or inet_server_addr()<>'127.0.0.1'::inet
     or current_setting('server_version_num')::integer not between 170000 and 179999 then
    raise exception 'Supplier closed test requires a disposable local PostgreSQL 17 database';
  end if;
  if not exists(select from private.beta_features where feature_key='supplier_analysis'
       and mode='closed' and available and editable and not base_access
       and parent_feature_key='tce_costing')
     or exists(select from public.feature_entitlements entitlement
       where entitlement.feature_key='supplier_analysis' and entitlement.enabled)
     or exists(select from public.subscription_tiers tier
       where private.commercial_tier_feature_enabled(tier.id,'supplier_analysis')) then
    raise exception 'Supplier feature is not closed for all offers';
  end if;
  if not exists(select from private.supplier_settings where id and not read_enabled and not write_enabled)
     or exists(select from private.supplier_workspaces)
     or exists(select from private.supplier_sources)
     or exists(select from private.supplier_approvals) then
    raise exception 'Supplier private state is not pristine';
  end if;
  if exists(select from pg_class relation join pg_namespace namespace on namespace.oid=relation.relnamespace
      where namespace.nspname='private' and relation.relname like 'supplier_%'
        and relation.relkind='r' and not relation.relrowsecurity)
     or exists(select from unnest(array['anon','authenticated','service_role']) role_name,
       pg_class relation join pg_namespace namespace on namespace.oid=relation.relnamespace
       where namespace.nspname='private' and relation.relname like 'supplier_%'
         and relation.relkind='r'
         and has_table_privilege(role_name,format('private.%I',relation.relname),'SELECT,INSERT,UPDATE,DELETE')) then
    raise exception 'Supplier RLS or table privileges are too broad';
  end if;
  if has_function_privilege('anon','public.get_supplier_workspace(uuid)','EXECUTE')
     or has_function_privilege('anon','public.approve_supplier_document(uuid,integer,text,uuid,text,integer,integer,uuid)','EXECUTE')
     or has_function_privilege('authenticated','private.supplier_source_fingerprint(uuid)','EXECUTE')
     or not has_function_privilege('authenticated','public.get_supplier_workspace(uuid)','EXECUTE')
     or not has_function_privilege('authenticated','public.approve_supplier_document(uuid,integer,text,uuid,text,integer,integer,uuid)','EXECUTE') then
    raise exception 'Supplier RPC privileges are incorrect';
  end if;
  if (select count(*) from private.beta_features where feature_key='supplier_analysis')<>1
     or not exists(select from private.beta_features where feature_key='plan_bim_import'
       and mode='closed' and not available and not editable)
     or exists(select from private.beta_features where feature_key='plan_bim_export') then
    raise exception 'Existing BIM exchange gates changed';
  end if;
end;
$$;

select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
with admin_view as (select public.list_commercial_access_admin() payload)
select pg_temp.supplier_verify(
  (select count(*)=1 and bool_and(feature->>'mode'='closed'
      and (feature->>'available')::boolean and (feature->>'editable')::boolean
      and feature->'dependency_keys'='["tce_costing"]'::jsonb)
   from admin_view cross join lateral jsonb_array_elements(payload->'features') feature
   where feature->>'feature_key'='supplier_analysis')
  and (select count(*)=3 and bool_and(not (entry->>'enabled')::boolean)
    from admin_view cross join lateral jsonb_array_elements(payload->'matrix') entry
    where entry->>'feature_key'='supplier_analysis')
  and (select count(*)=3 and bool_and(not (offer.value ? 'Analyse fournisseurs contrôlée'))
    from admin_view cross join lateral jsonb_each(payload->'offers') offer),
  'admin catalogue exposes one configurable row and three disabled offers');
reset role;

\echo OK supplier closed feature, offers, RLS and RPC surface
rollback;
