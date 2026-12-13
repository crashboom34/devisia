\set ON_ERROR_STOP on
\set admin '13700000-0000-4000-8000-000000000001'
\set starter '13700000-0000-4000-8000-000000000002'
\set business '13700000-0000-4000-8000-000000000003'
\set pro '13700000-0000-4000-8000-000000000004'
\set starter_project '13700000-0000-4000-9000-000000000002'
\set business_project '13700000-0000-4000-9000-000000000003'
\set accepted '13700000-0000-4000-a000-000000000002'

set timezone = 'UTC';
set statement_timeout = '30s';

create function pg_temp.assert_case(passed boolean, label text) returns text language plpgsql as $$
begin
  if passed is distinct from true then
    raise exception 'Échec : %', label;
  end if;
  return 'OK ' || label;
end;
$$;

create function pg_temp.assume(actor uuid, claim_role text default 'authenticated') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'role', claim_role)::text, false);
$$;

create function pg_temp.expect_state(command text, expected text) returns boolean language plpgsql as $$
begin
  execute command;
  return false;
exception when others then
  if sqlstate <> expected then
    raise;
  end if;
  return true;
end;
$$;

create function pg_temp.apply_change(change jsonb, reason text) returns jsonb language sql as $$
  select public.apply_commercial_change_admin(change, public.preview_commercial_change_admin(change)->>'token', reason);
$$;

create function pg_temp.change_mode(feature text, mode_name text) returns jsonb language sql as $$
  select pg_temp.apply_change(jsonb_build_object('type','mode','feature_key',feature,'mode',mode_name),'Témoin mode commercial');
$$;

create function pg_temp.change_override(organization uuid, features text[], effect_name text, ends timestamptz default null)
returns jsonb language sql as $$
  select pg_temp.apply_change(jsonb_strip_nulls(jsonb_build_object('type','override','organization_id',organization,
    'feature_keys',features,'effect',effect_name,'expires_at',ends)), 'Témoin droit individuel');
$$;

create function pg_temp.campaign(label text, features text[], decision text, organizations uuid[], tiers text[], cohort text,
  starts timestamptz default null, ends timestamptz default null) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('type','campaign','name',label,'feature_keys',features,'action',decision,
    'organization_ids',organizations,'tiers',tiers,'target_mode',cohort,'starts_at', starts, 'expires_at',ends));
$$;

create function pg_temp.revoke_campaign(campaign_id uuid) returns jsonb language sql as $$
  select pg_temp.apply_change(jsonb_build_object('type','campaign_revoke','id',campaign_id),'Témoin révocation anticipée');
$$;

select md5(to_jsonb(e)::text) as original_estimate from public.estimates e where id=:'accepted' \gset
select md5(string_agg(to_jsonb(t)::text, '' order by t.name)) as original_tiers from public.subscription_tiers t \gset
select md5(string_agg(to_jsonb(b)::text, '' order by b.id)) as original_budget from public.ai_budget_limits b \gset

select pg_temp.assume(:'admin');
set role authenticated;
select pg_temp.change_mode('plans_metres', 'commercial') is not null;
select pg_temp.change_mode('plans_3d', 'commercial') is not null;
select pg_temp.apply_change('{"type":"matrix","grandfather":true,"entries":[
  {"feature_key":"plans_metres","tier":"business","enabled":true},
  {"feature_key":"plans_3d","tier":"business","enabled":true}]}', 'Témoin droit Business') is not null;
reset role;
update private.plan_measurement_settings set enabled = true where id;

select pg_temp.assume(:'starter');
set role authenticated;
select pg_temp.assert_case(not public.get_organization_feature_access(:'starter_project', 'plans_metres')
  and not public.get_organization_feature_access(:'starter_project', 'plans_3d'), '01 Starter sans avantage');
reset role;

