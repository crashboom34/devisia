\set ON_ERROR_STOP on
-- Run as postgres against the disposable schema-only QA database.
begin;
do $$
begin
  if current_database() not in ('devisia_v136_queue_qa','devisia_v136_queue_qa_atomic')
    and not (current_database() ~ '^devisia137_[a-z][a-z0-9_]{0,40}_queue$'
      and inet_server_addr() is not distinct from '127.0.0.1'::inet
      and exists(select from auth.users where id='13700000-0000-4000-8000-000000000001'
        and email='commercial-super-admin@example.test')) then
    raise exception 'Plan scan fixtures require the disposable queue database';
  end if;
end;
$$;

insert into private.plan_measurement_settings(id,enabled,max_pages,max_org_quarantined)
  values (true,true,12,8) on conflict (id) do update set enabled=true,max_pages=12,max_org_quarantined=8;
update private.beta_features set mode='beta',available=true where feature_key='plans_metres';
insert into storage.buckets(id,name,public) values ('project-plans','project-plans',false) on conflict (id) do nothing;

do $$
declare
  uploader uuid := '13600000-0000-4000-8000-000000000001';
  teammate uuid := '13600000-0000-4000-8000-000000000002';
  outsider uuid := '13600000-0000-4000-8000-000000000003';
  project_a uuid := '13600000-0000-4000-8000-000000000004';
  project_b uuid := '13600000-0000-4000-8000-000000000005';
  document_a uuid := '13600000-0000-4000-8000-000000000006';
  clean_v uuid := '13600000-0000-4000-8000-000000000007';
  retry_v uuid := '13600000-0000-4000-8000-000000000008';
  infected_v uuid := '13600000-0000-4000-8000-000000000009';
  legacy_v uuid := '13600000-0000-4000-8000-000000000010';
  rejected_v uuid := '13600000-0000-4000-8000-000000000011';
  expired_v uuid := '13600000-0000-4000-8000-000000000012';
  version_path text := uploader||'/'||project_a||'/'||document_a||'/';
  sha text := repeat('a',64);
  uploader_claims text := jsonb_build_object('sub',uploader,'role','authenticated')::text;
  service_claims text := '{"role":"service_role"}';
  clean_job record;
  retry_job record;
  infected_job record;
  rejected_job record;
  expired_job record;
  claimed record;
  previous_token uuid;
