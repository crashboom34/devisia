\set ON_ERROR_STOP on
/* Reference history and independent server close snapshot. */
begin;
set local statement_timeout='30s';
select set_config('request.jwt.claims','{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
create temp table source_guard(payload text not null) on commit drop;
insert into source_guard select md5(jsonb_build_object(
  'jobs',(select jsonb_agg(to_jsonb(x) order by x.id) from public.jobs x),
  'budgets',(select jsonb_agg(to_jsonb(x) order by x.id) from public.job_budget_snapshots x),
  'employees',(select jsonb_agg(to_jsonb(x) order by x.id) from public.employees x),
  'times',(select jsonb_agg(to_jsonb(x) order by x.id) from public.time_entries x),
  'costs',(select jsonb_agg(to_jsonb(x) order by x.id) from public.job_cost_entries x),
  'changes',(select jsonb_agg(to_jsonb(x) order by x.id) from public.job_change_orders x),
  'quotes',(select jsonb_agg(to_jsonb(x) order by x.id) from public.estimates x))::text);
set local role authenticated;
create function pg_temp.erp_record(a text,p jsonb,r uuid) returns jsonb language plpgsql as $$
declare w jsonb; begin
  w:=public.get_erp_workspace('13700000-0000-4000-9000-000000000002');
  return public.record_erp_event('13700000-0000-4000-9000-000000000002',(w->>'revision')::int,w->>'fingerprint',a,p,r);
end $$;

do $$ declare w jsonb; begin
  w:=public.get_erp_workspace('13700000-0000-4000-9000-000000000002');
  begin
    perform public.record_erp_event('13700000-0000-4000-9000-000000000002',0,w->>'fingerprint',
      'issue','{"quantity":1}','20800000-0000-4000-9000-000000000101');
    raise exception 'issue before receipt accepted';
  exception when sqlstate 'P2007' then null; end;
  begin
    perform public.record_erp_event('13700000-0000-4000-9000-000000000002',0,w->>'fingerprint',
      'close',null,'20800000-0000-4000-9000-000000000102');
    raise exception 'null payload accepted';
  exception when sqlstate '22023' then null; end;
end $$;

reset role;
do $$ declare
  columns text[]:=array['plan_enabled','time_enabled','stock_enabled','review_enabled','central_enabled'];
  actions text[]:=array['schedule','time','order','approve','simulate'];
  payloads jsonb[]:=array['{"day":"2026-12-11","start":480}'::jsonb,
    '{"worker":"A","day":"2026-12-11","minutes":30}'::jsonb,'{"quantity":30}'::jsonb,
    '{"document":"AV-01"}'::jsonb,
    '{"consent":true,"transferId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}'::jsonb];
  requests uuid[]:=array['20800000-0000-4000-9000-000000000111','20800000-0000-4000-9000-000000000112',
    '20800000-0000-4000-9000-000000000113','20800000-0000-4000-9000-000000000114',
    '20800000-0000-4000-9000-000000000115']::uuid[];
  i integer; w jsonb;
begin
  for i in 1..5 loop
    execute format('update private.erp_settings set %I=false where id',columns[i]);
    w:=public.get_erp_workspace('13700000-0000-4000-9000-000000000002');
    begin
      perform public.record_erp_event('13700000-0000-4000-9000-000000000002',0,w->>'fingerprint',
        actions[i],payloads[i],requests[i]);
      raise exception 'disabled ERP module accepted %',actions[i];
    exception when insufficient_privilege then null; end;
    execute format('update private.erp_settings set %I=true where id',columns[i]);
  end loop;
  update private.erp_settings set read_enabled=false where id;
  if public.get_erp_workspace('13700000-0000-4000-9000-000000000002') is not null then
    raise exception 'ERP read stop leaked workspace'; end if;
  begin
    perform public.record_erp_event('13700000-0000-4000-9000-000000000002',0,
      repeat('a',64),'schedule','{"day":"2026-12-11","start":480}',
      '20800000-0000-4000-9000-000000000116');
    raise exception 'ERP read stop accepted event';
  exception when insufficient_privilege then null; end;
  update private.erp_settings set read_enabled=true where id;
end $$;
set local role authenticated;

-- Independent rate date: A costs 4800 on 14 December, without changing public time rows.
do $$ declare w jsonb; receipt jsonb; begin
  w:=public.get_erp_workspace('18800000-0000-4000-9000-000000000002');
  perform public.record_erp_event('18800000-0000-4000-9000-000000000002',0,w->>'fingerprint',
    'schedule','{"day":"2026-12-14","start":480}','20800000-0000-4000-9002-000000000001');
  w:=public.get_erp_workspace('18800000-0000-4000-9000-000000000002');
  receipt:=public.record_erp_event('18800000-0000-4000-9000-000000000002',1,w->>'fingerprint',
    'time','{"worker":"A","day":"2026-12-14","minutes":30}','20800000-0000-4000-9002-000000000002');
end $$;

select pg_temp.erp_record('schedule','{"day":"2026-12-11","start":480}','20800000-0000-4000-9001-000000000001');
select pg_temp.erp_record('approve','{"document":"AV-01"}','20800000-0000-4000-9001-000000000002');
select pg_temp.erp_record('time','{"worker":"A","day":"2026-12-11","minutes":195}','20800000-0000-4000-9001-000000000003');
select pg_temp.erp_record('correct','{"worker":"A","day":"2026-12-11","minutes":180,"reason":"pause"}','20800000-0000-4000-9001-000000000004');
select pg_temp.erp_record('time','{"worker":"B","day":"2026-12-11","minutes":180}','20800000-0000-4000-9001-000000000005');
select pg_temp.erp_record('order','{"quantity":30}','20800000-0000-4000-9001-000000000006');
do $$ declare w jsonb; begin
  w:=public.get_erp_workspace('18800000-0000-4000-9000-000000000002');
  begin perform public.record_erp_event('18800000-0000-4000-9000-000000000002',2,w->>'fingerprint',
    'receive','{"quantity":30}','20800000-0000-4000-9002-000000000101');
    raise exception 'other project received foreign order'; exception when sqlstate 'P2007' then null; end;
end $$;
select pg_temp.erp_record('receive','{"quantity":30}','20800000-0000-4000-9001-000000000007');

-- Cumulative flow can exceed the physical capacity while every current balance remains bounded.
savepoint cumulative_cycle;
select pg_temp.erp_record('reserve','{"quantity":30}','20800000-0000-4000-9003-000000000001');
select pg_temp.erp_record('issue','{"quantity":30}','20800000-0000-4000-9003-000000000002');
select pg_temp.erp_record('return','{"quantity":30}','20800000-0000-4000-9003-000000000003');
do $$ declare w jsonb; begin
  w:=public.get_erp_workspace('13700000-0000-4000-9000-000000000002');
  begin perform public.record_erp_event('13700000-0000-4000-9000-000000000002',10,w->>'fingerprint',
    'return','{"quantity":1}','20800000-0000-4000-9003-000000000004');
    raise exception 'return exceeded net issue'; exception when sqlstate 'P2007' then null; end;
end $$;
select pg_temp.erp_record('reserve','{"quantity":23}','20800000-0000-4000-9003-000000000005');
select pg_temp.erp_record('issue','{"quantity":23}','20800000-0000-4000-9003-000000000006');
reset role;
do $$ begin
  if not exists(select from private.erp_workspaces
    where project_id='13700000-0000-4000-9000-000000000002'
      and own_issued=53 and own_returned=30 and own_reserved=0
      and own_issued-own_returned=23)
     or not exists(select from private.erp_stock_states
       where organization_id='13700000-0000-4000-8000-000000000002'
         and physical=7 and reserved_total=0) then
    raise exception 'cumulative stock cycle invariant failed'; end if;
end $$;
rollback to savepoint cumulative_cycle;
set local role authenticated;
do $$ declare w jsonb; main_view jsonb; begin
  w:=public.get_erp_workspace('18800000-0000-4000-9000-000000000002');
  begin perform public.record_erp_event('18800000-0000-4000-9000-000000000002',2,w->>'fingerprint',
    'count','{"quantity":30}','20800000-0000-4000-9002-000000000102');
    raise exception 'other project counted without own receipt'; exception when sqlstate 'P2007' then null; end;
  perform public.record_erp_event('18800000-0000-4000-9000-000000000002',2,w->>'fingerprint',
    'reserve','{"quantity":3}','20800000-0000-4000-9002-000000000003');
  main_view:=public.get_erp_workspace('13700000-0000-4000-9000-000000000002');
  if (main_view->'stock'->>'reserved')::int<>3
     or exists(select from jsonb_array_elements(main_view->'events') event
       where event->>'action' in ('reserve','release')) then
    raise exception 'ERP did not expose only aggregate organization reservation'; end if;
  w:=public.get_erp_workspace('18800000-0000-4000-9000-000000000002');
  perform public.record_erp_event('18800000-0000-4000-9000-000000000002',3,w->>'fingerprint',
    'release','{"quantity":3}','20800000-0000-4000-9002-000000000004');
end $$;
select pg_temp.erp_record('reserve','{"quantity":25}','20800000-0000-4000-9001-000000000008');
select pg_temp.erp_record('issue','{"quantity":25}','20800000-0000-4000-9001-000000000009');
select pg_temp.erp_record('return','{"quantity":2}','20800000-0000-4000-9001-000000000010');
do $$ declare w jsonb; begin
  w:=public.get_erp_workspace('13700000-0000-4000-9000-000000000002');
  begin perform public.record_erp_event('13700000-0000-4000-9000-000000000002',10,w->>'fingerprint',
    'reserve','{"quantity":8}','20800000-0000-4000-9001-000000000110');
    raise exception 'reserved plus net issue exceeded thirty'; exception when sqlstate 'P2007' then null; end;
end $$;
select pg_temp.erp_record('count','{"quantity":7}','20800000-0000-4000-9001-000000000011');
select pg_temp.erp_record('document','{"document":"FA-01"}','20800000-0000-4000-9001-000000000012');
select pg_temp.erp_record('document','{"document":"BT-01"}','20800000-0000-4000-9001-000000000013');
create temp table replay_close(fingerprint text not null) on commit drop;
insert into replay_close select public.get_erp_workspace('13700000-0000-4000-9000-000000000002')->>'fingerprint';
select pg_temp.erp_record('close','{"confirmed":true}','20800000-0000-4000-9001-000000000014');
create temp table replay_sim(fingerprint text not null,transfer_id text not null) on commit drop;
insert into replay_sim select public.get_erp_workspace('13700000-0000-4000-9000-000000000002')->>'fingerprint',
  encode(pg_catalog.sha256(convert_to('devisia-central-test-v1|13700000-0000-4000-9000-000000000002|14','UTF8')),'hex');
select pg_temp.erp_record('simulate',jsonb_build_object('consent',true,'transferId',
  encode(pg_catalog.sha256(convert_to('devisia-central-test-v1|13700000-0000-4000-9000-000000000002|14','UTF8')),'hex')),
  '20800000-0000-4000-9001-000000000015');
do $$ declare w jsonb; r replay_sim%rowtype; begin
  w:=public.get_erp_workspace('13700000-0000-4000-9000-000000000002'); select * into r from replay_sim;
  begin perform public.record_erp_event('13700000-0000-4000-9000-000000000002',15,w->>'fingerprint',
    'simulate',jsonb_build_object('consent',true,'transferId',r.transfer_id),
    '20800000-0000-4000-9001-000000000016');
    raise exception 'second Central decision accepted'; exception when sqlstate 'P2007' then null; end;
end $$;

reset role;

-- Central revocation also applies to an otherwise exact idempotent replay.
update private.beta_organization_access set revoked_at=clock_timestamp()
where feature_key='central_btp_simulation' and organization_id='13700000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ declare r replay_sim%rowtype; w jsonb; begin
  w:=public.get_erp_workspace('13700000-0000-4000-9000-000000000002');
  if w#>>'{controls,central}' is distinct from 'false' or jsonb_array_length(w->'events') is distinct from 15 then
    raise exception 'Central suspension must hide simulation and preserve history'; end if;
  select * into r from replay_sim;
  begin perform public.record_erp_event('13700000-0000-4000-9000-000000000002',14,r.fingerprint,
    'simulate',jsonb_build_object('consent',true,'transferId',r.transfer_id),
    '20800000-0000-4000-9001-000000000015');
    raise exception 'revoked Central replay accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
update private.beta_organization_access set revoked_at=null
where feature_key='central_btp_simulation' and organization_id='13700000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ declare r replay_sim%rowtype; receipt jsonb; begin
  select * into r from replay_sim;
  receipt:=public.record_erp_event('13700000-0000-4000-9000-000000000002',14,r.fingerprint,
    'simulate',jsonb_build_object('consent',true,'transferId',r.transfer_id),
    '20800000-0000-4000-9001-000000000015');
  if receipt->>'revision'<>'15' then raise exception 'Central replay receipt changed'; end if;
end $$;
reset role;
do $$ declare w jsonb; before_count integer; begin
  select count(*) into before_count from private.erp_events
    where project_id='13700000-0000-4000-9000-000000000002';
  if before_count<>15 or (select current_revision from private.erp_workspaces
      where project_id='13700000-0000-4000-9000-000000000002')<>15 then raise exception 'ERP revision journal wrong'; end if;
  if (select payload from private.erp_events where action='close') is distinct from '{"confirmed":true}'::jsonb
     or (select close_snapshot from private.erp_workspaces where project_id='13700000-0000-4000-9000-000000000002')
       is distinct from '{"soldCents":844700,"budgetCents":110796,"actualCents":114898,"varianceCents":4102,"contributionCents":729802,"complete":true,"needQuantity":23,"materialCents":11040,"laborCents":26400,"otherCents":598}'::jsonb
     or (select closed_revision from private.erp_workspaces where project_id='13700000-0000-4000-9000-000000000002')<>14 then
    raise exception 'ERP private close snapshot or exact public payload wrong'; end if;
  if (select array_agg(hourly_cents order by revision) from private.erp_events
       where project_id='13700000-0000-4000-9000-000000000002' and action in ('time','correct'))
       is distinct from array[4600,4600,4200]
     or (select hourly_cents from private.erp_events
       where project_id='18800000-0000-4000-9000-000000000002' and action='time')<>4800 then
    raise exception 'ERP historical rates wrong'; end if;
  if (select physical=7 and reserved_total=0 from private.erp_stock_states
      where organization_id='13700000-0000-4000-8000-000000000002') is not true then raise exception 'ERP stock wrong'; end if;
  begin update private.erp_events set payload=payload where project_id='13700000-0000-4000-9000-000000000002';
    raise exception 'ERP event update accepted'; exception when sqlstate '55000' then null; end;
  begin delete from private.erp_events where project_id='13700000-0000-4000-9000-000000000002';
    raise exception 'ERP event delete accepted'; exception when sqlstate '55000' then null; end;
end $$;

set local role authenticated;
do $$ declare w jsonb; replay jsonb; begin
  w:=public.get_erp_workspace('13700000-0000-4000-9000-000000000002');
  if w->'events'->13->'payload' is distinct from '{"confirmed":true}'::jsonb
     or w ? 'close_snapshot' or w::text like '%actualCents%114898%'
     or jsonb_array_length(w->'events')<>15 or (w->>'revision')::int<>15
     or (w->'stock'->>'physical')::int<>7 or (w->'stock'->>'reserved')::int<>0
     or not (w->'controls'->>'central')::boolean then
    raise exception 'ERP public workspace leaked or changed close payload'; end if;
  replay:=public.record_erp_event('13700000-0000-4000-9000-000000000002',13,
    (select fingerprint from replay_close), 'close','{"confirmed":true}',
    '20800000-0000-4000-9001-000000000014');
  if replay is distinct from '{"action":"close","requestId":"20800000-0000-4000-9001-000000000014","revision":14}'::jsonb then
    raise exception 'ERP idempotent replay receipt changed'; end if;
end $$;
reset role;

-- Re-evaluate each commercial gate, even for an already acknowledged request.
do $$ declare gate text; original jsonb; renewed jsonb; begin
  set local role authenticated;
  original:=public.get_erp_workspace('13700000-0000-4000-9000-000000000002');
  reset role;
  if original is null or original#>>'{controls,central}' is distinct from 'true' then
    raise exception 'missing initial ERP access'; end if;
  foreach gate in array array['erp_site','job_management','team_management','time_tracking','purchase_tracking'] loop
    update private.beta_organization_access set effect='deny'
      where feature_key=gate and organization_id='13700000-0000-4000-8000-000000000002' and effect='allow';
    if not found then raise exception 'missing test grant %',gate; end if;
    set local role authenticated;
    if public.get_erp_workspace('13700000-0000-4000-9000-000000000002') is not null then
      raise exception 'revoked entitlement still allowed reading %',gate; end if;
    begin
      perform public.record_erp_event('13700000-0000-4000-9000-000000000002',13,
        (select fingerprint from replay_close),'close','{"confirmed":true}',
        '20800000-0000-4000-9001-000000000014');
      raise exception 'revoked entitlement still allowed replay %',gate;
    exception when insufficient_privilege then null; end;
    reset role;
    update private.beta_organization_access set effect='allow'
      where feature_key=gate and organization_id='13700000-0000-4000-8000-000000000002' and effect='deny';
    set local role authenticated;
    renewed:=public.get_erp_workspace('13700000-0000-4000-9000-000000000002');
    if (renewed-'fingerprint') is distinct from (original-'fingerprint') then
      raise exception 'ERP history did not survive suspension of %',gate; end if;
    reset role;
  end loop;
end $$;

-- A common member cannot read costs; a super-admin without membership cannot bypass tenancy.
select set_config('request.jwt.claims','{"sub":"13700000-0000-4000-8000-000000000005","role":"authenticated"}',true);
set local role authenticated;
do $$ begin
  begin perform public.get_erp_workspace('13700000-0000-4000-9000-000000000002');
    raise exception 'ordinary member read ERP'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"13700000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
do $$ begin
  begin perform public.get_erp_workspace('13700000-0000-4000-9000-000000000002');
    raise exception 'superadmin bypassed membership'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- A global write freeze keeps the complete history readable and disables all effective controls.
update private.erp_settings set write_enabled=false where id;
select set_config('request.jwt.claims','{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
do $$ declare w jsonb; begin
  w:=public.get_erp_workspace('13700000-0000-4000-9000-000000000002');
  if (w->>'canSave')::boolean or exists(select from jsonb_each_text(w->'controls') c where c.value::boolean)
     or jsonb_array_length(w->'events')<>15 then raise exception 'write freeze lost history or controls'; end if;
  begin perform public.record_erp_event('13700000-0000-4000-9000-000000000002',15,w->>'fingerprint',
    'simulate','{"consent":true,"transferId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}',
    '20800000-0000-4000-9001-000000000099');
    raise exception 'write freeze accepted event'; exception when insufficient_privilege then null; end;
end $$;
reset role;

do $$ begin
  if (select count(*) from public.jobs)<>2 or (select count(*) from public.time_entries)<>4
     or (select count(*) from public.job_cost_entries)<>4 or (select count(*) from public.job_change_orders)<>2 then
    raise exception 'ERP altered public fixture sources'; end if;
  if (select payload from source_guard) is distinct from md5(jsonb_build_object(
    'jobs',(select jsonb_agg(to_jsonb(x) order by x.id) from public.jobs x),
    'budgets',(select jsonb_agg(to_jsonb(x) order by x.id) from public.job_budget_snapshots x),
    'employees',(select jsonb_agg(to_jsonb(x) order by x.id) from public.employees x),
    'times',(select jsonb_agg(to_jsonb(x) order by x.id) from public.time_entries x),
    'costs',(select jsonb_agg(to_jsonb(x) order by x.id) from public.job_cost_entries x),
    'changes',(select jsonb_agg(to_jsonb(x) order by x.id) from public.job_change_orders x),
    'quotes',(select jsonb_agg(to_jsonb(x) order by x.id) from public.estimates x))::text) then
    raise exception 'ERP changed immutable public source rows'; end if;
end $$;
rollback;