select pg_temp.assume(:'admin');
set role authenticated;
select statement_timestamp() as begins, statement_timestamp() + interval '7 days' as ends \gset
select pg_temp.campaign('Semaine Starter', array['plans_metres','plans_3d'], 'allow', array[:'starter'::uuid], array[]::text[],
  'snapshot', :'begins', :'ends') as week_change \gset
select pg_temp.assert_case((public.preview_commercial_change_admin(:'week_change')->>'organization_count')::integer = 1,
  '02a Confirmation : une entreprise ciblée');
select pg_temp.apply_change(:'week_change', 'Sept jours de Plans et de 3D') is not null;

select pg_temp.assume(:'starter');
select pg_temp.assert_case(public.get_organization_feature_access(:'starter_project', 'plans_metres')
  and public.get_organization_feature_access(:'starter_project', 'plans_3d')
  and (public.get_plan_measurement_capability(:'starter_project')->>'volume_view')::boolean
  and public.get_my_commercial_access() @> '{"tier":"starter","features":[{"feature_key":"plans_metres","enabled":true}]}',
  '02b Plans et 3D autorisés sur les vraies RPC');
reset role;
select pg_temp.assert_case((private.commercial_feature_decision(:'starter','plans_metres', :'begins')->>'enabled')::boolean
  and (private.commercial_feature_decision(:'starter','plans_3d', :'ends'::timestamptz - interval '1 microsecond')->>'enabled')::boolean
  and not (private.commercial_feature_decision(:'starter','plans_metres', :'ends')->>'enabled')::boolean
  and not (private.commercial_feature_decision(:'starter','plans_3d', :'ends')->>'enabled')::boolean, '03a Expiration UTC à la borne exacte, horloge contrôlée');
select id as week_id from private.commercial_campaigns where name='Semaine Starter' \gset

select pg_temp.assume(:'admin');
set role authenticated;
select pg_temp.revoke_campaign(:'week_id') is not null;
select pg_temp.campaign('Fenêtre brève', array['plans_metres'], 'allow', array[:'starter'::uuid], array[]::text[],
  'snapshot', null, clock_timestamp() + interval '4 seconds') as short_change \gset
select pg_temp.apply_change(:'short_change', 'Vérifier le refus serveur après échéance') is not null;
select pg_temp.assume(:'starter');
select pg_temp.assert_case(public.get_organization_feature_access(:'starter_project', 'plans_metres'), '03b Serveur actif avant échéance');
select pg_sleep(4.05);
select pg_temp.assert_case(not public.get_organization_feature_access(:'starter_project', 'plans_metres')
  and pg_temp.expect_state(format('select public.create_plan_document_version(%L,%L,%L,%L,1200,null)',
    :'starter_project', 'synthetique.pdf', 'application/pdf', 'floor_plan'), '55000'), '03c Admission serveur refusée après échéance, sans job');

select pg_temp.assume(:'admin');
select pg_temp.change_override(:'starter', array['plans_metres','plans_3d'], 'allow') is not null;
reset role;
select pg_temp.assert_case((private.commercial_feature_decision(:'starter','plans_3d',now()+interval '100 years')->>'enabled')::boolean,
  '04 Autorisation individuelle permanente sans échéance');

select pg_temp.assume(:'admin');
set role authenticated;
select pg_temp.change_override(:'business', array['plans_3d'], 'deny') is not null;
select pg_temp.assume(:'business');
select pg_temp.assert_case(public.get_organization_feature_access(:'business_project','plans_metres')
  and not public.get_organization_feature_access(:'business_project','plans_3d'), '05 Refus individuel prioritaire sur le droit Business');
select pg_temp.assume(:'admin');
select pg_temp.change_override(:'business', array['plans_3d'], 'reset') is not null;
select pg_temp.change_override(:'starter', array['plans_metres','plans_3d'], 'reset') is not null;
select pg_temp.apply_change(pg_temp.campaign('Cohorte ciblée', array['plans_metres'], 'allow',
  array[:'starter'::uuid, :'pro'::uuid], array[]::text[], 'snapshot'), 'Deux entreprises désignées') is not null;
