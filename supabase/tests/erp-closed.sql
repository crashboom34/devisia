\set ON_ERROR_STOP on
/* Fresh migration must be closed, private and empty. */
begin;
do $$ begin
  if current_database() !~ '^devisia137_erp20_study_[a-z0-9_]+$'
     or inet_server_addr()<>'127.0.0.1'::inet
     or current_setting('server_version_num')::integer not between 170000 and 179999 then
    raise exception 'ERP closed test requires disposable local PG17';
  end if;
  if (select count(*) from private.beta_features where feature_key in ('erp_site','central_btp_simulation')
      and mode='closed' and available and editable and not base_access)<>2
     or exists(select from public.feature_entitlements where feature_key in ('erp_site','central_btp_simulation') and enabled)
     or exists(select from public.subscription_tiers t where private.commercial_tier_feature_enabled(t.id,'erp_site')
       or private.commercial_tier_feature_enabled(t.id,'central_btp_simulation'))
     or not exists(select from private.erp_settings where id and not read_enabled and not write_enabled
       and not plan_enabled and not time_enabled and not stock_enabled and not review_enabled and not central_enabled)
     or exists(select from private.erp_workspaces) or exists(select from private.erp_events)
     or exists(select from private.erp_stock_states) then raise exception 'ERP not pristine and closed'; end if;
  if exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='private' and c.relname like 'erp_%' and c.relkind='r' and not c.relrowsecurity)
     or exists(select from unnest(array['anon','authenticated','service_role']) r,
       pg_class c join pg_namespace n on n.oid=c.relnamespace
       where n.nspname='private' and c.relname like 'erp_%' and c.relkind='r'
         and has_table_privilege(r,format('private.%I',c.relname),'SELECT,INSERT,UPDATE,DELETE')) then
    raise exception 'ERP private ACL/RLS broad'; end if;
  if has_function_privilege('anon','public.get_erp_workspace(uuid)','EXECUTE')
     or has_function_privilege('anon','public.record_erp_event(uuid,integer,text,text,jsonb,uuid)','EXECUTE')
     or not has_function_privilege('authenticated','public.get_erp_workspace(uuid)','EXECUTE')
     or not has_function_privilege('authenticated','public.record_erp_event(uuid,integer,text,text,jsonb,uuid)','EXECUTE')
     or has_function_privilege('authenticated','private.erp_source_fingerprint(uuid)','EXECUTE')
     or exists(select from unnest(array['anon','authenticated','service_role']) r
       where has_function_privilege(r,'private.erp_checked_context(uuid,boolean)','EXECUTE')) then
    raise exception 'ERP RPC privileges invalid'; end if;
end $$;

select set_config('request.jwt.claims','{"sub":"13700000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
do $$ declare payload jsonb; begin
  payload:=public.list_commercial_access_admin();
  if (select count(*) from jsonb_array_elements(payload->'features') f
      where f->>'feature_key' in ('erp_site','central_btp_simulation') and f->>'mode'='closed')<>2
     or (select count(*) from jsonb_array_elements(payload->'matrix') m
      where m->>'feature_key' in ('erp_site','central_btp_simulation') and not (m->>'enabled')::boolean)<>6 then
    raise exception 'ERP commercial catalogue not closed for three offers'; end if;
end $$;
reset role;
rollback;
