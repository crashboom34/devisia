\set ON_ERROR_STOP on
/* Local-only supplier fixture. No PDF bytes, order, payment or accounting write. */
begin;
set local statement_timeout='30s';

do $$
begin
  if current_database() !~ '^devisia137_sup17_(demo|race)_[a-z0-9_]+$'
     or inet_server_addr()<>'127.0.0.1'::inet
     or current_setting('server_version_num')::integer not between 170000 and 179999 then
    raise exception 'Supplier fixture requires a disposable local PostgreSQL 17 database';
  end if;
  if not exists(select from private.supplier_settings where id and not read_enabled and not write_enabled)
     or not exists(select from private.beta_features where feature_key='supplier_analysis' and mode='closed')
     or not exists(select from private.tce_workspaces where id='16800000-0000-4000-a000-000000000001'
       and current_revision=0 and quote_id='16800000-0000-4000-b000-000000000001')
     or not exists(select from public.estimates where id='16800000-0000-4000-b000-000000000001'
       and estimate_number='DEV-TCE-001' and quote_status='accepted' and revision=1)
     or exists(select from private.supplier_workspaces) then
    raise exception 'Supplier fixture requires the pristine TCE V1.6 demonstration';
  end if;
end;
$$;

update private.supplier_settings set read_enabled=true,write_enabled=true where id;
-- Local fixture activation only. Installation and all three offers stay closed.
update private.beta_features set mode='beta' where feature_key='supplier_analysis';
insert into private.beta_organization_access(
  feature_key,organization_id,starts_at,actor_user_id,reason,legacy_beta_only
) values (
  'supplier_analysis','13700000-0000-4000-8000-000000000002',clock_timestamp()-interval '1 minute',
  '13700000-0000-4000-8000-000000000002','Disposable supplier V1.7 fixture',false
) on conflict(feature_key,organization_id) do update set
  starts_at=excluded.starts_at,expires_at=null,revoked_at=null,actor_user_id=excluded.actor_user_id,
  reason=excluded.reason,effect='allow',legacy_beta_only=false;

insert into public.plan_documents(
  id,organization_id,project_id,original_file_name,media_type,classification,created_by
) values
  ('17800000-0000-4000-b000-000000000001','13700000-0000-4000-8000-000000000002','13700000-0000-4000-9000-000000000002','supplier-a.pdf','application/pdf','other','13700000-0000-4000-8000-000000000002'),
  ('17800000-0000-4000-b000-000000000002','13700000-0000-4000-8000-000000000002','13700000-0000-4000-9000-000000000002','supplier-b.pdf','application/pdf','other','13700000-0000-4000-8000-000000000002'),
  ('17800000-0000-4000-b000-000000000003','13700000-0000-4000-8000-000000000002','13700000-0000-4000-9000-000000000002','supplier-c.pdf','application/pdf','other','13700000-0000-4000-8000-000000000002'),
  ('17800000-0000-4000-b000-000000000004','13700000-0000-4000-8000-000000000002','13700000-0000-4000-9000-000000000002','supplier-f.pdf','application/pdf','other','13700000-0000-4000-8000-000000000002'),
  ('17800000-0000-4000-b000-000000000005','13700000-0000-4000-8000-000000000002','13700000-0000-4000-9000-000000000002','supplier-x.pdf','application/pdf','other','13700000-0000-4000-8000-000000000002');

