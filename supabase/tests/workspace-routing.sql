\set ON_ERROR_STOP on
begin;
create function pg_temp.route_check(ok boolean, label text) returns text language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'Échec %',label; end if;
  return 'OK V1.3.8 ' || label;
end $$;
create function pg_temp.route_denied(command text) returns boolean language plpgsql as $$
begin
  execute command;
  return false;
exception when insufficient_privilege or check_violation then return true;
end $$;
select pg_temp.route_check(current_database() like 'devisia137_%_workspace' and inet_server_addr()='127.0.0.1'::inet,
 'Routage sur base jetable uniquement');
-- The two synthetic historical substitutes leave a recursive admin SELECT.
-- Reproduce the actual {authenticated}/is_admin() policy read in both hosted projects.
-- This adaptation is local to this test transaction and is rolled back.
alter policy "Admins can view other admins" on public.admin_users to authenticated using (public.is_admin());
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select pg_temp.route_check(not exists(select from public.admin_users), 'Compte ordinaire sans lecture administrative');
reset role;
select id starter,ai_model_id luna from public.subscription_tiers where name='starter' \gset
select id business,ai_model_id terra from public.subscription_tiers where name='business' \gset
select id pro,ai_model_id sol from public.subscription_tiers where name='pro' \gset
select id legacy from public.ai_models where provider='openrouter' and is_active order by model_id limit 1 \gset
select id policy from public.plan_ai_policies where tier_id=:'starter' and enabled and task_type='quote_generation' order by id limit 1 \gset
select pg_temp.route_check(not has_function_privilege('authenticated','public.set_subscription_tier_model(uuid,uuid)','execute')
  and not has_table_privilege('authenticated','public.subscription_tier_ai_models','insert,update,delete'),
  'Affectation historique et modifications directes de la liste refusées');
-- Make a previously active legacy model available in this transaction only. No provider request.
update public.ai_providers set is_active=true,connection_status='connected',last_checked_at=now() where key in ('openrouter','openai');
update public.ai_models set availability='available',last_discovered_at=now() where id=:'legacy';
select pg_temp.route_check(pg_temp.route_denied(format(
  'insert into public.subscription_tier_ai_models(tier_id,model_id,enabled) values(%L,%L,true) on conflict(tier_id,model_id) do update set enabled=true',:'starter',:'legacy')),
  'Modèle OpenRouter actif refusé hors matrice');
select pg_temp.route_check(pg_temp.route_denied(format(
  'insert into public.subscription_tier_ai_models(tier_id,model_id,enabled) values(%L,%L,true) on conflict(tier_id,model_id) do update set enabled=true',:'business',:'sol')),
  'Aucune nouvelle autorisation Sol sur Business');
select pg_temp.route_check(pg_temp.route_denied(format(
  'update public.plan_ai_policies set fallback_model_id=%L where id=%L',:'legacy',:'policy')),
  'Aucun repli OpenRouter');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"13700000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select pg_temp.route_check(pg_temp.route_denied(format('update public.subscription_tiers set ai_model_id=%L where id=%L',:'terra',:'pro'))
  and pg_temp.route_denied(format('update public.subscription_tiers set ai_premium_model_id=%L where id=%L',:'sol',:'business')),
  'Aucun déclassement Pro, ajout premium ou remplacement du modèle protégé');
select pg_temp.route_check(pg_temp.route_denied(format(
  'select public.admin_update_tier_ai_entitlements(%L,%L,null,array[%L::uuid],''low'',null,null,null,false)',:'starter',:'legacy',:'legacy')),
  'RPC Super Administrateur soumise à la même matrice');
reset role;
select pg_temp.route_check(pg_temp.route_denied(format(
  'insert into public.ai_budget_reservations (request_id,organization_id,user_id,tier_id,feature_key,model_id,policy_id,estimated_cost_usd_micros,estimated_tokens,period_start,expires_at)
    values(''synthetic-refusal-0001'',''13700000-0000-4000-8000-000000000002'',''13700000-0000-4000-8000-000000000002'',%L,''quote_generation'',%L,null,1,1,current_date,now()+interval ''5 minutes'')',
  :'starter',:'legacy')), 'Réservation hors modèle interdite même sans identifiant de politique');
select pg_temp.route_check((select count(*)=3 from public.subscription_tiers t join public.ai_models m on m.id=t.ai_model_id
   where m.provider='openai' and (t.name,m.model_id) in (('starter','gpt-6-luna'),('business','gpt-6.1-terra'),('pro','gpt-6.2-sol')))
   and not exists(select from public.ai_budget_reservations where request_id='synthetic-refusal-0001'),
   'Trois défauts conformes, aucun débit de la tentative refusée');
rollback;
