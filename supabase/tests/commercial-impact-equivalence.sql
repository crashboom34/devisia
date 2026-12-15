\set ON_ERROR_STOP on
\set admin '13700000-0000-4000-8000-000000000001'
\set starter '13700000-0000-4000-8000-000000000002'
\set business '13700000-0000-4000-8000-000000000003'

begin;
set local statement_timeout='15s';

create function pg_temp.assert_case(passed boolean, label text) returns text language plpgsql as $$
begin
  if passed is distinct from true then raise exception 'Échec : %',label; end if;
  return 'OK ' || label;
end;
$$;

create function pg_temp.same_impact(scope uuid[], evaluated_at timestamptz) returns boolean language sql stable as $$
  select private.commercial_impact_state(scope,evaluated_at)=pg_temp.commercial_impact_reference(scope,evaluated_at);
$$;

select array_agg(id order by id) as scope from public.organizations \gset
select statement_timestamp() as at \gset
select pg_temp.assert_case(pg_temp.same_impact(:'scope',:'at')
  and pg_temp.same_impact(:'scope',null)
  and pg_temp.same_impact(null,:'at')
  and pg_temp.same_impact(array[:'starter'::uuid,:'starter'::uuid,gen_random_uuid()],:'at'),
  '22b Contrat JSON identique pour offres mixtes, date absente, périmètre vide, doublon et entreprise absente');

-- The catalogue keeps OCR in read-only mode. Exercise it as an ancestor of
-- an editable feature so the batch evaluator must apply the legacy fallback.
update private.plan_measurement_settings set enabled=true where id;
update private.beta_features set mode='beta' where feature_key in ('plans_metres','plans_refinement');
update private.beta_features set secondary_parent_feature_key='plan_local_ocr' where feature_key='plans_refinement';
delete from public.feature_entitlements where feature_key='plan_local_ocr';
insert into private.beta_organization_access(feature_key,organization_id,starts_at,legacy_beta_only)
select feature,:'starter',:'at'::timestamptz-interval '2 days',false
from unnest(array['plans_metres','plans_refinement']) feature;
select pg_temp.assert_case(pg_temp.same_impact(:'scope',:'at')
  and (private.commercial_impact_state(:'scope',:'at')->:'starter'->'features') ? 'plans_refinement'
  and not ((private.commercial_impact_state(:'scope',:'at')->:'starter'->'features') ? 'plan_local_ocr'),
  '22c Le fallback OCR local ouvre la dépendance sans rendre l’OCR lui-même réglable');

update private.beta_features set mode='commercial' where feature_key='plans_metres';
update public.subscription_tiers set is_active=false where name in ('starter','business');
select pg_temp.assert_case(pg_temp.same_impact(:'scope',:'at')
  and not ((private.commercial_impact_state(:'scope',:'at')->:'starter'->'features') ? 'plans_refinement'),
  '22d Offre souscrite inactive et fallback absent : les mêmes dépendances sont bloquées');

update public.subscription_tiers set is_active=true where name in ('starter','business');
insert into private.commercial_acquired_rights(organization_id,tier_id,feature_key,starts_at,actor_user_id,reason)
select :'business',id,'plans_metres',:'at'::timestamptz-interval '2 days',:'admin','Droit acquis synthétique'
from public.subscription_tiers where name='business';
insert into private.commercial_campaigns(name,action,feature_keys,organization_ids,tiers,target_mode,
  snapshot_organization_ids,quota_key,quota_bonus,starts_at,expires_at,revoked_at,actor_user_id,reason)
values
  ('Impact ponctuel','deny',array['plans_metres'],array[:'business'::uuid],'{}','snapshot',array[:'business'::uuid],null,null,
    :'at'::timestamptz,:'at'::timestamptz+interval '1 hour',null,:'admin','Témoin expiration'),
  ('Impact quota 1','quota_bonus','{}',array[:'starter'::uuid],'{}','snapshot',array[:'starter'::uuid],'ai_estimate_generations',20,
    :'at'::timestamptz,:'at'::timestamptz+interval '1 hour',null,:'admin','Témoin quota'),
  ('Impact quota 2','quota_bonus','{}','{}',array['starter'],'dynamic','{}','ai_estimate_generations',20,
    :'at'::timestamptz,:'at'::timestamptz+interval '1 hour',null,:'admin','Témoin plafond quota'),
  ('Impact quota révoqué','quota_bonus','{}',array[:'business'::uuid],'{}','snapshot',array[:'business'::uuid],'ai_estimate_generations',20,
    :'at'::timestamptz-interval '1 hour',null,:'at',:'admin','Témoin campagne révoquée');
select pg_temp.assert_case(pg_temp.same_impact(:'scope',:'at'::timestamptz-interval '1 microsecond')
  and pg_temp.same_impact(:'scope',:'at')
  and pg_temp.same_impact(:'scope',:'at'::timestamptz+interval '1 hour')
  and private.commercial_impact_state(:'scope',:'at')->:'starter'->>'quota_bonus'='25'
  and private.commercial_impact_state(:'scope',:'at')->:'business'->>'quota_bonus'='0'
  and not ((private.commercial_impact_state(:'scope',:'at')->:'business'->'features') ? 'plans_metres')
  and (private.commercial_impact_state(:'scope',:'at'::timestamptz+interval '1 hour')->:'business'->'features') ? 'plans_metres',
  '22e Équivalence aux bornes, priorité au refus temporaire, plafond 25 et droit acquis rétabli à échéance');

rollback;
