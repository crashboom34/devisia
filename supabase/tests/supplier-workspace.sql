\set ON_ERROR_STOP on
begin;
set local statement_timeout='30s';

create function pg_temp.supplier_verify(ok boolean,label text) returns text language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'Supplier workspace test failed: %',label; end if;
  return 'OK supplier workspace '||label;
end;
$$;

select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
select public.get_supplier_workspace('13700000-0000-4000-9000-000000000002') as initial \gset

select pg_temp.supplier_verify(
  (:'initial')::jsonb->>'projectId'='13700000-0000-4000-9000-000000000002'
  and (:'initial')::jsonb->>'organizationId'='13700000-0000-4000-8000-000000000002'
  and (:'initial')::jsonb->>'revision'='0' and (:'initial')::jsonb->>'canSave'='true'
  and (:'initial')::jsonb->'need'='{"code":"EL-01","quantity":21,"quote":"DEV-TCE-001","version":1}'::jsonb
  and (:'initial')::jsonb->>'fingerprint'='eeee03d2f988edad58078ef7deb40eea2a0957e011d7a1a40b6b87a0732f2b60'
  and jsonb_array_length((:'initial')::jsonb->'sources')=5
  and (:'initial')::jsonb->'history'='[]'::jsonb,
  'initial need, fingerprint and empty history are exact');

select pg_temp.supplier_verify(
  (select array_agg(source->>'code' order by source->>'code')=array['A','B','C','F','X']
   from jsonb_array_elements((:'initial')::jsonb->'sources') source)
  and (:'initial')::jsonb->'sources' @> '[
    {"code":"A","documentVersionId":"17800000-0000-4000-c000-000000000001","sha256":"3b4bc48ec2340edaf0328a3ba61fd21c095613df529ce44b73bdf101cd168fe2","bytes":1772,"page":1},
    {"code":"B","documentVersionId":"17800000-0000-4000-c000-000000000002","sha256":"165724e4399ed1521d942082fb2173172bdac5c3e79abc006fdb1f9a3aa0e0ed","bytes":1776,"page":1},
    {"code":"C","documentVersionId":"17800000-0000-4000-c000-000000000003","sha256":"d8296feba6b248a5b2b96010ed5af1b650aae6e7bc8b7ebaf09f87c943ae9fd2","bytes":1773,"page":1},
    {"code":"F","documentVersionId":"17800000-0000-4000-c000-000000000004","sha256":"f5b4714fb2bb62a8798043443c88c1b7c537c4f2ad512bf633f4c0f0a8739b7e","bytes":1779,"page":1},
    {"code":"X","documentVersionId":"17800000-0000-4000-c000-000000000005","sha256":"f61f0558a6e2be6a78d7c47369c5ba9bc7368b2989ff555630c982ee7e2c846d","bytes":1777,"page":1}]'::jsonb,
  'five exact clean document versions are exposed');

do $$
begin
  begin
    perform public.approve_supplier_document(
      '13700000-0000-4000-9000-000000000002',0,
      'eeee03d2f988edad58078ef7deb40eea2a0957e011d7a1a40b6b87a0732f2b60',
      '17800000-0000-4000-c000-000000000003',
      'd8296feba6b248a5b2b96010ed5af1b650aae6e7bc8b7ebaf09f87c943ae9fd2',4800,-10,
      '17800000-0000-4000-f000-000000000001');
    raise exception 'Credit accepted before invoice';
  exception when sqlstate 'P1706' then null; end;
  begin
    perform public.approve_supplier_document(
      '13700000-0000-4000-9000-000000000002',0,repeat('e',64),
      '17800000-0000-4000-c000-000000000002',
      '165724e4399ed1521d942082fb2173172bdac5c3e79abc006fdb1f9a3aa0e0ed',645,0,
      '17800000-0000-4000-f000-000000000002');
    raise exception 'Wrong source fingerprint accepted';
  exception when sqlstate 'P1704' then null; end;
  begin
    perform public.approve_supplier_document(
      '13700000-0000-4000-9000-000000000002',0,
      'eeee03d2f988edad58078ef7deb40eea2a0957e011d7a1a40b6b87a0732f2b60',
      '17800000-0000-4000-c000-000000000002',
      '165724e4399ed1521d942082fb2173172bdac5c3e79abc006fdb1f9a3aa0e0ed',644,0,
      '17800000-0000-4000-f000-000000000003');
    raise exception 'Wrong manual confirmation accepted';
  exception when sqlstate 'P1705' then null; end;
  begin
    perform public.approve_supplier_document(
      '13700000-0000-4000-9000-000000000002',0,'bad',
      '17800000-0000-4000-c000-000000000002',repeat('a',64),645,0,
      '17800000-0000-4000-f000-000000000004');
    raise exception 'Malformed input accepted';
  exception when sqlstate '22023' then null; end;
