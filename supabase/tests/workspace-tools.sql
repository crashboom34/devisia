\set ON_ERROR_STOP on
-- Exclusively for the disposable database prepared by commercial-rehearse.py.
begin;
\set actor '13700000-0000-4000-8000-000000000002'
\set outsider '13700000-0000-4000-8000-000000000003'
\set project '13700000-0000-4000-9000-000000000002'
\set foreign_project '13700000-0000-4000-9000-000000000003'
create function pg_temp.verify(ok boolean, label text) returns text language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'Échec %',label; end if;
  return 'OK ' || label;
end $$;
create function pg_temp.denied(command text) returns boolean language plpgsql as $$
begin
  execute command;
  return false;
exception when insufficient_privilege or invalid_parameter_value then return true;
end $$;
select pg_temp.verify(current_database() like 'devisia137_%' and inet_server_addr()='127.0.0.1'::inet,
  'PostgreSQL local jetable');
select pg_temp.verify((select count(*)=3 and bool_and(mode='closed' and editable and available)
  from private.beta_features where feature_key in ('workspace_search','workspace_favorites','workspace_shortcuts')), 'Trois outils fermés');
select pg_temp.verify(not has_table_privilege('authenticated','private.workspace_settings','select,update')
  and not has_function_privilege('anon','public.workspace_context(uuid)','execute')
  and not has_function_privilege('anon','public.search_workspace(uuid,text)','execute')
  and not has_function_privilege('anon','public.save_workspace(uuid,uuid,boolean,text[])','execute'), 'Aucun accès anonyme ou direct');
insert into public.clients(user_id,organization_id,name) values (:'actor',:'actor','École élémentaire');
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',:'actor','role','authenticated')::text,true);
select pg_temp.verify((public.workspace_context(null)->>'organization_id')::uuid=:'actor' and
  not (public.workspace_context(null)->'enabled' ? 'workspace_search'), 'Entreprise courante et refus par défaut');
select pg_temp.verify(pg_temp.denied(format('select public.search_workspace(%L,%L)',:'actor','Chantier')), 'Recherche fermée');
select pg_temp.verify(pg_temp.denied(format('select public.save_workspace(%L,%L,true,null)',:'actor',:'project')), 'Favori fermé');
reset role;
update private.beta_features set mode='commercial' where feature_key like 'workspace\_%';
insert into public.feature_entitlements(tier_id,feature_key,enabled)
select t.id, f.feature_key,true from public.subscription_tiers t cross join private.beta_features f
where t.name='starter' and f.feature_key like 'workspace\_%';
set local role authenticated;
select pg_temp.verify(pg_temp.denied(format('select public.workspace_context(%L)',:'outsider')) and
  pg_temp.denied(format('select public.search_workspace(%L,%L)',:'outsider','Chantier')), 'Autre entreprise interdite');
select pg_temp.verify((select count(*)=1 and bool_and(id=:'project') from public.search_workspace(:'actor','Chantier') where kind='project'), 'Aucun résultat étranger');
select pg_temp.verify((select count(*)=1 from public.search_workspace(:'actor','ecole') where kind='client'), 'Client sans accent');
select pg_temp.verify((select count(*)=0 from public.search_workspace(:'actor','%_')), 'Caractères littéraux');
select pg_temp.verify(pg_temp.denied(format('select public.search_workspace(%L,%L)',:'actor',repeat('x',81))), 'Recherche bornée');
select pg_temp.verify(pg_temp.denied(format('select public.save_workspace(%L,%L,true,null)',:'actor',:'foreign_project')), 'Favori étranger refusé');
select public.save_workspace(:'actor',:'project',true,null) is not null;
select public.save_workspace(:'actor',:'project',true,null) is not null;
select public.save_workspace(:'actor',null,null,array['quotes','jobs']) is not null;
select pg_temp.verify(public.workspace_context(null)->'favorites'=jsonb_build_array(:'project'::text)
  and public.workspace_context(null)->'shortcuts'='["quotes","jobs"]'::jsonb, 'Favori idempotent et ordre conservé');
select pg_temp.verify(pg_temp.denied(format('select public.save_workspace(%L,null,null,array[''admin''])',:'actor'))
  and pg_temp.denied(format('select public.save_workspace(%L,null,null,array[''jobs'',''jobs''])',:'actor')), 'Liste fermée et sans doublon');
select set_config('request.jwt.claims',jsonb_build_object('sub','13700000-0000-4000-8000-000000000005','role','authenticated')::text,true);
select pg_temp.verify(public.workspace_context(:'actor')->'favorites'='[]'::jsonb and
  (select count(*)=0 from public.search_workspace(:'actor','Chantier') where kind='project'), 'Préférences et dossiers personnels cloisonnés');
select set_config('request.jwt.claims',jsonb_build_object('sub',:'actor','role','authenticated')::text,true);
reset role;
-- Occupied slots whose documents are no longer visible must not saturate the limit.
update private.workspace_settings set favorites=array(select gen_random_uuid() from generate_series(1,40)) where user_id=:'actor';
set local role authenticated;
select pg_temp.verify(public.save_workspace(:'actor',:'project',true,null)->'favorites'=jsonb_build_array(:'project'::text),
 'Les favoris inaccessibles ne bloquent pas les quarante emplacements');
reset role;
update private.beta_features set mode='closed' where feature_key like 'workspace\_%';
set local role authenticated;
select pg_temp.verify(public.workspace_context(null)->'favorites'='[]'::jsonb
  and public.workspace_context(null)->'shortcuts'='[]'::jsonb
  and pg_temp.denied(format('select public.save_workspace(%L,null,null,array[''quotes''])',:'actor')), 'Suspension immédiate');
reset role;
select pg_temp.verify((select favorites=array[:'project'::uuid] and shortcuts=array['quotes','jobs']
  from private.workspace_settings where user_id=:'actor'), 'Conservation après fermeture');
-- Rehearsal always rolls back all temporary fixture changes.
rollback;
