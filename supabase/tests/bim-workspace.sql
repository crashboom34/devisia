\set ON_ERROR_STOP on
-- All mutations are rolled back; the disposable fixture remains reusable.
begin;
set local statement_timeout='30s';

\set owner '13700000-0000-4000-8000-000000000002'
\set member '13700000-0000-4000-8000-000000000005'
\set witness '13700000-0000-4000-8000-000000000003'
\set organization '13700000-0000-4000-8000-000000000002'
\set project '13700000-0000-4000-9000-000000000002'
\set second_project '15800000-0000-4000-9000-000000000005'
\set workspace '15800000-0000-4000-a000-000000000001'
\set plan_source '15800000-0000-4000-d000-000000000001'
\set facade_source '15800000-0000-4000-d000-000000000002'

create function pg_temp.bim_verify(ok boolean,label text) returns text language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'BIM workspace test failed: %',label; end if;
  return 'OK BIM workspace '||label;
end $$;

create function pg_temp.bim_state(command text, expected text) returns boolean language plpgsql as $$
begin
  execute command;
  return false;
exception when others then
  return sqlstate=expected;
end $$;

create function pg_temp.bim_assume(actor uuid, claim_role text default 'authenticated')
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role',claim_role)::text,true);
end $$;

set local role authenticated;
select pg_temp.bim_assume(:'owner');
select public.get_bim_workspace(:'project') as owner_workspace \gset
select pg_temp.bim_verify(
  :'owner_workspace'::jsonb @> jsonb_build_object(
    'projectId',:'project'::uuid,
    'organizationId',:'organization'::uuid,
    'accessEnabled',true,
    'permission','plan_bim_reconstruction',
    'requiredPermissions',jsonb_build_array('plans_metres','plans_3d'),
    'importEnabled',false,'exportEnabled',false,'workspaceRevision',1,
    'switches',jsonb_build_object('reconstructionEnabled',true,'confirmationEnabled',true),
    'authorizedRevision',jsonb_build_object('revision',1,'geometry',
      '{"schemaVersion":1,"fixture":"RIVE-03","widthMm":10800,"depthMm":6400,"ceilingMm":2800,"topMm":3280}'::jsonb),
    'controlMeasurement',jsonb_build_object(
      'status','verified','scaleReferencePoints',594,'scaleReferenceMm',10800,
      'controlReferencePoints',352,'expectedMm',6400,'toleranceMm',10,
      'confirmed',false)
  )
  and jsonb_array_length(:'owner_workspace'::jsonb->'sources')=2
  and :'owner_workspace'::jsonb->'sources'->0 @> jsonb_build_object(
    'sourceId',:'plan_source'::uuid,'role','plan','name','Maison des pins – niveau 0.pdf',
    'versionId','14800000-0000-4000-c000-000000000001'::uuid,'version',1,'page',1,
    'sha256Hex','6d6357657d4392ccc55eae39aced8f8d1a1b789f7d159f71d2bfee7b178eb3bc')
  and :'owner_workspace'::jsonb->'sources'->1 @> jsonb_build_object(
    'sourceId',:'facade_source'::uuid,'role','facade','name','Maison des pins – façade sud.pdf',
    'versionId','14800000-0000-4000-c000-000000000002'::uuid,'version',1,'page',1,
    'sha256Hex','ff41d34cb2290c9707ffdb453cc13c291f009bc7a7088e9ae43316e58c7a7f47'),
  'owner reads sealed sources, scale and authorized descriptor');

select pg_temp.bim_assume(:'member');
select pg_temp.bim_verify(
  (public.get_bim_workspace(:'project')->>'accessEnabled')::boolean
  and public.get_bim_workspace(:'second_project') @> '{"accessEnabled":false,"blockedReason":"access_closed","sources":[]}'::jsonb,
  'one member of two companies stays scoped to each company rights');

select pg_temp.bim_assume(:'witness');
select pg_temp.bim_verify(
  pg_temp.bim_state(format('select public.get_bim_workspace(%L)',:'project'),'42501'),
  'witness outside the company is denied');

reset role;
savepoint no_vision_right;
update private.beta_features set mode='closed' where feature_key='plan_vision';
set local role authenticated;
select pg_temp.bim_assume(:'owner');
select pg_temp.bim_verify((public.get_bim_workspace(:'project')->>'accessEnabled')::boolean,
  'BIM reconstruction does not require the Vision permission');
rollback to no_vision_right;
release savepoint no_vision_right;

set local role authenticated;
select pg_temp.bim_assume(:'owner');
select public.confirm_bim_control_measurement(
  :'project',1,array[:'plan_source'::uuid,:'facade_source'::uuid],6395,
  '15800000-0000-4000-e000-000000000001') as first_confirmation \gset