reset role;
select id as cohort_id from private.commercial_campaigns where name='Cohorte ciblée' \gset
select pg_temp.assert_case((private.commercial_feature_decision(:'starter','plans_metres',now())->>'enabled')::boolean
  and (private.commercial_feature_decision(:'pro','plans_metres',now())->>'enabled')::boolean, '06 Promotion collective à entreprises sélectionnées');

select pg_temp.assume(:'admin');
set role authenticated;
select pg_temp.revoke_campaign(:'cohort_id') is not null;
select pg_temp.apply_change(pg_temp.campaign('Cohorte dynamique Starter', array['plans_metres'], 'allow', array[]::uuid[],
  array['starter'], 'dynamic'), 'Cohorte recalculée par offre') is not null;
select pg_temp.apply_change(pg_temp.campaign('Cohorte figée Starter', array['plans_metres','plans_3d'], 'allow', array[]::uuid[],
  array['starter'], 'snapshot'), 'Cohorte initiale conservée') is not null;
reset role;
select id as dynamic_id from private.commercial_campaigns where name='Cohorte dynamique Starter' \gset
select id as snapshot_id from private.commercial_campaigns where name='Cohorte figée Starter' \gset
update public.user_subscriptions set tier_id=(select id from public.subscription_tiers where name='pro')
where user_id=:'starter' and status='active';
update public.user_subscriptions set tier_id=(select id from public.subscription_tiers where name='starter')
where user_id=:'pro' and status='active';
select pg_temp.assert_case((private.commercial_feature_decision(:'starter','plans_3d',now())->>'enabled')::boolean
  and (private.commercial_feature_decision(:'pro','plans_metres',now())->>'enabled')::boolean
  and not (private.commercial_feature_decision(:'pro','plans_3d',now())->>'enabled')::boolean,
  '07 Changement d’offre : cohorte figée conservée et nouvelle entrée dynamique');
update public.user_subscriptions set tier_id=(select id from public.subscription_tiers where name='starter')
where user_id=:'starter' and status='active';
update public.user_subscriptions set tier_id=(select id from public.subscription_tiers where name='pro')
where user_id=:'pro' and status='active';

select pg_temp.assume(:'admin');
set role authenticated;
select pg_temp.apply_change(pg_temp.campaign('Suspension collective', array['plans_metres'], 'deny', array[]::uuid[],
  array['starter'], 'dynamic'), 'Vérifier la priorité sur avantages concurrents') is not null;
select pg_temp.assume(:'starter');
select pg_temp.assert_case(not public.get_organization_feature_access(:'starter_project','plans_metres'), '08a Suspension collective avant promotion collective');
select pg_temp.assume(:'admin');
select pg_temp.change_override(:'starter', array['plans_metres'], 'allow') is not null;
select pg_temp.assume(:'starter');
select pg_temp.assert_case(public.get_organization_feature_access(:'starter_project','plans_metres'), '08b Droit individuel prioritaire sur suspension collective');
reset role;
select id as deny_id from private.commercial_campaigns where name='Suspension collective' \gset

select pg_temp.assume(:'admin');
set role authenticated;
select pg_temp.change_override(:'starter', array['plans_metres'], 'reset') is not null;
select pg_temp.revoke_campaign(:'deny_id') is not null;
select pg_temp.revoke_campaign(:'dynamic_id') is not null;
select pg_temp.revoke_campaign(:'snapshot_id') is not null;
select pg_temp.assume(:'starter');
select pg_temp.assert_case(not public.get_organization_feature_access(:'starter_project','plans_metres'), '09 Révocation anticipée effective immédiatement');

select pg_temp.assume(:'admin');
select pg_temp.change_override(:'starter', array['plans_metres','plans_3d'], 'allow') is not null;
select pg_temp.change_mode('plans_metres','closed') is not null;
select pg_temp.assume(:'starter');
select pg_temp.assert_case(not public.get_organization_feature_access(:'starter_project','plans_metres')
  and not public.get_organization_feature_access(:'starter_project','plans_3d'), '10a Arrêt global prioritaire sur droits individuels et sur la 3D dépendante');