end;
$$;

select public.approve_supplier_document(
  '13700000-0000-4000-9000-000000000002',0,
  'eeee03d2f988edad58078ef7deb40eea2a0957e011d7a1a40b6b87a0732f2b60',
  '17800000-0000-4000-c000-000000000001',
  '3b4bc48ec2340edaf0328a3ba61fd21c095613df529ce44b73bdf101cd168fe2',4800,0,
  '17800000-0000-4000-f000-000000000101') as approved_a \gset

select pg_temp.supplier_verify((:'approved_a')::jsonb=
  '{"code":"A","revision":1,"requestId":"17800000-0000-4000-f000-000000000101"}'::jsonb,
  'first approval receipt is exact');

select public.approve_supplier_document(
  '13700000-0000-4000-9000-000000000002',0,
  'eeee03d2f988edad58078ef7deb40eea2a0957e011d7a1a40b6b87a0732f2b60',
  '17800000-0000-4000-c000-000000000001',
  '3b4bc48ec2340edaf0328a3ba61fd21c095613df529ce44b73bdf101cd168fe2',4800,0,
  '17800000-0000-4000-f000-000000000101') as replay_a \gset
select pg_temp.supplier_verify((:'replay_a')::jsonb=(:'approved_a')::jsonb,
  'identical request replay is idempotent');

do $$
begin
  begin
    perform public.approve_supplier_document(
      '13700000-0000-4000-9000-000000000002',0,
      'eeee03d2f988edad58078ef7deb40eea2a0957e011d7a1a40b6b87a0732f2b60',
      '17800000-0000-4000-c000-000000000001',
      '3b4bc48ec2340edaf0328a3ba61fd21c095613df529ce44b73bdf101cd168fe2',4801,0,
      '17800000-0000-4000-f000-000000000101');
    raise exception 'Divergent request replay accepted';
  exception when sqlstate 'P1707' then null; end;
  begin
    perform public.approve_supplier_document(
      '13700000-0000-4000-9000-000000000002',0,
      'eeee03d2f988edad58078ef7deb40eea2a0957e011d7a1a40b6b87a0732f2b60',
      '17800000-0000-4000-c000-000000000002',
      '165724e4399ed1521d942082fb2173172bdac5c3e79abc006fdb1f9a3aa0e0ed',645,0,
      '17800000-0000-4000-f000-000000000102');
    raise exception 'Stale revision accepted';
  exception when sqlstate 'P1701' then null; end;
  begin
    perform public.approve_supplier_document(
      '13700000-0000-4000-9000-000000000002',1,
      'eeee03d2f988edad58078ef7deb40eea2a0957e011d7a1a40b6b87a0732f2b60',
      '17800000-0000-4000-c000-000000000001',
      '3b4bc48ec2340edaf0328a3ba61fd21c095613df529ce44b73bdf101cd168fe2',4800,0,
      '17800000-0000-4000-f000-000000000103');
    raise exception 'Duplicate document/content approved twice';
  exception when unique_violation then null; end;
end;
$$;