select public.confirm_bim_control_measurement(
  :'project',1,array[:'plan_source'::uuid,:'facade_source'::uuid],6395,
  '15800000-0000-4000-e000-000000000001') as replay_confirmation \gset
select pg_temp.bim_verify(
  :'first_confirmation'::jsonb @> '{"status":"confirmed","workspaceRevision":2,"measurementMm":6395,"expectedMm":6400,"toleranceMm":10,"idempotentReplay":false}'::jsonb
  and :'replay_confirmation'::jsonb @> '{"status":"confirmed","workspaceRevision":2,"measurementMm":6395,"idempotentReplay":true}'::jsonb
  and :'first_confirmation'::jsonb->>'confirmationId'=:'replay_confirmation'::jsonb->>'confirmationId'
  and jsonb_array_length(public.get_bim_workspace(:'project')->'corrections')=1,
  'bounded control is persisted once and replayed idempotently');

select public.confirm_bim_control_measurement(
  :'project',2,array[:'plan_source'::uuid,:'facade_source'::uuid],6400,
  '15800000-0000-4000-e000-000000000002') as corrected_confirmation \gset
select pg_temp.bim_verify(
  :'corrected_confirmation'::jsonb @> '{"status":"confirmed","workspaceRevision":3,"measurementMm":6400,"idempotentReplay":false}'::jsonb
  and public.get_bim_workspace(:'project')->'corrections'->1 @> '{"workspaceRevision":3,"previousMeasurementMm":6395,"measurementMm":6400}'::jsonb,
  'authorized correction preserves private history and advances the lock');

select pg_temp.bim_verify(
  pg_temp.bim_state(format($sql$
    select public.confirm_bim_control_measurement(%L,3,array[%L,%L]::uuid[],6400,%L)
  $sql$,:'project',:'facade_source',:'plan_source','15800000-0000-4000-e000-000000000003'),'P1502')
  and jsonb_array_length(public.get_bim_workspace(:'project')->'corrections')=2,
  'source order inversion is refused without a confirmation');

select pg_temp.bim_verify(
  pg_temp.bim_state(format($sql$
    select public.confirm_bim_control_measurement(%L,3,array[%L,%L]::uuid[],6389,%L)
  $sql$,:'project',:'plan_source',:'facade_source','15800000-0000-4000-e000-000000000004'),'P1504')
  and pg_temp.bim_state(format($sql$
    select public.confirm_bim_control_measurement(%L,2,array[%L,%L]::uuid[],6400,%L)
  $sql$,:'project',:'plan_source',:'facade_source','15800000-0000-4000-e000-000000000005'),'P1501')
  and pg_temp.bim_state(format($sql$
    select public.confirm_bim_control_measurement(%L,3,array[%L,%L]::uuid[],6400,%L)
  $sql$,:'project',:'plan_source',:'facade_source','15800000-0000-4000-e000-000000000001'),'P1506')
  and jsonb_array_length(public.get_bim_workspace(:'project')->'corrections')=2,
  'contradictory, stale and conflicting requests leave no trace');

reset role;
savepoint invalid_source;
update public.plan_documents set deleted_at=clock_timestamp()
where id='14800000-0000-4000-b000-000000000002';
set local role authenticated;
select pg_temp.bim_assume(:'owner');
select pg_temp.bim_verify(
  public.get_bim_workspace(:'project') @> '{"accessEnabled":false,"blockedReason":"source_invalid","sources":[],"corrections":[]}'::jsonb
  and pg_temp.bim_state(format($sql$
    select public.confirm_bim_control_measurement(%L,3,array[%L,%L]::uuid[],6400,%L)
  $sql$,:'project',:'plan_source',:'facade_source','15800000-0000-4000-e000-000000000006'),'P1502'),
  'invalidated source closes reads and confirmation');
rollback to invalid_source;
release savepoint invalid_source;

reset role;
savepoint contradictory_scale;
update private.bim_workspaces set control_expected_mm=6399 where id=:'workspace';
set local role authenticated;
select pg_temp.bim_assume(:'owner');
select pg_temp.bim_verify(
  public.get_bim_workspace(:'project') @> '{"blockedReason":"scale_contradictory","authorizedRevision":null}'::jsonb
  and pg_temp.bim_state(format($sql$
    select public.confirm_bim_control_measurement(%L,3,array[%L,%L]::uuid[],6399,%L)
  $sql$,:'project',:'plan_source',:'facade_source','15800000-0000-4000-e000-000000000007'),'P1504')
  and jsonb_array_length(public.get_bim_workspace(:'project')->'corrections')=2,
  'contradictory server scale is visible but never confirmed');
rollback to contradictory_scale;
release savepoint contradictory_scale;