select pg_temp.assert_case(not public.get_organization_feature_access(:'business_project','plans_metres')
  and not exists(select 1 from public.projects where id=:'business_project')
  and not exists(select 1 from public.organizations where id=:'business')
  and pg_temp.expect_state('select * from private.commercial_campaigns', '42501')
  and pg_temp.expect_state(format('select public.get_commercial_organization_admin(%L)', :'business'), '42501'),
  '11 Isolation multi-entreprises des RPC, tables privées et RLS');
select pg_temp.assert_case((select md5(to_jsonb(e)::text) from public.estimates e where id=:'accepted')=:'original_estimate',
  '12 Devis accepté encore lisible après expiration et arrêt complet, empreinte identique');
reset role;

select pg_temp.assert_case((select md5(string_agg(to_jsonb(t)::text,'' order by t.name)) from public.subscription_tiers t)=:'original_tiers'
  and (select md5(string_agg(to_jsonb(b)::text,'' order by b.id)) from public.ai_budget_limits b)=:'original_budget'
  and (select name from public.user_subscriptions s join public.subscription_tiers t on t.id=s.tier_id
       where s.user_id=:'starter' and s.status='active')='starter',
  '13a Avantages sans changement de tarif, groupe IA, plafond budgétaire ou offre souscrite');

select pg_temp.assume(:'business');
set role authenticated;
select pg_temp.assert_case(pg_temp.expect_state('select public.list_commercial_access_admin()', '42501')
  and pg_temp.expect_state('select public.preview_commercial_change_admin(''{}''::jsonb)', '42501')
  and pg_temp.expect_state('select public.apply_commercial_change_admin(''{}''::jsonb,''faux'',''témoin'')', '42501'),
  '14a Administrateur ordinaire refusé en lecture, aperçu et modification');
reset role;
select pg_temp.assume(null, 'anon');
set role anon;
select pg_temp.assert_case(pg_temp.expect_state('select public.get_my_commercial_access()', '42501')
  and pg_temp.expect_state('select public.list_commercial_access_admin()', '42501'), '14b RPC privées inaccessibles à anonyme');
reset role;

-- La concurrence réelle est exercée par commercial-concurrency.py sur deux connexions.

select pg_temp.assume(:'admin');
set role authenticated;
select pg_temp.change_mode('plans_metres','commercial') is not null;
select pg_temp.change_override(:'starter',array['plans_metres'],'deny') is not null;
select pg_temp.assume(:'starter');
select pg_temp.assert_case(not public.get_organization_feature_access(:'starter_project','plans_3d'), '16a 3D refusée avec un droit propre mais sans droit sur Plans');
select pg_temp.assume(:'admin');
select pg_temp.change_override(:'starter',array['plans_metres'],'allow') is not null;
select pg_temp.assert_case(pg_temp.expect_state(
  'select public.preview_commercial_change_admin(''{"type":"mode","feature_key":"plans_document_ai","mode":"commercial"}'')',
  '22023'), '16b Catalogue non qualifié maintenu verrouillé');
select pg_temp.assume(:'starter');
select pg_temp.assert_case(public.get_organization_feature_access(:'starter_project','plans_3d'), '16c 3D autorisée quand le prérequis est satisfait');
reset role;

select pg_temp.assume(:'admin');
set role authenticated;
select statement_timestamp()+interval '1 day' as scheduled_at,
  statement_timestamp()+interval '2 days' as scheduled_end \gset
select pg_temp.apply_change(jsonb_build_object('type','override','organization_id',:'starter'::uuid,
  'feature_keys',array['plans_3d'],'effect','deny','starts_at',:'scheduled_at'::timestamptz,'expires_at',:'scheduled_end'::timestamptz),
  'Suspension planifiée') is not null;