begin
  if has_table_privilege('authenticated','private.plan_scan_jobs','SELECT')
    or has_table_privilege('service_role','private.plan_scan_jobs','UPDATE')
    or has_table_privilege('service_role','private.plan_scanner_heartbeats','SELECT')
    or has_function_privilege('authenticated','public.claim_plan_scan_job(uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.get_plan_scan_lease(uuid,uuid,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.finish_plan_scan_job(uuid,uuid,text,integer,text,text)','EXECUTE')
    or has_function_privilege('anon','public.enqueue_plan_scan(uuid,uuid)','EXECUTE')
    or has_function_privilege('anon','public.get_plan_scan_status(uuid)','EXECUTE')
    or has_function_privilege('anon','public.get_plan_scanner_status()','EXECUTE')
    or has_function_privilege('service_role','private.finalize_plan_document_version(uuid,uuid,text,integer,boolean,text)','EXECUTE') then
    raise exception 'Queue privileges too broad';
  end if;

  insert into auth.users(id,email) values
    (uploader,'scan-uploader@qa.invalid'),(teammate,'scan-member@qa.invalid'),(outsider,'scan-outsider@qa.invalid');
  insert into public.organizations(id,name,owner_user_id) values
    (uploader,'Scan company A',uploader),(outsider,'Scan company B',outsider) on conflict (id) do nothing;
  insert into public.organization_members(organization_id,user_id,role) values
    (uploader,uploader,'owner'),(uploader,teammate,'admin'),(outsider,outsider,'owner') on conflict do nothing;
  insert into public.projects(id,organization_id,user_id,title) values
    (project_a,uploader,uploader,'Scan project A'),(project_b,outsider,outsider,'Scan project B');
  insert into private.beta_organization_access(feature_key,organization_id,starts_at,expires_at) values
    ('plans_metres',uploader,now()-interval '1 hour',now()+interval '1 hour'),
    ('plans_metres',outsider,now()-interval '1 hour',now()+interval '1 hour');
  insert into public.plan_documents(id,organization_id,project_id,original_file_name,media_type,classification,created_by)
    values (document_a,uploader,project_a,'synthetic.pdf','application/pdf','floor_plan',uploader);
  insert into public.plan_document_versions(id,document_id,organization_id,project_id,version_number,storage_path,file_size_bytes,created_by,created_at)
    values (clean_v,document_a,uploader,project_a,1,version_path||clean_v,1234,uploader,now()),
      (retry_v,document_a,uploader,project_a,2,version_path||retry_v,1234,uploader,now()-interval '70 minutes'),
      (infected_v,document_a,uploader,project_a,3,version_path||infected_v,1234,uploader,now()),
      (legacy_v,document_a,uploader,project_a,4,version_path||legacy_v,1234,uploader,now()),
      (rejected_v,document_a,uploader,project_a,5,version_path||rejected_v,1234,uploader,now()),
      (expired_v,document_a,uploader,project_a,6,version_path||expired_v,1234,uploader,now());
  insert into storage.objects(bucket_id,name,version,metadata)
    select 'project-plans',version_path||v,gen_random_uuid()::text,'{"size":1234}'::jsonb
    from unnest(array[clean_v,retry_v,infected_v,rejected_v,expired_v]) v;

  set local role authenticated;
  perform set_config('request.jwt.claims',uploader_claims,true);
  select * into strict clean_job from public.enqueue_plan_scan(project_a,clean_v);
  if clean_job.status<>'queued' or clean_job.attempt_count<>0
    or (select job_id from public.enqueue_plan_scan(project_a,clean_v)) is distinct from clean_job.job_id then
    raise exception 'Enqueue is not idempotent';
  end if;
  begin
    perform public.enqueue_plan_scan(project_a,legacy_v);
    raise exception 'Enqueue accepted a missing Storage object';
  exception when object_not_in_prerequisite_state then null;
  end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',teammate,'role','authenticated')::text,true);
  begin
    perform public.enqueue_plan_scan(project_a,clean_v);
    raise exception 'Enqueue accepted a teammate who did not upload';
  exception when insufficient_privilege then null;
  end;
  if (select count(*) from public.get_plan_scan_status(project_a))<>1 then raise exception 'Teammate cannot see project status'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated')::text,true);
  begin
    perform public.get_plan_scan_status(project_a);
    raise exception 'Outsider received plan scan status';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.enqueue_plan_scan(project_b,clean_v);
    raise exception 'Enqueue accepted a version from another project';
  exception when insufficient_privilege then null;
  end;
  reset role;

  set local role service_role;
  perform set_config('request.jwt.claims',service_claims,true);
  if exists (select 1 from public.claim_plan_scan_job(outsider)) then raise exception 'Wrong tenant claimed a job'; end if;
  select * into strict claimed from public.claim_plan_scan_job(uploader);
  if claimed.job_id is distinct from clean_job.job_id or claimed.storage_path is distinct from version_path||clean_v
    or claimed.actor_user_id is distinct from uploader or claimed.file_size_bytes<>1234 then
    raise exception 'Claim returned wrong canonical identity';
  end if;
  if exists (select 1 from public.claim_plan_scan_job(uploader)) then raise exception 'Unexpired lease claimed twice'; end if;
  reset role;
  if (select (h.poll_count,h.last_job_claimed_at is not null,h.last_poll_at>=statement_timestamp()-interval '10 seconds')
      from private.plan_scanner_heartbeats h where h.organization_id=uploader)
    is distinct from row(2::bigint,true,true) then
    raise exception 'Claim heartbeat did not record the successful job and empty poll';
  end if;
  set local role authenticated;
  perform set_config('request.jwt.claims',uploader_claims,true);
  begin
    perform public.get_plan_scanner_status();
    raise exception 'Ordinary member received scanner fleet status';
  exception when insufficient_privilege then null;
  end;
  reset role;
  insert into public.admin_users(user_id,role) values (teammate,'super_admin');
  set local role authenticated;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',teammate,'role','authenticated')::text,true);
  if (select (s.reachability,s.scanning_jobs) from public.get_plan_scanner_status() s where s.organization_id=uploader)
    is distinct from row('reachable'::text,1::bigint) then
    raise exception 'Super admin did not receive the bounded scanner heartbeat';
  end if;
  reset role;
  set local role service_role;
  perform set_config('request.jwt.claims',service_claims,true);
  if exists (select 1 from public.get_plan_scan_lease(claimed.job_id,claimed.lease_token,outsider))
    or (select max_pages from public.get_plan_scan_lease(claimed.job_id,claimed.lease_token,uploader)) is distinct from 12 then
    raise exception 'Lease lookup returned wrong tenant or settings';
  end if;
  begin
    perform public.finalize_plan_document_version(clean_v,uploader,sha,2,true);
    raise exception 'Legacy RPC bypassed the queue lease';
  exception when object_not_in_prerequisite_state then null;
  end;
  if (public.finalize_plan_document_version(legacy_v,uploader,sha,2,true)).validation_status<>'validated' then
    raise exception 'Legacy unqueued finalization changed';
  end if;
  begin
    perform public.finish_plan_scan_job(claimed.job_id,gen_random_uuid(),sha,2,'clean',null);
    raise exception 'Wrong lease settled a job';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.finish_plan_scan_job(claimed.job_id,claimed.lease_token,null,2,'clean',null);
    raise exception 'Clean receipt missing its digest was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.finish_plan_scan_job(claimed.job_id,claimed.lease_token,sha,13,'clean',null);
    raise exception 'Clean receipt exceeding the configured page limit was accepted';
  exception when invalid_parameter_value then null;
  end;
  reset role;

  update private.beta_organization_access set revoked_at=now() where organization_id=uploader;
  set local role service_role;
  begin
    perform public.finish_plan_scan_job(claimed.job_id,claimed.lease_token,sha,2,'clean',null);
    raise exception 'Job bypassed a revoked beta grant';
  exception when object_not_in_prerequisite_state then null;
  end;
  reset role;
  update private.beta_organization_access set revoked_at=null where organization_id=uploader;
  update private.plan_measurement_settings set enabled=false;
  set local role service_role;
  begin
    perform public.finish_plan_scan_job(claimed.job_id,claimed.lease_token,sha,2,'clean',null);
    raise exception 'Job bypassed the global Plans stop';
  exception when object_not_in_prerequisite_state then null;
  end;
  reset role;
  update private.plan_measurement_settings set enabled=true;
  delete from public.organization_members where organization_id=uploader and user_id=uploader;
  set local role service_role;
  begin
    perform public.finish_plan_scan_job(claimed.job_id,claimed.lease_token,sha,2,'clean',null);
    raise exception 'Job bypassed lost uploader membership';
  exception when insufficient_privilege then null;
  end;
  reset role;
  insert into public.organization_members(organization_id,user_id,role) values (uploader,uploader,'owner');

  update storage.objects set version=gen_random_uuid()::text where bucket_id='project-plans' and name=version_path||clean_v;
  set local role service_role;
  begin
    perform public.finish_plan_scan_job(claimed.job_id,claimed.lease_token,sha,2,'clean',null);
    raise exception 'Replacement Storage revision was accepted';
  exception when object_not_in_prerequisite_state then null;
  end;
  reset role;
  update storage.objects set version=(select j.object_version from private.plan_scan_jobs j where j.id=clean_job.job_id)
    where bucket_id='project-plans' and name=version_path||clean_v;
  set local role service_role;
  if (select status from public.finish_plan_scan_job(claimed.job_id,claimed.lease_token,sha,2,'clean',null)) is distinct from 'clean'
    or (select status from public.finish_plan_scan_job(claimed.job_id,claimed.lease_token,sha,2,'clean',null)) is distinct from 'clean' then
    raise exception 'Clean settlement or its replay failed';
  end if;
  begin
    perform public.finish_plan_scan_job(claimed.job_id,claimed.lease_token,repeat('b',64),2,'clean',null);
    raise exception 'Conflicting receipt replay was accepted';
  exception when invalid_parameter_value then null;
  end;
  reset role;
  if not exists (select 1 from public.plan_document_versions where id=clean_v and validation_status='validated'
    and sha256_hex=sha and page_count=2) then raise exception 'Validation receipt not durably bound to its version'; end if;

  set local role authenticated;
  perform set_config('request.jwt.claims',uploader_claims,true);
  select * into strict retry_job from public.enqueue_plan_scan(project_a,retry_v);
  reset role;
  if (select j.deadline_at from private.plan_scan_jobs j where j.id=retry_job.job_id) is distinct from now()+interval '50 minutes' then
    raise exception 'Work window is not capped at the original upload deadline';
  end if;
  update private.plan_scan_jobs set enqueued_at=statement_timestamp()-interval '3 minutes' where id=retry_job.job_id;
  set local role authenticated;
  if (select (s.status,s.attempt_count,s.reason) from public.get_plan_scan_status(project_a) s where s.version_id=retry_v)
    is distinct from row('retry'::text,0,'SCAN_UNAVAILABLE'::text) then raise exception 'Offline worker status not projected'; end if;
  set local role service_role;
  perform set_config('request.jwt.claims',service_claims,true);
  select * into strict claimed from public.claim_plan_scan_job(uploader);
  previous_token := claimed.lease_token;
  if (select status from public.finish_plan_scan_job(claimed.job_id,previous_token,null,null,'retry','SCAN_UNAVAILABLE'))
    is distinct from 'retry' or exists (select 1 from public.claim_plan_scan_job(uploader)) then
    raise exception 'Retry backoff not enforced';
  end if;
  reset role;
  if (select validation_status from public.plan_document_versions where id=retry_v)<>'quarantined' then
    raise exception 'Retry unsettled the quarantine';
  end if;
  update private.plan_scan_jobs set available_at=clock_timestamp()-interval '1 second' where id=retry_job.job_id;
  set local role service_role;
  select * into strict claimed from public.claim_plan_scan_job(uploader);
  if claimed.lease_token=previous_token then raise exception 'Retry reused a lease token'; end if;
  previous_token := claimed.lease_token;
  reset role;
  update private.plan_scan_jobs set lease_expires_at=statement_timestamp()-interval '1 second' where id=retry_job.job_id;
  set local role authenticated;
  perform set_config('request.jwt.claims',uploader_claims,true);
  if (select (s.status,s.attempt_count,s.reason) from public.get_plan_scan_status(project_a) s where s.version_id=retry_v)
    is distinct from row('retry'::text,2,'SCAN_TIMEOUT'::text) then raise exception 'Recoverable lease expiry not projected'; end if;
  set local role service_role;
  perform set_config('request.jwt.claims',service_claims,true);
  begin
    perform public.finish_plan_scan_job(claimed.job_id,previous_token,sha,2,'clean',null);
    raise exception 'An expired lease released quarantine';
  exception when object_not_in_prerequisite_state then null;
  end;
  select * into strict claimed from public.claim_plan_scan_job(uploader);
  if claimed.lease_token=previous_token then raise exception 'Reclaim reused an expired lease token'; end if;
  if (select status from public.finish_plan_scan_job(claimed.job_id,claimed.lease_token,null,null,'retry','SCAN_TIMEOUT'))
    is distinct from 'failed' or exists (select 1 from public.claim_plan_scan_job(uploader)) then
    raise exception 'Attempt cap not enforced';
  end if;
  reset role;
  if exists (select 1 from private.plan_storage_purge_receipts where version_id in (clean_v,retry_v)) then
    raise exception 'Retry or clean created a destructive receipt';
  end if;

  set local role authenticated;
  perform set_config('request.jwt.claims',uploader_claims,true);
  select * into strict infected_job from public.enqueue_plan_scan(project_a,infected_v);
  set local role service_role;
  perform set_config('request.jwt.claims',service_claims,true);
  select * into strict claimed from public.claim_plan_scan_job(uploader);
  if (select status from public.finish_plan_scan_job(infected_job.job_id,claimed.lease_token,sha,null,'infected','SCAN_INFECTED'))
    is distinct from 'infected' then raise exception 'Infected settlement failed'; end if;
  reset role;
  update storage.objects set version=gen_random_uuid()::text where bucket_id='project-plans' and name=version_path||infected_v;
  set local role service_role;
  if (select (s.receipt_verdict,s.receipt_sha256_hex,s.receipt_reason)
    from public.get_plan_scan_lease(infected_job.job_id,claimed.lease_token,uploader) s)
    is distinct from row('infected'::text,sha,'SCAN_INFECTED'::text)
    or (select status from public.finish_plan_scan_job(infected_job.job_id,claimed.lease_token,sha,null,'infected','SCAN_INFECTED'))
      is distinct from 'infected' then raise exception 'Infected receipt could not be replayed after its object changed'; end if;
  set local role authenticated;
  perform set_config('request.jwt.claims',uploader_claims,true);
  select * into strict rejected_job from public.enqueue_plan_scan(project_a,rejected_v);
  set local role service_role;
  perform set_config('request.jwt.claims',service_claims,true);
  select * into strict claimed from public.claim_plan_scan_job(uploader);
  if (select status from public.finish_plan_scan_job(rejected_job.job_id,claimed.lease_token,sha,null,'rejected','INVALID_STRUCTURE'))
    is distinct from 'rejected' then raise exception 'Structural rejection failed'; end if;
  reset role;
  if (select count(*) from public.plan_document_versions where id in (infected_v,rejected_v) and validation_status='rejected'
    and sha256_hex is null and page_count is null)<>2 then raise exception 'Rejected versions became usable'; end if;
  if (select count(*) from private.plan_storage_purge_receipts where version_id in (infected_v,rejected_v) and reason_code='REJECTED_FILE')<>2 then
    raise exception 'Rejection did not use the existing purge contract';
  end if;

  set local role authenticated;
  perform set_config('request.jwt.claims',uploader_claims,true);
  select * into strict expired_job from public.enqueue_plan_scan(project_a,expired_v);
  reset role;
  update private.plan_scan_jobs set deadline_at=statement_timestamp()-interval '1 second' where id=expired_job.job_id;
  set local role authenticated;
  if (select status from public.get_plan_scan_status(project_a) s where s.version_id=expired_v) is distinct from 'failed' then
    raise exception 'Elapsed scanning window was not projected before worker returned';
  end if;
  set local role service_role;
  perform set_config('request.jwt.claims',service_claims,true);
  if exists (select 1 from public.claim_plan_scan_job(uploader)) then raise exception 'Worker claimed an expired job'; end if;
  reset role;
  if (select status from private.plan_scan_jobs where id=expired_job.job_id) is distinct from 'failed'
    or (select validation_status from public.plan_document_versions where id=expired_v) is distinct from 'quarantined'
    or exists (select 1 from private.plan_storage_purge_receipts where version_id=expired_v) then
    raise exception 'Queue expiry altered quarantine or failed to settle queue status';
  end if;
  delete from public.plan_document_versions where id=expired_v;
  if exists (select 1 from private.plan_scan_jobs where id=expired_job.job_id) then
    raise exception 'Deleting a synthetic version left an orphan job';
  end if;
  raise notice 'PLAN_SCAN_QUEUE_OK: privileges, ownership, tenant, legacy, object revision, receipt, retry, expiry, and quarantine';
end;
$$;
rollback;
