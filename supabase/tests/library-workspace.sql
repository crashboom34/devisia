\set ON_ERROR_STOP on
begin;
set local statement_timeout='30s';

create function pg_temp.library_verify(ok boolean,label text) returns text language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'Library workspace test failed: %',label; end if;
  return 'OK library workspace '||label;
end;
$$;

select md5(to_jsonb(estimate)::text) quote_hash from public.estimates estimate
where id='16800000-0000-4000-b000-000000000001' \gset

select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
select public.get_work_library('13700000-0000-4000-9000-000000000002') initial \gset
select pg_temp.library_verify(
  (:'initial')::jsonb->>'projectId'='13700000-0000-4000-9000-000000000002'
  and (:'initial')::jsonb->>'organizationId'='13700000-0000-4000-8000-000000000002'
  and (:'initial')::jsonb->>'revision'='0' and (:'initial')::jsonb->>'canSave'='true'
  and (:'initial')::jsonb->>'asOf'='2026-12-14' and (:'initial')::jsonb->>'model'='EL-01@1'
  and (:'initial')::jsonb->'accepted'='{"number":"DEV-TCE-001","version":1,"quantity":21,"saleCents":2500}'::jsonb
  and (:'initial')::jsonb->'draft'='{"number":"DEV-OUV-002","quantity":21,"saleCents":2500,"version":null}'::jsonb
  and (:'initial')::jsonb->'versions'='[]'::jsonb
  and (:'initial')::jsonb->'applications'='[]'::jsonb
  and (:'initial')::jsonb->>'fingerprint' ~ '^[0-9a-f]{64}$',
  'initial contract and accepted source are exact');

select public.record_work_library(
  '13700000-0000-4000-9000-000000000002',0,(public.get_work_library(
    '13700000-0000-4000-9000-000000000002')->>'fingerprint'),
  'copy',null,0,null,'18800000-0000-4000-f000-000000000001') copied \gset
select pg_temp.library_verify((:'copied')::jsonb=
  '{"action":"copy","requestId":"18800000-0000-4000-f000-000000000001","version":1}'::jsonb,
  'copy receipt is exact');

select public.record_work_library(
  '13700000-0000-4000-9000-000000000002',0,(:'initial')::jsonb->>'fingerprint',
  'copy',null,0,null,'18800000-0000-4000-f000-000000000001') replay \gset
select pg_temp.library_verify((:'replay')::jsonb=(:'copied')::jsonb,
  'identical replay survives the advanced revision');