reset role;
select pg_temp.assert_case((private.commercial_feature_decision(:'starter','plans_3d',:'scheduled_at'::timestamptz-interval '1 microsecond')->>'enabled')::boolean
  and not (private.commercial_feature_decision(:'starter','plans_3d',:'scheduled_at')->>'enabled')::boolean
  and (private.commercial_feature_decision(:'starter','plans_3d',:'scheduled_end')->>'enabled')::boolean,
  '17a Suspension programmée sans écourter le droit permanent, rétabli à l’échéance');

select pg_temp.assume(:'admin');
set role authenticated;
select pg_temp.change_mode('plans_purchasing', 'commercial') is not null;
select pg_temp.change_override(:'starter', array['plans_purchasing'], 'deny') is not null;
select pg_temp.apply_change(jsonb_build_object('type','override','organization_id',:'starter'::uuid,
  'feature_keys',array['plans_purchasing'],'effect','allow','starts_at',:'scheduled_at'::timestamptz,'expires_at',:'scheduled_end'::timestamptz),
  'Autorisation temporaire malgré le refus permanent') is not null;
reset role;
select pg_temp.assert_case(not (private.commercial_feature_decision(:'starter','plans_purchasing',:'scheduled_at'::timestamptz-interval '1 microsecond')->>'enabled')::boolean
  and (private.commercial_feature_decision(:'starter','plans_purchasing',:'scheduled_at')->>'enabled')::boolean
  and (private.commercial_feature_decision(:'starter','plans_purchasing',:'scheduled_end')->>'source')='individual_deny',
  '17b Autorisation temporaire sans effacer le refus permanent');

select pg_temp.assume(:'admin');
set role authenticated;
select pg_temp.change_override(:'starter', array['plans_purchasing'], 'reset') is not null;
reset role;
select pg_temp.assert_case((private.commercial_feature_decision(:'starter','plans_purchasing',:'scheduled_at')->>'source')='excluded'
  and (private.commercial_feature_decision(:'starter','plans_purchasing',:'scheduled_end')->>'source')='excluded',
  '17c Retour au standard annule les dérogations présentes et programmées');

select pg_temp.assume(:'admin');
set role authenticated;
select pg_temp.change_override(:'starter', array['plans_purchasing'], 'allow', :'scheduled_at'::timestamptz-interval '2 hours') is not null;
select pg_temp.apply_change(jsonb_build_object('type','override','organization_id',:'starter'::uuid,
  'feature_keys',array['plans_purchasing'],'effect','deny','starts_at',:'scheduled_at'::timestamptz,'expires_at',:'scheduled_end'::timestamptz),
  'Vérifier que le droit précédent reste borné') is not null;
reset role;
select pg_temp.assert_case((private.commercial_feature_decision(:'starter','plans_purchasing',:'scheduled_at'::timestamptz-interval '3 hours')->>'enabled')::boolean
  and (private.commercial_feature_decision(:'starter','plans_purchasing',:'scheduled_at'::timestamptz-interval '1 hour')->>'source')='excluded'
  and (private.commercial_feature_decision(:'starter','plans_purchasing',:'scheduled_end')->>'source')='excluded',
  '17d Une dérogation arrivée à échéance ne redevient jamais active');

select pg_temp.assume(:'admin');
set role authenticated;
select pg_temp.apply_change('{"type":"matrix","grandfather":true,"entries":[
  {"feature_key":"plans_3d","tier":"business","enabled":false}]}', 'Maintenir les droits Business acquis') is not null;
reset role;
update public.user_subscriptions set tier_id=(select id from public.subscription_tiers where name='business')
where user_id=:'pro' and status='active';
select pg_temp.assert_case((private.commercial_feature_decision(:'business','plans_3d',clock_timestamp())->>'enabled')::boolean
  and not (private.commercial_feature_decision(:'pro','plans_3d',clock_timestamp())->>'enabled')::boolean,
  '17e Retrait groupé avec droit acquis pour les seuls abonnés existants');
