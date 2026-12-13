\set ON_ERROR_STOP on
begin;
\set admin '13700000-0000-4000-8000-000000000001'
\set starter '13700000-0000-4000-8000-000000000002'
\set other '13700000-0000-4000-8000-000000000003'
\set project '13700000-0000-4000-9000-000000000002'
create function pg_temp.check_guard(passed boolean,label text) returns text language plpgsql as $$
begin
  if passed is distinct from true then raise exception 'Échec %',label; end if;
  return 'OK V1.3.8 ' || label;
end $$;
create function pg_temp.expect_state(command text,expected text) returns boolean language plpgsql as $$
begin
  execute command;
  return false;
exception when others then
  if sqlstate<>expected then raise; end if;
  return true;
end $$;
create function pg_temp.apply_change(change jsonb) returns jsonb language sql as $$
  select public.apply_commercial_change_admin(change,public.preview_commercial_change_admin(change)->>'token',
    'Parcours synthétique V1.3.8, sans service externe');
$$;
create function pg_temp.as_actor(actor uuid) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
$$;
select pg_temp.check_guard(current_database() like 'devisia137_%_workspace' and inet_server_addr()='127.0.0.1'::inet,
 'Base locale dédiée');
select pg_temp.check_guard(not has_table_privilege('authenticated','public.ai_models','delete')
  and not has_column_privilege('authenticated','public.ai_models','availability','update')
  and not has_column_privilege('authenticated','public.ai_models','last_discovered_at','insert')
  and not has_column_privilege('authenticated','public.ai_models','api_key','select'), 'Catalogue protégé en base complète');
select pg_temp.check_guard(not has_table_privilege('authenticated','private.plan_scanner_heartbeats','select')
  and not has_table_privilege('service_role','private.plan_scanner_heartbeats','update')
  and not has_function_privilege('anon','public.get_plan_scanner_status()','execute'), 'État du scanner protégé');
set local role authenticated;
select pg_temp.as_actor(:'other');
select pg_temp.check_guard(pg_temp.expect_state('select public.get_plan_scanner_status()','42501')
  and pg_temp.expect_state('select public.admin_reconcile_stale_ai_reservation(gen_random_uuid(),''confirmed_not_dispatched'',''local/fixture'')','42501'),
  'Administrateur ordinaire sans rapprochement ni état technique');
select pg_temp.as_actor(:'admin');
select pg_temp.check_guard(pg_temp.expect_state('select public.admin_reconcile_stale_ai_reservation(gen_random_uuid(),''confirmed_not_dispatched'',''local/fixture'')','P0002'),
  'Signature du contrôle financier et refus si réservation absente');
select pg_temp.check_guard(not exists(select from public.get_plan_scanner_status()),'Aucun consommateur inventé');
select pg_temp.apply_change(jsonb_build_object('type','mode','feature_key',feature,'mode','beta')) is not null
  from unnest(array['workspace_search','workspace_favorites','workspace_shortcuts']) feature;
select pg_temp.apply_change(jsonb_build_object('type','override','organization_id',:'starter',
  'feature_keys',array['workspace_search','workspace_favorites','workspace_shortcuts'],'effect','allow',
  'expires_at',now()+interval '1 day')) is not null;
select pg_temp.as_actor(:'starter');
select pg_temp.check_guard(public.workspace_context(null)->'enabled' ?& array['workspace_search','workspace_favorites','workspace_shortcuts']
  and exists(select from public.search_workspace(:'starter','chantier')), 'Trois outils ouverts par un avantage temporaire et tracé');
select public.save_workspace(:'starter',:'project',true,null) is not null;
select pg_temp.as_actor(:'other');
select pg_temp.check_guard(not (public.workspace_context(null)->'enabled' ?| array['workspace_search','workspace_favorites','workspace_shortcuts']),
  'Aucun autre bénéficiaire');
select pg_temp.as_actor(:'admin');
select pg_temp.apply_change(jsonb_build_object('type','override','organization_id',:'starter',
  'feature_keys',array['workspace_search','workspace_favorites','workspace_shortcuts'],'effect','reset')) is not null;
select pg_temp.as_actor(:'starter');
select pg_temp.check_guard(public.workspace_context(null)->'favorites'='[]'::jsonb
  and pg_temp.expect_state(format('select public.search_workspace(%L,''chantier'')',:'starter'),'42501'),
  'Révocation effective à la lecture');
reset role;
select pg_temp.check_guard(exists(select from private.workspace_settings where user_id=:'starter'
  and favorites=array[:'project'::uuid]), 'Historique conservé après révocation');
rollback;