select public.approve_supplier_document('13700000-0000-4000-9000-000000000002',1,
  'eeee03d2f988edad58078ef7deb40eea2a0957e011d7a1a40b6b87a0732f2b60',
  '17800000-0000-4000-c000-000000000002','165724e4399ed1521d942082fb2173172bdac5c3e79abc006fdb1f9a3aa0e0ed',645,0,
  '17800000-0000-4000-f000-000000000104');
select public.approve_supplier_document('13700000-0000-4000-9000-000000000002',2,
  'eeee03d2f988edad58078ef7deb40eea2a0957e011d7a1a40b6b87a0732f2b60',
  '17800000-0000-4000-c000-000000000004','f5b4714fb2bb62a8798043443c88c1b7c537c4f2ad512bf633f4c0f0a8739b7e',4800,20,
  '17800000-0000-4000-f000-000000000105');
select public.approve_supplier_document('13700000-0000-4000-9000-000000000002',3,
  'eeee03d2f988edad58078ef7deb40eea2a0957e011d7a1a40b6b87a0732f2b60',
  '17800000-0000-4000-c000-000000000003','d8296feba6b248a5b2b96010ed5af1b650aae6e7bc8b7ebaf09f87c943ae9fd2',4800,-10,
  '17800000-0000-4000-f000-000000000106');
select public.approve_supplier_document('13700000-0000-4000-9000-000000000002',4,
  'eeee03d2f988edad58078ef7deb40eea2a0957e011d7a1a40b6b87a0732f2b60',
  '17800000-0000-4000-c000-000000000005','f61f0558a6e2be6a78d7c47369c5ba9bc7368b2989ff555630c982ee7e2c846d',500,0,
  '17800000-0000-4000-f000-000000000107');

select public.get_supplier_workspace('13700000-0000-4000-9000-000000000002') as final_workspace \gset
select pg_temp.supplier_verify(
  (:'final_workspace')::jsonb->>'revision'='5'
  and (:'final_workspace')::jsonb->>'canSave'='false'
  and jsonb_array_length((:'final_workspace')::jsonb->'history')=5
  and (select array_agg((entry->>'revision')::integer order by ordinality)=array[1,2,3,4,5]
    from jsonb_array_elements((:'final_workspace')::jsonb->'history') with ordinality item(entry,ordinality))
  and (:'final_workspace')::jsonb->'history' @> '[
    {"code":"A","revision":1,"received":0,"unitCents":4800},
    {"code":"B","revision":2,"received":0,"unitCents":645},
    {"code":"F","revision":3,"received":20,"unitCents":4800},
    {"code":"C","revision":4,"received":-10,"unitCents":4800},
    {"code":"X","revision":5,"received":0,"unitCents":500}]'::jsonb
  and not exists(select from jsonb_array_elements((:'final_workspace')::jsonb->'history') entry
    where entry->>'approvedAt' is null),
  'five approvals are chronological and final workspace is read-only');
reset role;

select pg_temp.supplier_verify(
  (select sum(received)=10 and bool_and(payment_status='none') from private.supplier_approvals)
  and (select related_approval_id=(select id from private.supplier_approvals where code='F')
    from private.supplier_approvals where code='C')
  and (select count(*)=0 from public.job_cost_entries)
  and (select current_revision=0 from private.tce_workspaces where id='16800000-0000-4000-a000-000000000001')
  and (select quote_status='accepted' and revision=1 from public.estimates
    where id='16800000-0000-4000-b000-000000000001'),
  'receipt net is ten, payment absent, and quote TCE accounting stay untouched');