update public.user_subscriptions set tier_id=(select id from public.subscription_tiers where name='pro')
where user_id=:'pro' and status='active';

select pg_temp.assume(:'admin');
set role authenticated;
select pg_temp.change_mode('plans_refinement', 'commercial') is not null;
select pg_temp.apply_change('{"type":"matrix","grandfather":true,"entries":[
  {"feature_key":"plans_refinement","tier":"business","enabled":true}]}', 'Affinage inclus dans Business') is not null;
select pg_temp.apply_change(jsonb_build_object('type','campaign','name','Surclassement fonctionnel Business',
  'action','upgrade','upgrade_tier','business','organization_ids',array[:'starter'::uuid],
  'tiers','[]'::jsonb,'feature_keys','[]'::jsonb,'target_mode','snapshot'), 'Appliquer les droits Business') is not null;
select pg_temp.assume(:'starter');
select pg_temp.assert_case(public.get_organization_feature_access(:'starter_project','plans_refinement')
  and public.get_my_commercial_access() @> '{"tier":"starter"}',
  '18a Surclassement fonctionnel Business avec offre souscrite Starter intacte');

reset role;
update public.user_subscriptions set tier_id=(select id from public.subscription_tiers where name='starter')
where user_id=:'pro' and status='active';
select pg_temp.assume(:'admin');
set role authenticated;
select pg_temp.apply_change(jsonb_build_object('type','campaign','name','Surclassement Business à venir',
  'action','upgrade','upgrade_tier','business','organization_ids',array[:'pro'::uuid],
  'tiers','[]'::jsonb,'feature_keys','[]'::jsonb,'target_mode','snapshot',
  'starts_at',statement_timestamp()+interval '1 day'), 'Préparer un surclassement futur') is not null;
select '{"type":"matrix","grandfather":false,"entries":[{"feature_key":"plans_refinement","tier":"business","enabled":false}]}' as donor_change \gset
select public.preview_commercial_change_admin(:'donor_change') as donor_impact \gset
select pg_temp.assert_case((:'donor_impact'::jsonb->>'disabled_count')::integer=2
  and (:'donor_impact'::jsonb->'organizations') @> jsonb_build_array(jsonb_build_object('organization_id',:'starter'::uuid))
  and (:'donor_impact'::jsonb->>'scheduled_upgrade_organization_count')::integer=1,
  '18b Aperçu du retrait Business inclut les avantages dépendants actifs et programmés');
select public.apply_commercial_change_admin(:'donor_change', :'donor_impact'::jsonb->>'token', 'Retirer les droits Business confirmés') is not null;
select pg_temp.assume(:'starter');
select pg_temp.assert_case(not public.get_organization_feature_access(:'starter_project','plans_refinement')
  and public.get_my_commercial_access() @> '{"tier":"starter"}',
  '18c Promotion alignée sur la nouvelle matrice, sans changement d’offre');
reset role;
select id as active_upgrade_id from private.commercial_campaigns where name='Surclassement fonctionnel Business' \gset
select id as scheduled_upgrade_id from private.commercial_campaigns where name='Surclassement Business à venir' \gset
select pg_temp.assume(:'admin');
set role authenticated;
select pg_temp.revoke_campaign(:'active_upgrade_id') is not null;
select pg_temp.revoke_campaign(:'scheduled_upgrade_id') is not null;
reset role;
update public.user_subscriptions set tier_id=(select id from public.subscription_tiers where name='pro')
where user_id=:'pro' and status='active';

\set job '13700000-0000-4000-b000-000000000002'
\set employee '13700000-0000-4000-c000-000000000002'
\set time_entry '13700000-0000-4000-d000-000000000002'
\set expense '13700000-0000-4000-e000-000000000002'

