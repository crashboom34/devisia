\set ON_ERROR_STOP on
-- Exclusively for the disposable database prepared by commercial-rehearse.py.
begin;
\set admin '13700000-0000-4000-8000-000000000001'
\set actor '13700000-0000-4000-8000-000000000002'
\set outsider '13700000-0000-4000-8000-000000000005'
\set admin_project '13800000-0000-4000-9000-000000000001'
\set first_project '13800000-0000-4000-9000-000000000002'
\set second_project '13800000-0000-4000-9000-000000000003'
\set refused_project '13800000-0000-4000-9000-000000000004'
\set foreign_project '13800000-0000-4000-9000-000000000005'
create function pg_temp.project_check(ok boolean, label text) returns text language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'Échec %',label; end if;
  return 'OK V1.3.8 ' || label;
end $$;
create function pg_temp.project_denied(command text) returns boolean language plpgsql as $$
begin
  execute command;
  return false;
exception
  when check_violation or insufficient_privilege or object_not_in_prerequisite_state then return true;
end $$;
select pg_temp.project_check(current_database() like 'devisia137_%_workspace'
  and inet_server_addr()='127.0.0.1'::inet, 'Quota projet sur base locale jetable');
select pg_temp.project_check(
  not has_table_privilege('authenticated','private.workspace_project_limit_periods','select,insert,update,delete')
  and (select relrowsecurity from pg_class where oid='private.workspace_project_limit_periods'::regclass)
  and not has_function_privilege('authenticated','private.workspace_project_limit(uuid,timestamptz,integer)','execute')
  and not has_function_privilege('authenticated','private.admit_workspace_projects()','execute')
  and not has_function_privilege('authenticated','private.enforce_workspace_project_limit()','execute'),
  'Oracle et état mensuel privés');
select count(*) as state_before from private.workspace_project_limit_periods
where actor_id in (:'admin',:'actor',:'outsider') \gset

select t.max_projects_per_month as starter_limit
from public.subscription_tiers t where t.name='starter' \gset
select pg_temp.project_check(:'starter_limit'::integer >= 3, 'Plafond Starter exploitable');
update public.user_subscriptions subscription
set projects_used_this_period = :'starter_limit'::integer - 2
from public.subscription_tiers tier
where subscription.user_id=:'actor' and subscription.status='active'
  and subscription.tier_id=tier.id and tier.name='starter';
select md5(jsonb_build_object(
  'slots',(select coalesce(jsonb_agg(to_jsonb(slot) order by slot.id),'[]'::jsonb) from private.monthly_estimate_slots slot),
  'estimates',(select coalesce(jsonb_agg(to_jsonb(estimate) order by estimate.id),'[]'::jsonb) from public.estimates estimate),
  'reservations',(select coalesce(jsonb_agg(to_jsonb(reservation) order by reservation.id),'[]'::jsonb) from public.ai_budget_reservations reservation)
)::text) as ai_before \gset

set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',:'outsider','role','authenticated')::text,true);
select pg_temp.project_check(
  (public.check_project_limit(:'actor')->>'error')='Unauthorized',
  'Lecture du quota d’un autre acteur refusée');
select pg_temp.project_check(pg_temp.project_denied(format(
  'insert into public.projects(id,user_id,organization_id,title) values(%L,%L,%L,''Étranger'')',
  :'foreign_project',:'actor',:'actor')), 'Insertion au nom d’un autre acteur refusée');

select set_config('request.jwt.claims',jsonb_build_object('sub',:'admin','role','authenticated')::text,true);
select pg_temp.project_check(
  (public.check_project_limit(:'admin')->>'limit')::integer=-1
  and not (public.check_project_limit(:'admin')->>'has_reached_limit')::boolean,
  'Administrateur sans simulation illimité');
insert into public.projects(id,user_id,organization_id,title,created_at)
values(:'admin_project',:'admin',:'admin','Horodatage serveur','2000-01-01 00:00:00+00');
select pg_temp.project_check((select created_at > now()-interval '1 minute'
  from public.projects where id=:'admin_project'), 'Horodatage imposé à l’insertion');