select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000005","role":"authenticated"}',true);
set local role authenticated;
do $$
begin
  begin
    perform public.get_supplier_workspace('13700000-0000-4000-9000-000000000002');
    raise exception 'Employee read private supplier costs';
  exception when insufficient_privilege then null; end;
  begin
    perform count(*) from private.supplier_approvals;
    raise exception 'Employee read supplier table directly';
  exception when insufficient_privilege then null; end;
  if (select count(*) from storage.objects where bucket_id='project-plans'
      and name like '%/17800000-0000-4000-c000-%')<>0 then
    raise exception 'Employee read private object catalogue';
  end if;
  if exists(select from public.plan_documents where id::text like '17800000-%'
      and original_file_name !~ '^supplier-[abcfx]\.pdf$') then
    raise exception 'Public plan metadata leaked a non-generic supplier name';
  end if;
  if public.get_supplier_workspace('15800000-0000-4000-9000-000000000005') is not null then
    raise exception 'Common member crossed supplier organizations';
  end if;
end;
$$;
reset role;

savepoint stops;
update private.supplier_settings set write_enabled=false where id;
select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
select public.get_supplier_workspace('13700000-0000-4000-9000-000000000002') as read_only \gset
select pg_temp.supplier_verify((:'read_only')::jsonb->>'canSave'='false'
  and jsonb_array_length((:'read_only')::jsonb->'history')=5,
  'write stop keeps validated history readable');
do $$ begin
  begin
    perform public.approve_supplier_document('13700000-0000-4000-9000-000000000002',5,
      'eeee03d2f988edad58078ef7deb40eea2a0957e011d7a1a40b6b87a0732f2b60',
      '17800000-0000-4000-c000-000000000005','f61f0558a6e2be6a78d7c47369c5ba9bc7368b2989ff555630c982ee7e2c846d',500,0,
      '17800000-0000-4000-f000-000000000201');
    raise exception 'Write stop accepted approval';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback to stops;

savepoint invalid_scan;
update private.plan_scan_jobs set status='retry' where version_id='17800000-0000-4000-c000-000000000002';
select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
select pg_temp.supplier_verify(public.get_supplier_workspace('13700000-0000-4000-9000-000000000002') is null,
  'invalidated scan closes reading');
do $$ begin
  begin
    perform public.approve_supplier_document('13700000-0000-4000-9000-000000000002',5,
      'eeee03d2f988edad58078ef7deb40eea2a0957e011d7a1a40b6b87a0732f2b60',
      '17800000-0000-4000-c000-000000000005','f61f0558a6e2be6a78d7c47369c5ba9bc7368b2989ff555630c982ee7e2c846d',500,0,
      '17800000-0000-4000-f000-000000000202');
    raise exception 'Invalidated scan accepted approval';
  exception when sqlstate 'P1703' then null; end;
end $$;
reset role;
rollback to invalid_scan;

savepoint parent_stops;
update private.bim_settings set reconstruction_enabled=false where id;
select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
select pg_temp.supplier_verify(public.get_supplier_workspace('13700000-0000-4000-9000-000000000002') is null,
  'BIM parent stop closes supplier reading');
reset role;
rollback to parent_stops;

savepoint read_stop;
update private.supplier_settings set read_enabled=false where id;
select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
select pg_temp.supplier_verify(public.get_supplier_workspace('13700000-0000-4000-9000-000000000002') is null,
  'read stop hides supplier workspace');
reset role;
rollback to read_stop;

select pg_temp.supplier_verify(
  (select count(*)=3 from pg_constraint where conrelid='private.supplier_sources'::regclass
    and contype='u' and conname in ('supplier_sources_organization_id_document_version_id_key',
      'supplier_sources_organization_id_sha256_hex_key',
      'supplier_sources_organization_id_supplier_kind_document_num_key'))
  and (select count(*)=3 from pg_constraint where conrelid='private.supplier_approvals'::regclass
    and contype='u' and conname in ('supplier_approvals_organization_id_document_version_id_key',
      'supplier_approvals_organization_id_sha256_hex_key',
      'supplier_approvals_organization_id_supplier_kind_document_n_key')),
  'tenant-scoped version, content and piece duplicate guards exist');

\echo OK supplier workspace contract, approvals, isolation, stops and negative cases
rollback;