insert into public.jobs(id,organization_id,source_estimate_id,source_project_id,name,created_by)
values (:'job',:'starter',:'accepted',:'starter_project','Chantier de pointage témoin',:'starter');
insert into public.employees(id,organization_id,first_name,last_name)
values (:'employee',:'starter','Ouvrier','Témoin');
insert into public.time_entries(id,organization_id,employee_id,job_id,work_date,minutes,hourly_cost_cents_snapshot,created_by)
values (:'time_entry',:'starter',:'employee',:'job',current_date,60,2500,:'starter');
insert into public.job_cost_entries(id,organization_id,job_id,category,description,amount_ht_cents,created_by)
values (:'expense',:'starter',:'job','material','Achat synthétique',1500,:'starter');

select pg_temp.assume(:'admin');
set role authenticated;
select pg_temp.assert_case(public.list_commercial_access_admin() @> '{"features":[
  {"feature_key":"time_tracking","dependency_keys":["job_management","team_management"]},
  {"feature_key":"historical_cost_learning","dependency_keys":["job_management"]},
  {"feature_key":"purchase_tracking","dependency_keys":["job_management"]}]}',
  '19a Catalogue expose les prérequis du pointage et des achats');
select pg_temp.change_override(:'starter', array['time_tracking','purchase_tracking','historical_cost_learning'], 'allow') is not null;
select pg_temp.assume(:'starter');
select pg_temp.assert_case(public.get_my_commercial_access() @> '{"features":[
  {"feature_key":"time_tracking","enabled":false,"source":"dependency"},
  {"feature_key":"historical_cost_learning","enabled":false,"source":"dependency"},
  {"feature_key":"purchase_tracking","enabled":false,"source":"dependency"}]}'
  and not exists(select 1 from public.time_entries where id=:'time_entry')
  and not exists(select 1 from public.job_cost_entries where id=:'expense'),
  '19b Avantages pointage et achats bloqués côté serveur et RLS sans habilitation chantier');

select pg_temp.assume(:'admin');
select pg_temp.change_override(:'starter', array['job_management'], 'allow') is not null;
select pg_temp.assume(:'starter');
select pg_temp.assert_case(exists(select 1 from public.jobs where id=:'job')
  and exists(select 1 from public.job_cost_entries where id=:'expense')
  and public.get_my_commercial_access() @> '{"features":[{"feature_key":"historical_cost_learning","enabled":true}]}'
  and not exists(select 1 from public.time_entries where id=:'time_entry')
  and not exists(select 1 from public.employees where id=:'employee'),
  '19c Chantier et achats visibles, pointage et liste employés encore bloqués');

select pg_temp.assume(:'admin');
select pg_temp.change_override(:'starter', array['team_management'], 'allow') is not null;
select pg_temp.assume(:'starter');
select pg_temp.assert_case(exists(select 1 from public.time_entries where id=:'time_entry')
  and exists(select 1 from public.employees where id=:'employee'), '19d Pointage et liste employés visibles avec les deux prérequis');

select pg_temp.assume(:'admin');
select pg_temp.change_override(:'starter', array['job_management'], 'deny') is not null;
select pg_temp.assume(:'starter');
select pg_temp.assert_case(exists(select 1 from public.employees where id=:'employee')
  and not exists(select 1 from public.jobs where id=:'job')
  and public.get_my_commercial_access() @> '{"features":[{"feature_key":"historical_cost_learning","enabled":false,"source":"dependency"}]}'
  and not exists(select 1 from public.time_entries where id=:'time_entry')
  and not exists(select 1 from public.job_cost_entries where id=:'expense')
  and pg_temp.expect_state(format('insert into public.time_entries(organization_id,employee_id,job_id,work_date,minutes,hourly_cost_cents_snapshot,created_by)
    values (%L,%L,%L,current_date+1,60,2500,%L)', :'starter', :'employee', :'job', :'starter'), '42501'),
  '19e Retrait chantier bloque achats et pointage en RLS, équipe autonome');
reset role;
select pg_temp.assert_case(exists(select 1 from public.time_entries where id=:'time_entry')
  and exists(select 1 from public.job_cost_entries where id=:'expense'), '19f Données d’exploitation conservées après retrait');