reset role;
savepoint missing_scale;
update private.bim_workspaces set control_reference_points=null where id=:'workspace';
set local role authenticated;
select pg_temp.bim_assume(:'owner');
select pg_temp.bim_verify(
  public.get_bim_workspace(:'project') @> '{"blockedReason":"scale_missing","authorizedRevision":null}'::jsonb
  and pg_temp.bim_state(format($sql$
    select public.confirm_bim_control_measurement(%L,3,array[%L,%L]::uuid[],6400,%L)
  $sql$,:'project',:'plan_source',:'facade_source','15800000-0000-4000-e000-000000000008'),'P1503'),
  'missing scale blocks confirmation');
rollback to missing_scale;
release savepoint missing_scale;

reset role;
savepoint revoked;
update private.beta_organization_access set expires_at=clock_timestamp()+interval '1 hour',revoked_at=null
where feature_key='plan_bim_reconstruction' and organization_id=:'organization';
set local role authenticated;
select pg_temp.bim_assume(:'owner');
select pg_temp.bim_verify((public.get_bim_workspace(:'project')->>'accessEnabled')::boolean,
  'temporary commercial right is active inside its bound');
reset role;
update private.beta_organization_access set revoked_at=clock_timestamp()
where feature_key='plan_bim_reconstruction' and organization_id=:'organization';
set local role authenticated;
select pg_temp.bim_assume(:'owner');
select pg_temp.bim_verify(
  public.get_bim_workspace(:'project') @> '{"accessEnabled":false,"blockedReason":"access_closed","sources":[]}'::jsonb
  and pg_temp.bim_state(format($sql$
    select public.confirm_bim_control_measurement(%L,3,array[%L,%L]::uuid[],6400,%L)
  $sql$,:'project',:'plan_source',:'facade_source','15800000-0000-4000-e000-000000000009'),'42501'),
  'temporary commercial right revokes immediately');
rollback to revoked;
release savepoint revoked;

reset role;
savepoint global_suspension;
update private.beta_features set mode='closed' where feature_key='plan_bim_reconstruction';
set local role authenticated;
select pg_temp.bim_assume(:'owner');
select pg_temp.bim_verify(
  public.get_bim_workspace(:'project') @> '{"accessEnabled":false,"blockedReason":"access_closed"}'::jsonb,
  'commercial global suspension overrides the temporary grant');
rollback to global_suspension;
release savepoint global_suspension;

reset role;
savepoint reconstruction_suspended;
update private.bim_settings set reconstruction_enabled=false where id;
set local role authenticated;
select pg_temp.bim_assume(:'owner');
select pg_temp.bim_verify(public.get_bim_workspace(:'project') @> '{"accessEnabled":false,"blockedReason":"access_closed"}'::jsonb,
  'reconstruction switch independently suspends reads');
rollback to reconstruction_suspended;
release savepoint reconstruction_suspended;

reset role;
savepoint confirmation_suspended;
update private.bim_settings set confirmation_enabled=false where id;
set local role authenticated;
select pg_temp.bim_assume(:'owner');
select pg_temp.bim_verify(
  (public.get_bim_workspace(:'project')->>'accessEnabled')::boolean
  and public.get_bim_workspace(:'project')->'switches' @> '{"confirmationEnabled":false}'::jsonb
  and pg_temp.bim_state(format($sql$
    select public.confirm_bim_control_measurement(%L,3,array[%L,%L]::uuid[],6400,%L)
  $sql$,:'project',:'plan_source',:'facade_source','15800000-0000-4000-e000-000000000010'),'42501'),
  'confirmation switch does not depend on Vision and blocks writes only');
rollback to confirmation_suspended;
release savepoint confirmation_suspended;

reset role;
savepoint bounded_history;
update private.bim_settings set max_confirmation_history=2 where id;
set local role authenticated;
select pg_temp.bim_assume(:'owner');
select pg_temp.bim_verify(
  pg_temp.bim_state(format($sql$
    select public.confirm_bim_control_measurement(%L,3,array[%L,%L]::uuid[],6401,%L)
  $sql$,:'project',:'plan_source',:'facade_source','15800000-0000-4000-e000-000000000011'),'P1505'),
  'history bound refuses an extra correction');
rollback to bounded_history;
release savepoint bounded_history;

set local role authenticated;
select pg_temp.bim_verify(
  pg_temp.bim_state('select * from private.bim_workspaces','42501')
  and pg_temp.bim_state('select * from private.bim_control_confirmations','42501'),
  'authenticated clients cannot bypass the private RPC surface');

reset role;
select pg_temp.bim_verify(
  (select count(*)=2 from private.bim_control_confirmations where workspace_id=:'workspace')
  and (select lock_version=3 from private.bim_workspaces where id=:'workspace')
  and (select mode='closed' and not available from private.beta_features where feature_key='plan_bim_import')
  and not exists(select from private.beta_features where feature_key='plan_bim_export'),
  'only two synthetic confirmations exist and exchange remains locked');

rollback;
