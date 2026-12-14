\set ON_ERROR_STOP on
/* Fresh migration: feature, switches and private state must fail closed. */
begin;
create function pg_temp.library_verify(ok boolean,label text) returns text language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'Library closed test failed: %',label; end if;
  return 'OK library closed '||label;
end;
$$;
do $$
begin
  if current_database() !~ '^devisia137_lib18_study_[a-z0-9_]+$'
     or inet_server_addr()<>'127.0.0.1'::inet
     or current_setting('server_version_num')::integer not between 170000 and 179999 then
    raise exception 'Library closed test requires a disposable local PostgreSQL 17 database';
  end if;
  if not exists(select from private.beta_features where feature_key='work_library'
       and mode='closed' and available and editable and not base_access
       and parent_feature_key is null and secondary_parent_feature_key is null)
     or exists(select from public.feature_entitlements entitlement
       where entitlement.feature_key='work_library' and entitlement.enabled)
     or exists(select from public.subscription_tiers tier
       where private.commercial_tier_feature_enabled(tier.id,'work_library')) then
    raise exception 'Library feature is not independent and closed for all offers';
  end if;
  if not exists(select from private.work_library_settings where id and not read_enabled and not write_enabled)
     or (select count(*) from private.work_library_common_models)<>1
     or not exists(select from private.work_library_common_models where model_key='EL-01@1'
       and mechanism_cents=480 and minutes=15 and hourly_cents=4600 and sale_cents=2500
       and price_date=date '2026-01-15' and source='Fiche commune EL-01 v1')
     or exists(select from private.work_library_organization_states)
     or exists(select from private.work_library_workspaces)
     or exists(select from private.work_library_versions)
     or exists(select from private.work_library_applications)
     or exists(select from private.work_library_requests) then
    raise exception 'Library private state is not pristine';
  end if;
  if exists(select from pg_class relation join pg_namespace namespace on namespace.oid=relation.relnamespace
      where namespace.nspname='private' and relation.relname like 'work_library_%'
        and relation.relkind='r' and not relation.relrowsecurity)
     or exists(select from unnest(array['anon','authenticated','service_role']) role_name,
       pg_class relation join pg_namespace namespace on namespace.oid=relation.relnamespace
       where namespace.nspname='private' and relation.relname like 'work_library_%'
         and relation.relkind='r'
         and has_table_privilege(role_name,format('private.%I',relation.relname),'SELECT,INSERT,UPDATE,DELETE')) then
    raise exception 'Library RLS or table privileges are too broad';
  end if;
  if has_function_privilege('anon','public.get_work_library(uuid)','EXECUTE')
     or has_function_privilege('anon','public.record_work_library(uuid,integer,text,text,jsonb,integer,text,uuid)','EXECUTE')
     or has_function_privilege('authenticated','private.work_library_fingerprint(uuid)','EXECUTE')
     or not has_function_privilege('authenticated','public.get_work_library(uuid)','EXECUTE')
     or not has_function_privilege('authenticated','public.record_work_library(uuid,integer,text,text,jsonb,integer,text,uuid)','EXECUTE') then
    raise exception 'Library RPC privileges are incorrect';
  end if;
end;
$$;

select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
with admin_view as (select public.list_commercial_access_admin() payload)
select pg_temp.library_verify(
  (select count(*)=1 and bool_and(feature->>'mode'='closed'
      and (feature->>'available')::boolean and (feature->>'editable')::boolean
      and feature->'dependency_keys'='[]'::jsonb)
   from admin_view cross join lateral jsonb_array_elements(payload->'features') feature
   where feature->>'feature_key'='work_library')
  and (select count(*)=3 and bool_and(not (entry->>'enabled')::boolean)
    from admin_view cross join lateral jsonb_array_elements(payload->'matrix') entry
    where entry->>'feature_key'='work_library')
  and (select count(*)=3 and bool_and(not (offer.value ? 'Bibliothèque d''ouvrages contrôlée'))
    from admin_view cross join lateral jsonb_each(payload->'offers') offer),
  'admin catalogue exposes one independent configurable row and three disabled offers');
reset role;

\echo OK library closed feature, offers, RLS and RPC surface
rollback;
