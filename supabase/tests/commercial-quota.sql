\set ON_ERROR_STOP on
\set admin '13700000-0000-4000-8000-000000000001'
\set starter '13700000-0000-4000-8000-000000000002'
\set starter_project '13700000-0000-4000-9000-000000000002'
\set business '13700000-0000-4000-8000-000000000003'
\set pro '13700000-0000-4000-8000-000000000004'
\set member '13700000-0000-4000-8000-000000000005'

begin;
set local timezone = 'UTC';
set local statement_timeout = '30s';

create function pg_temp.assert_case(passed boolean, label text) returns text language plpgsql as $$
begin
  if passed is distinct from true then raise exception 'Échec : %', label; end if;
  return 'OK ' || label;
end;
$$;

create function pg_temp.assume(actor uuid, claim_role text default 'authenticated') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'role', claim_role)::text, true);
$$;

create function pg_temp.apply_change(change jsonb, reason text) returns jsonb language sql as $$
  select public.apply_commercial_change_admin(change, public.preview_commercial_change_admin(change)->>'token', reason);
$$;

create function pg_temp.reserve_draft(actor uuid, organization uuid) returns jsonb language sql as $$
  select public.reserve_monthly_estimate_slot_for_organization(gen_random_uuid(), actor, organization, 900);
$$;

select id as starter_tier, max_projects_per_month as starter_limit from public.subscription_tiers where name='starter' \gset
select id as pro_tier from public.subscription_tiers where name='pro' \gset
select id as luna from public.ai_models where model_id='gpt-6-luna' \gset
select id as sol from public.ai_models where model_id='gpt-6.2-sol' \gset
select date_trunc('month', transaction_timestamp() at time zone 'UTC')::date as utc_month \gset

-- Historical usage fills both individual standard limits; a genuine active
-- estimate for the owner already exists from before the candidate migrations.
insert into private.monthly_estimate_slots(request_id, user_id, period_start, status, expires_at)
select gen_random_uuid(), :'starter', :'utc_month', 'reserved', now()+interval '10 minutes'
from generate_series(1, :starter_limit-(select count(*)::integer from public.estimates
  where user_id=:'starter' and created_at >= :'utc_month'::date));
insert into private.monthly_estimate_slots(request_id, user_id, period_start, status, expires_at)
select gen_random_uuid(), :'member', :'utc_month', 'reserved', now()+interval '10 minutes' from generate_series(1,10);
update public.ai_models set is_active=true, availability='available' where id in (:'luna',:'sol');
update public.ai_providers set is_active=true where key = 'openai';
update public.ai_system_settings set emergency_stop=false where id;

select pg_temp.assume(null, 'service_role');
set local role service_role;
select pg_temp.assert_case(pg_temp.reserve_draft(:'starter', :'starter')->>'code'='MONTHLY_ESTIMATE_LIMIT',
  '13b Quota standard effectivement atteint');

reset role;
select pg_temp.assume(:'admin');
set local role authenticated;
select pg_temp.apply_change(jsonb_build_object('type','campaign','name','Un emplacement supplémentaire','action','quota_bonus',
  'organization_ids',array[:'starter'::uuid],'tiers','[]'::jsonb,'feature_keys','[]'::jsonb,'target_mode','snapshot',
  'quota_key','ai_estimate_generations','quota_bonus',1), 'Vérifier le compteur et la limite') is not null;

reset role;
select id as quota_campaign from private.commercial_campaigns where name='Un emplacement supplémentaire' \gset
select pg_temp.assume(null, 'service_role');
set local role service_role;
select gen_random_uuid() as bonus_request \gset
select public.reserve_monthly_estimate_slot_for_organization(:'bonus_request', :'starter', :'starter', 900) as bonus_slot \gset
select pg_temp.assert_case((:'bonus_slot'::jsonb->>'allowed')::boolean
  and pg_temp.reserve_draft(:'member', :'starter')->>'code'='MONTHLY_ESTIMATE_LIMIT',
  '13c Un bonus organisation partagé, compteurs individuels préservés');