select pg_temp.project_check(pg_temp.project_denied(format(
  'update public.projects set created_at=''2000-01-01 00:00:00+00'' where id=%L',:'admin_project')),
  'Horodatage immuable pour le rôle authentifié');

select set_config('request.jwt.claims',jsonb_build_object('sub',:'actor','role','authenticated')::text,true);
select pg_temp.project_check(
  (public.check_project_limit(:'actor')->>'used')::integer=:'starter_limit'::integer-2,
  'Compteur historique conservé comme plancher');
insert into public.projects(id,user_id,organization_id,title,created_at)
values(:'first_project',:'actor',:'actor','Admission avant borne','1999-01-01 00:00:00+00');
select pg_temp.project_check(
  (public.check_project_limit(:'actor')->>'used')::integer=:'starter_limit'::integer-1
  and (select created_at > now()-interval '1 minute' from public.projects where id=:'first_project'),
  'Admission comptée et antidatage neutralisé');

insert into public.projects(id,user_id,organization_id,title)
values(:'first_project',:'actor',:'actor','Tentative déjà enregistrée')
on conflict(id) do nothing;
select pg_temp.project_check(
  (public.check_project_limit(:'actor')->>'used')::integer=:'starter_limit'::integer-1,
  'Un conflit sans insertion ne consomme aucune place');

select pg_temp.project_check(pg_temp.project_denied(format(
  'insert into public.projects(id,user_id,organization_id,title) values
   (%L,%L,%L,''Première ligne''),(%L,%L,%L,''Seconde ligne'')',
  :'second_project',:'actor',:'actor',:'refused_project',:'actor',:'actor')),
  'Insertion multiple atomique à la borne');
select pg_temp.project_check(
  not exists(select from public.projects where id in (:'second_project',:'refused_project'))
  and (public.check_project_limit(:'actor')->>'used')::integer=:'starter_limit'::integer-1,
  'Aucune ligne ni admission partielle après refus');

insert into public.projects(id,user_id,organization_id,title)
values(:'second_project',:'actor',:'actor','Dernière admission');
select pg_temp.project_check(
  (public.check_project_limit(:'actor')->>'used')::integer=:'starter_limit'::integer
  and (public.check_project_limit(:'actor')->>'remaining')::integer=0
  and (public.check_project_limit(:'actor')->>'has_reached_limit')::boolean,
  'Borne mensuelle atteinte exactement');
select pg_temp.project_check(pg_temp.project_denied(format(
  'insert into public.projects(id,user_id,organization_id,title) values(%L,%L,%L,''Dépassement'')',
  :'refused_project',:'actor',:'actor')), 'Dépassement refusé côté serveur');
reset role;

select pg_temp.project_check(
  (select projects_used_this_period=:'starter_limit'::integer-2
   from public.user_subscriptions where user_id=:'actor' and status='active')
  and :'ai_before'=md5(jsonb_build_object(
    'slots',(select coalesce(jsonb_agg(to_jsonb(slot) order by slot.id),'[]'::jsonb) from private.monthly_estimate_slots slot),
    'estimates',(select coalesce(jsonb_agg(to_jsonb(estimate) order by estimate.id),'[]'::jsonb) from public.estimates estimate),
    'reservations',(select coalesce(jsonb_agg(to_jsonb(reservation) order by reservation.id),'[]'::jsonb) from public.ai_budget_reservations reservation)
  )::text), 'Aucun compteur abonnement, devis ou budget IA modifié');
rollback;

select (count(*)=:'state_before'::bigint and not exists(
  select from public.projects where id in (
    :'admin_project',:'first_project',:'second_project',:'refused_project',:'foreign_project'
  )
)) as workspace_project_rollback_ok
from private.workspace_project_limit_periods
where actor_id in (:'admin',:'actor',:'outsider') \gset
\if :workspace_project_rollback_ok
\echo 'OK V1.3.8 Repli transactionnel intégral du test de quota projet'
\else
\quit 1
\endif