do $$
begin
  begin
    perform public.record_work_library('13700000-0000-4000-9000-000000000002',1,
      (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
      null,null,0,null,'18800000-0000-4000-f000-000000000000');
    raise exception 'Null action accepted';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.record_work_library('13700000-0000-4000-9000-000000000002',1,
      (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
      'copy',null,0,null,'00000000-0000-0000-0000-000000000000');
    raise exception 'Zero request UUID accepted';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.record_work_library('13700000-0000-4000-9000-000000000002',1,
      (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
      'apply',null,1,null,'18800000-0000-4000-f000-000000000009');
    raise exception 'Null draft accepted';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.record_work_library('13700000-0000-4000-9000-000000000002',1,
      repeat('a',64),'revise',
      '{"mechanismCents":456,"minutes":12,"hourlyCents":4600,"saleCents":2450,"priceDate":"2026-12-04","source":"Relevé atelier du 4 décembre"}'::jsonb,
      1,null,'18800000-0000-4000-f000-000000000010');
    raise exception 'Wrong fingerprint accepted';
  exception when sqlstate 'P1804' then null; end;
  begin
    perform public.record_work_library('13700000-0000-4000-9000-000000000002',1,
      (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
      'copy',null,0,null,'18800000-0000-4000-f000-000000000001');
    raise exception 'Divergent replay accepted';
  exception when sqlstate 'P1807' then null; end;
  begin
    perform public.record_work_library('13700000-0000-4000-9000-000000000002',1,
      (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
      'copy',null,0,null,'18800000-0000-4000-f000-000000000011');
    raise exception 'Second organization copy accepted';
  exception when unique_violation then null; end;
  begin
    perform public.record_work_library('13700000-0000-4000-9000-000000000002',0,
      (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
      'copy',null,0,null,'18800000-0000-4000-f000-000000000002');
    raise exception 'Stale copy accepted';
  exception when sqlstate 'P1801' or unique_violation then null; end;
  begin
    perform public.record_work_library('13700000-0000-4000-9000-000000000002',1,
      (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
      'apply',null,1,'DEV-OUV-002','18800000-0000-4000-f000-000000000003');
    raise exception 'Stale common price applied';
  exception when sqlstate 'P1805' then null; end;
  begin
    perform public.record_work_library('13700000-0000-4000-9000-000000000002',1,
      (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
      'revise','{"mechanismCents":456,"minutes":12,"hourlyCents":4600,"saleCents":2450,"priceDate":"2026-01-15","source":"Ancienne fiche atelier"}'::jsonb,
      1,null,'18800000-0000-4000-f000-000000000004');
    raise exception 'Stale revision price accepted';
  exception when sqlstate 'P1805' then null; end;
  begin
    perform public.record_work_library('13700000-0000-4000-9000-000000000002',1,
      (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
      'revise','{"mechanismCents":456,"minutes":12,"hourlyCents":4600,"saleCents":2450,"priceDate":"2026-12-04","source":"Bad\nsource"}'::jsonb,
      1,null,'18800000-0000-4000-f000-000000000005');
    raise exception 'Control character accepted';
  exception when sqlstate '22023' then null; end;
end;
$$;

select public.record_work_library(
  '13700000-0000-4000-9000-000000000002',1,
  (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
  'revise','{"mechanismCents":456,"minutes":12,"hourlyCents":4600,"saleCents":2450,"priceDate":"2026-12-04","source":"Relevé atelier du 4 décembre"}'::jsonb,
  1,null,'18800000-0000-4000-f000-000000000101');

select public.record_work_library(
  '13700000-0000-4000-9000-000000000002',2,
  (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
  'apply',null,2,'DEV-OUV-002','18800000-0000-4000-f000-000000000102');

do $$
begin
  begin
    perform public.record_work_library('13700000-0000-4000-9000-000000000002',3,
      (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
      'apply',null,2,'DEV-OUV-002','18800000-0000-4000-f000-000000000103');
    raise exception 'Immediate duplicate application accepted';
  exception when sqlstate 'P1806' then null; end;
  begin
    perform public.record_work_library('13700000-0000-4000-9000-000000000002',3,
      (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
      'apply',null,2,'DEV-TCE-001','18800000-0000-4000-f000-000000000104');
    raise exception 'Accepted quote selected as draft';
  exception when sqlstate '22023' then null; end;
end;
$$;

select public.record_work_library(
  '13700000-0000-4000-9000-000000000002',3,
  (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
  'revise','{"mechanismCents":500,"minutes":10,"hourlyCents":4700,"saleCents":2600,"priceDate":"2026-12-10","source":"Contrôle atelier du 10 décembre"}'::jsonb,
  2,null,'18800000-0000-4000-f000-000000000105');
select public.record_work_library(
  '13700000-0000-4000-9000-000000000002',4,
  (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
  'apply',null,3,'DEV-OUV-002','18800000-0000-4000-f000-000000000106');
select public.record_work_library(
  '13700000-0000-4000-9000-000000000002',5,
  (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
  'apply',null,2,'DEV-OUV-002','18800000-0000-4000-f000-000000000107');

select public.get_work_library('13700000-0000-4000-9000-000000000002') final_view \gset
select pg_temp.library_verify(
  (:'final_view')::jsonb->>'revision'='6'
  and jsonb_array_length((:'final_view')::jsonb->'versions')=3
  and jsonb_array_length((:'final_view')::jsonb->'applications')=3
  and (:'final_view')::jsonb->'draft'='{"number":"DEV-OUV-002","quantity":21,"saleCents":2450,"version":2}'::jsonb
  and (select array_agg((entry->>'version')::integer order by ordinality)=array[1,2,3]
    from jsonb_array_elements((:'final_view')::jsonb->'versions') with ordinality item(entry,ordinality))
  and (select array_agg((entry->>'version')::integer order by ordinality)=array[2,3,2]
    from jsonb_array_elements((:'final_view')::jsonb->'applications') with ordinality item(entry,ordinality))
  and (:'final_view')::jsonb->'applications' @> '[
    {"version":2,"saleCents":2450,"costCents":29946},
    {"version":3,"saleCents":2600,"costCents":28000}]'::jsonb,
  'copy, revisions and rollback application retain exact costs and order');

select public.get_work_library('18800000-0000-4000-9000-000000000002') second_view \gset
select pg_temp.library_verify(
  (:'second_view')::jsonb->>'revision'='3'
  and jsonb_array_length((:'second_view')::jsonb->'versions')=3
  and (:'second_view')::jsonb->'applications'='[]'::jsonb
  and (:'second_view')::jsonb->'draft'='{"number":"DEV-OUV-002","quantity":21,"saleCents":2500,"version":null}'::jsonb
  and (:'second_view')::jsonb->>'fingerprint'<>(:'final_view')::jsonb->>'fingerprint',
  'organization versions are shared while project applications stay private');
reset role;

select pg_temp.library_verify(
  (select model_key='EL-01@1' and mechanism_cents=480 and minutes=15 and hourly_cents=4600
    and sale_cents=2500 and price_date=date '2026-01-15' and source='Fiche commune EL-01 v1'
    from private.work_library_common_models)
  and (select count(*)=3 and max(version)=3 from private.work_library_versions
    where organization_id='13700000-0000-4000-8000-000000000002')
  and (select count(*)=3 and array_agg(application_order order by application_order)=array[1,2,3]
    from private.work_library_applications where workspace_id='18800000-0000-4000-a000-000000000001')
  and (select count(*)=6 from private.work_library_requests)
  and (select md5(to_jsonb(estimate)::text)=:'quote_hash' from public.estimates estimate
    where id='16800000-0000-4000-b000-000000000001')
  and not exists(select from public.estimates where estimate_number='DEV-OUV-002')
  and (select count(*)=0 from public.job_cost_entries),
  'common model and accepted quote are immutable and no financial row is created');

select pg_temp.library_verify(
  private.work_library_parameters_valid(
    '{"mechanismCents":1,"minutes":1,"hourlyCents":1,"saleCents":1,"priceDate":"2026-12-14","source":"Test valide"}'::jsonb)
  and not private.work_library_parameters_valid(
    '{"mechanismCents":1.0,"minutes":1,"hourlyCents":1,"saleCents":1,"priceDate":"2026-12-14","source":"Test valide"}'::jsonb)
  and not private.work_library_parameters_valid(
    jsonb_build_object('mechanismCents',1,'minutes',1,'hourlyCents',1,'saleCents',1,
      'priceDate','2026-12-14','source',chr(160)||'Test invalide'))
  and not private.work_library_parameters_valid(
    jsonb_build_object('mechanismCents',1,'minutes',1,'hourlyCents',1,'saleCents',1,
      'priceDate','2026-12-14','source','Test'||chr(8232)||'invalide'))
  and not private.work_library_parameters_valid(
    jsonb_build_object('mechanismCents',1,'minutes',1,'hourlyCents',1,'saleCents',1,
      'priceDate','2026-12-14','source','Test'||chr(127)||'invalide'))
  and private.work_library_parameters_valid(
    jsonb_build_object('mechanismCents',1,'minutes',1,'hourlyCents',1,'saleCents',1,
      'priceDate','2026-12-14','source','🔧abc'))
  and not private.work_library_parameters_valid(
    jsonb_build_object('mechanismCents',1,'minutes',1,'hourlyCents',1,'saleCents',1,
      'priceDate','2026-12-14','source',chr(65279)||'Test invalide'))
  and not private.work_library_parameters_valid(
    jsonb_build_object('mechanismCents',1,'minutes',1,'hourlyCents',1,'saleCents',1,
      'priceDate','2026-12-14','source','Test'||chr(128)||'invalide'))
  and not private.work_library_parameters_valid(
    jsonb_build_object('mechanismCents',1,'minutes',1,'hourlyCents',1,'saleCents',1,
      'priceDate','2026-12-14','source','Test<invalide')),
  'integer JSON and Unicode provenance guards mirror the client');

select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000005","role":"authenticated"}',true);
set local role authenticated;
do $$
begin
  begin
    perform public.get_work_library('13700000-0000-4000-9000-000000000002');
    raise exception 'Ordinary member read private library prices';
  exception when insufficient_privilege then null; end;
  begin
    perform count(*) from private.work_library_versions;
    raise exception 'Ordinary member read private library table';
  exception when insufficient_privilege then null; end;
  if public.get_work_library('15800000-0000-4000-9000-000000000005') is not null then
    raise exception 'Common member crossed library organizations';
  end if;
end;
$$;
reset role;

select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
do $$ begin
  begin
    perform public.get_work_library('13700000-0000-4000-9000-000000000002');
    raise exception 'Bare super-admin read private library';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

savepoint write_stop;
update private.work_library_settings set write_enabled=false where id;
select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
select pg_temp.library_verify((public.get_work_library('13700000-0000-4000-9000-000000000002')->>'canSave')::boolean=false,
  'write stop keeps history readable');
do $$ begin
  begin
    perform public.record_work_library('13700000-0000-4000-9000-000000000002',6,
      (public.get_work_library('13700000-0000-4000-9000-000000000002')->>'fingerprint'),
      'apply',null,3,'DEV-OUV-002','18800000-0000-4000-f000-000000000201');
    raise exception 'Write stop accepted application';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback to write_stop;

savepoint read_stop;
update private.work_library_settings set read_enabled=false where id;
select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
select pg_temp.library_verify(public.get_work_library('13700000-0000-4000-9000-000000000002') is null,
  'read stop hides library');
reset role;
rollback to read_stop;

savepoint quote_drift;
update private.work_library_workspaces
set accepted_item_id='18800000-0000-4000-c000-000000000099'
where id='18800000-0000-4000-a000-000000000001';
select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
select pg_temp.library_verify(public.get_work_library('13700000-0000-4000-9000-000000000002') is null,
  'accepted quote line-link drift closes reading');
do $$ begin
  begin
    perform public.record_work_library('13700000-0000-4000-9000-000000000002',6,repeat('a',64),
      'apply',null,3,'DEV-OUV-002','18800000-0000-4000-f000-000000000202');
    raise exception 'Accepted quote line-link drift allowed application';
  exception when sqlstate 'P1803' then null; end;
end $$;
reset role;
rollback to quote_drift;

savepoint missing_workspace;
delete from private.work_library_workspaces where id='18800000-0000-4000-a000-000000000002';
select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
do $$ begin
  begin
    perform public.record_work_library('18800000-0000-4000-9000-000000000002',3,repeat('a',64),
      'copy',null,0,null,'18800000-0000-4000-f000-000000000203');
    raise exception 'Missing workspace accepted write';
  exception when sqlstate 'P1802' then null; end;
end $$;
reset role;
rollback to missing_workspace;

select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
select pg_temp.library_verify(public.get_supplier_workspace('13700000-0000-4000-9000-000000000002') is null
  and public.get_project_tce_workspace('13700000-0000-4000-9000-000000000002') is null,
  'independent library grants no Supplier or TCE access');
reset role;

\echo OK library workspace contract, versioning, isolation, stops and source integrity
rollback;