select pg_temp.assert_case(public.reserve_ai_budget('commercial-model-guard',:'starter',:'starter',:'starter_tier',
  'quote_generation',:'sol',100,100,null,300)->>'code'='AI_MODEL_NOT_ENTITLED',
  '13d Le bonus de quota n’autorise pas Sol sur Starter');
reset role;

insert into public.ai_budget_reservations(request_id, organization_id, user_id, tier_id, feature_key, model_id,
  estimated_cost_usd_micros, estimated_tokens, actual_cost_usd_micros, status, period_start, expires_at, finalized_at)
select 'commercial-synthetic-global-liability', :'pro', :'pro', :'pro_tier', 'quote_generation', :'sol',
  monthly_limit_usd_micros-50, 0, monthly_limit_usd_micros-50, 'finalized', :'utc_month', now(), now()
from public.ai_budget_limits where scope_type='global';

select pg_temp.assume(null, 'service_role');
set local role service_role;
select pg_temp.assert_case(public.reserve_ai_budget('commercial-global-guard',:'starter',:'starter',:'starter_tier',
  'quote_generation',:'luna',100,100,null,300) @> '{"allowed":false,"code":"AI_MONTHLY_BUDGET","scope":"global"}',
  '13e Budget global réellement bloquant avec bonus actif et modèle autorisé');

reset role;
select pg_temp.assume(:'admin');
set local role authenticated;
select pg_temp.assert_case(public.get_commercial_quota_usage_admin() @> '{"reserved":1,"finalized":0,"organization_count":1}',
  '13f Historique de consommation issu du compteur de réservations');
select pg_temp.apply_change(jsonb_build_object('type','campaign_revoke','id',:'quota_campaign'::uuid), 'Retrait du bonus') is not null;
select pg_temp.assert_case(public.get_commercial_quota_usage_admin() @> '{"reserved":1,"finalized":0,"organization_count":1}',
  '13g Révocation sans effacement de la consommation');

reset role;
select gen_random_uuid() as bonus_draft \gset
insert into public.estimates(id, project_id, user_id, organization_id, estimate_kind, quote_status, is_active)
values (:'bonus_draft', :'starter_project', :'starter', :'starter', 'preliminary', 'draft', false);
select pg_temp.assume(null, 'service_role');
select private.finalize_monthly_estimate_slot(:'bonus_request', :'starter', (:'bonus_slot'::jsonb->>'lease_token')::uuid, :'bonus_draft');
set local role service_role;
select pg_temp.assert_case(pg_temp.reserve_draft(:'starter', :'starter')->>'code'='MONTHLY_ESTIMATE_LIMIT',
  '13g1 Une réservation valable peut être soldée après révocation sans rouvrir le quota');

reset role;
select pg_temp.assume(:'admin');
set local role authenticated;
select pg_temp.assert_case(public.get_commercial_quota_usage_admin() @> '{"reserved":0,"finalized":1,"organization_count":1}',
  '13g2 Le solde accepté reste comptabilisé après révocation');
select pg_temp.apply_change(jsonb_build_object('type','override','organization_id',:'starter'::uuid,
  'feature_keys',array['quote_generation'],'effect','deny'), 'Refus commercial IA indépendant du compteur') is not null;

reset role;
select pg_temp.assume(null, 'service_role');
set local role service_role;
select pg_temp.assert_case(public.reserve_ai_budget('commercial-feature-guard',:'starter',:'starter',:'starter_tier',
  'quote_generation',:'luna',10,100,null,300)->>'code'='AI_FEATURE_NOT_ENTITLED'
  and not public.get_ai_commercial_feature_access(:'starter', :'starter', 'quote_generation'),
  '13h Refus commercial appliqué au routage et à la réservation IA');

rollback;
