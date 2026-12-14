\set ON_ERROR_STOP on
-- Local synthetic rehearsal only. No configuration is applied.
begin;
set local statement_timeout = '30s';
create function pg_temp.vision_check(ok boolean, label text) returns text language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'Échec Vision %', label; end if;
  return 'OK V1.4 ' || label;
end $$;
select pg_temp.vision_check(current_database() like 'devisia137_%_workspace'
  and inet_server_addr()='127.0.0.1'::inet, 'base jetable locale');
create function pg_temp.keys_vision() returns setof text language sql immutable as $$
  select unnest(array['plans_architectural','architectural_render','plans_document_ai','plan_vision',
                      'plan_visual_image','plan_visual_pdf','plan_cross_review']);
$$;
create function pg_temp.blocked_vision(change jsonb) returns boolean language plpgsql as $$
begin
  perform public.preview_commercial_change_admin(change);
  return false;
exception when invalid_parameter_value then return true;
end $$;
select pg_temp.vision_check((select count(*)=7 and bool_and(mode='closed' and not available and not editable)
  from private.beta_features where feature_key in (select pg_temp.keys_vision())),
  'sept capacités verrouillées avant projection');
select md5(string_agg(to_jsonb(b)::text, '' order by b.id)) as budget from public.ai_budget_limits b \gset
select set_config('request.jwt.claims','{"sub":"13700000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
select pg_temp.vision_check(public.preview_commercial_change_admin(
  '{"type":"mode","feature_key":"plans_metres","mode":"commercial"}'::jsonb) ? 'token',
  'témoin positif sur une capacité modifiable');
select pg_temp.vision_check(public.preview_commercial_change_admin(jsonb_build_object(
  'type','matrix','grandfather',true,'entries',jsonb_build_array(
    jsonb_build_object('feature_key','plans_metres','tier','business','enabled',true)))) ? 'token'
  and public.preview_commercial_change_admin(jsonb_build_object(
    'type','override','organization_id','13700000-0000-4000-8000-000000000002',
    'feature_keys',array['plans_metres'],'effect','allow','expires_at',now()+interval '1 day')) ? 'token',
  'témoins positifs pour la matrice et un droit individuel');
select pg_temp.vision_check(count(*)=7 and bool_and(pg_temp.blocked_vision(
  jsonb_build_object('type','mode','feature_key',k,'mode','commercial'))),
  'sept ouvertures grand public refusées au super administrateur') from pg_temp.keys_vision() k;
select pg_temp.vision_check(count(*)=21 and bool_and(pg_temp.blocked_vision(jsonb_build_object(
  'type','matrix','grandfather',true,'entries',jsonb_build_array(
    jsonb_build_object('feature_key',k,'tier',t,'enabled',true))))),
  'aucune affectation par offre tant que les fonctions restent non qualifiées')
  from pg_temp.keys_vision() k cross join unnest(array['starter','business','pro']) t;
select pg_temp.vision_check(count(*)=7 and bool_and(pg_temp.blocked_vision(jsonb_build_object(
  'type','override','organization_id','13700000-0000-4000-8000-000000000002',
  'feature_keys',array[k],'effect','allow','expires_at',now()+interval '1 day'))),
  'le droit temporaire ne contourne pas les sept fermetures') from pg_temp.keys_vision() k;
reset role;
select set_config('request.jwt.claims','{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
select pg_temp.vision_check(count(*)=7 and bool_and(public.get_organization_feature_access(
  '13700000-0000-4000-9000-000000000002',k) is false),
  'sept refus effectifs sur un chantier du titulaire') from pg_temp.keys_vision() k;
reset role;
select pg_temp.vision_check((select md5(string_agg(to_jsonb(b)::text, '' order by b.id))
  from public.ai_budget_limits b)=:'budget', 'plafonds non modifiés');
rollback;