-- Admit and settle one quarantined version at a time through the existing scan
-- queue. Storage receives catalogue metadata only, never PDF bytes.
create function pg_temp.supplier_scan_fixture(
  p_document uuid,p_version uuid,p_bytes bigint,p_digest text
) returns void language plpgsql as $$
declare path text; queued record; claimed record;
begin
  path:='13700000-0000-4000-8000-000000000002/13700000-0000-4000-9000-000000000002/'
    ||p_document::text||'/'||p_version::text;
  insert into public.plan_document_versions(
    id,document_id,organization_id,project_id,version_number,storage_path,file_size_bytes,created_by
  ) values (p_version,p_document,'13700000-0000-4000-8000-000000000002',
    '13700000-0000-4000-9000-000000000002',1,path,p_bytes,
    '13700000-0000-4000-8000-000000000002');
  insert into storage.objects(bucket_id,name,version,metadata) values(
    'project-plans',path,gen_random_uuid()::text,
    jsonb_build_object('size',p_bytes,'mimetype','application/pdf','synthetic',true));
  perform set_config('request.jwt.claims',
    '{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
  select * into strict queued from public.enqueue_plan_scan(
    '13700000-0000-4000-9000-000000000002',p_version);
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  select * into strict claimed from public.claim_plan_scan_job(
    '13700000-0000-4000-8000-000000000002');
  if claimed.job_id<>queued.job_id or claimed.version_id<>p_version then
    raise exception 'Scanner claimed a different supplier fixture version';
  end if;
  perform public.finish_plan_scan_job(claimed.job_id,claimed.lease_token,p_digest,1,'clean',null);
end;
$$;

select pg_temp.supplier_scan_fixture('17800000-0000-4000-b000-000000000001','17800000-0000-4000-c000-000000000001',1772,'3b4bc48ec2340edaf0328a3ba61fd21c095613df529ce44b73bdf101cd168fe2');
select pg_temp.supplier_scan_fixture('17800000-0000-4000-b000-000000000002','17800000-0000-4000-c000-000000000002',1776,'165724e4399ed1521d942082fb2173172bdac5c3e79abc006fdb1f9a3aa0e0ed');
select pg_temp.supplier_scan_fixture('17800000-0000-4000-b000-000000000003','17800000-0000-4000-c000-000000000003',1773,'d8296feba6b248a5b2b96010ed5af1b650aae6e7bc8b7ebaf09f87c943ae9fd2');
select pg_temp.supplier_scan_fixture('17800000-0000-4000-b000-000000000004','17800000-0000-4000-c000-000000000004',1779,'f5b4714fb2bb62a8798043443c88c1b7c537c4f2ad512bf633f4c0f0a8739b7e');
select pg_temp.supplier_scan_fixture('17800000-0000-4000-b000-000000000005','17800000-0000-4000-c000-000000000005',1777,'f61f0558a6e2be6a78d7c47369c5ba9bc7368b2989ff555630c982ee7e2c846d');

insert into private.supplier_workspaces(
  id,organization_id,project_id,tce_workspace_id,created_by
) values (
  '17800000-0000-4000-a000-000000000001','13700000-0000-4000-8000-000000000002',
  '13700000-0000-4000-9000-000000000002','16800000-0000-4000-a000-000000000001',
  '13700000-0000-4000-8000-000000000002'
);

insert into private.supplier_sources(
  workspace_id,organization_id,project_id,code,source_order,document_version_id,sha256_hex,file_size_bytes,page_number,
  supplier,kind,document_number,document_date,currency,supplier_reference,product_code,
  sale_unit,pack,sale_count,unit_cents,discount_bps,freight_cents,tax_bps,ht_cents,
  vat_cents,ttc_cents,related_number,uncertain,expected_received,compatible_with_need
) values
('17800000-0000-4000-a000-000000000001','13700000-0000-4000-8000-000000000002','13700000-0000-4000-9000-000000000002','A',1,'17800000-0000-4000-c000-000000000001','3b4bc48ec2340edaf0328a3ba61fd21c095613df529ce44b73bdf101cd168fe2',1772,1,'Nord Elec','offer','NE-2601','2026-12-01','EUR','NE10','EL-01','box',10,3,4800,500,600,2000,14280,2856,17136,null,false,0,true),
('17800000-0000-4000-a000-000000000001','13700000-0000-4000-8000-000000000002','13700000-0000-4000-9000-000000000002','B',2,'17800000-0000-4000-c000-000000000002','165724e4399ed1521d942082fb2173172bdac5c3e79abc006fdb1f9a3aa0e0ed',1776,1,'Sud Appareillage','offer','SA-804','2026-12-02','EUR','SA-U','EL-01','each',1,21,645,250,750,2000,13956,2791,16747,null,true,0,true),
('17800000-0000-4000-a000-000000000001','13700000-0000-4000-8000-000000000002','13700000-0000-4000-9000-000000000002','C',3,'17800000-0000-4000-c000-000000000003','d8296feba6b248a5b2b96010ed5af1b650aae6e7bc8b7ebaf09f87c943ae9fd2',1773,1,'Nord Elec','credit','NE-A47','2026-12-11','EUR','NE10','EL-01','box',10,1,4800,500,0,2000,4560,912,5472,'NE-F312',false,-10,true),
('17800000-0000-4000-a000-000000000001','13700000-0000-4000-8000-000000000002','13700000-0000-4000-9000-000000000002','F',4,'17800000-0000-4000-c000-000000000004','f5b4714fb2bb62a8798043443c88c1b7c537c4f2ad512bf633f4c0f0a8739b7e',1779,1,'Nord Elec','invoice','NE-F312','2026-12-08','EUR','NE10','EL-01','box',10,2,4800,500,600,2000,9720,1944,11664,'NE-2601',false,20,true),
('17800000-0000-4000-a000-000000000001','13700000-0000-4000-8000-000000000002','13700000-0000-4000-9000-000000000002','X',5,'17800000-0000-4000-c000-000000000005','f61f0558a6e2be6a78d7c47369c5ba9bc7368b2989ff555630c982ee7e2c846d',1777,1,'Sud Appareillage','offer','SA-809','2026-12-03','EUR','SA-IP55','EL-55','each',1,21,500,0,0,2000,10500,2100,12600,null,false,0,false);

select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$
begin
  if not private.supplier_sources_valid('17800000-0000-4000-a000-000000000001')
     or private.supplier_source_fingerprint('17800000-0000-4000-a000-000000000001') is null
     or not private.supplier_tce_need_valid('17800000-0000-4000-a000-000000000001')
     or (select count(*) from private.plan_scan_jobs where status='clean'
       and version_id between '17800000-0000-4000-c000-000000000001' and '17800000-0000-4000-c000-000000000005')<>5
     or exists(select from private.supplier_sources where payment_status<>'none')
     or exists(select from private.supplier_approvals) then
    raise exception 'Supplier fixture did not produce five clean private sources';
  end if;
end;
$$;

select jsonb_build_object(
  'workspaceId','17800000-0000-4000-a000-000000000001',
  'projectId','13700000-0000-4000-9000-000000000002',
  'ownerId','13700000-0000-4000-8000-000000000002',
  'employeeId','13700000-0000-4000-8000-000000000005',
  'secondOrganizationId','13700000-0000-4000-8000-000000000005',
  'secondProjectId','15800000-0000-4000-9000-000000000005',
  'fingerprint',private.supplier_source_fingerprint('17800000-0000-4000-a000-000000000001'),
  'versionIds',jsonb_build_array(
    '17800000-0000-4000-c000-000000000001','17800000-0000-4000-c000-000000000002',
    '17800000-0000-4000-c000-000000000003','17800000-0000-4000-c000-000000000004',
    '17800000-0000-4000-c000-000000000005')
) as supplier_fixture;

commit;
