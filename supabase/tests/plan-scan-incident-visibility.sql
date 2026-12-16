begin;

do $$
begin
  if not (current_database() ~ '^devisia137_[a-z][a-z0-9_]{0,40}_(visibility|incident72)$'
    and inet_server_addr() is not distinct from '127.0.0.1'::inet) then
    raise exception 'Incident visibility fixtures require a disposable local database';
  end if;
end;
$$;

insert into private.plan_measurement_settings(id,enabled,max_pages,max_org_quarantined)
  values (true,true,12,20)
  on conflict (id) do update set enabled=true,max_pages=12,max_org_quarantined=20;
update private.beta_features set mode='beta',available=true where feature_key='plans_metres';

do $$
declare
  owner_a constant uuid := '71000000-0000-4000-8000-000000000001';
  member_a constant uuid := '71000000-0000-4000-8000-000000000002';
  owner_b constant uuid := '71000000-0000-4000-8000-000000000003';
  owner_no_plans constant uuid := '71000000-0000-4000-8000-000000000004';
  super_admin constant uuid := '71000000-0000-4000-8000-000000000005';
  org_a constant uuid := owner_a;
  org_b constant uuid := owner_b;
  org_no_plans constant uuid := owner_no_plans;
  org_no_heartbeat constant uuid := super_admin;
  project_a constant uuid := '72000000-0000-4000-8000-000000000001';
  project_b constant uuid := '72000000-0000-4000-8000-000000000002';
  project_no_plans constant uuid := '72000000-0000-4000-8000-000000000003';
  project_no_heartbeat constant uuid := '72000000-0000-4000-8000-000000000004';
  document_a constant uuid := '73000000-0000-4000-8000-000000000001';
  document_no_heartbeat constant uuid := '73000000-0000-4000-8000-000000000002';
  document_no_plans constant uuid := '73000000-0000-4000-8000-000000000003';
  recovery_document constant uuid := '73000000-0000-4000-8000-000000000004';
  conflict_document constant uuid := '73000000-0000-4000-8000-000000000005';
  unavailable_document constant uuid := '73000000-0000-4000-8000-000000000006';
  no_heartbeat_document constant uuid := '73000000-0000-4000-8000-000000000007';
  waiting_v constant uuid := '74000000-0000-4000-8000-000000000001';
  scanning_v constant uuid := '74000000-0000-4000-8000-000000000002';
  expired_v constant uuid := '74000000-0000-4000-8000-000000000003';
  rejected_v constant uuid := '74000000-0000-4000-8000-000000000004';
  validated_v constant uuid := '74000000-0000-4000-8000-000000000005';
  failed_v constant uuid := '74000000-0000-4000-8000-000000000006';
  no_job_v constant uuid := '74000000-0000-4000-8000-000000000007';
  no_plans_v constant uuid := '74000000-0000-4000-8000-000000000008';
  recovery_source_v constant uuid := '74000000-0000-4000-8000-000000000009';
  conflict_source_v constant uuid := '74000000-0000-4000-8000-000000000010';
  unavailable_source_v constant uuid := '74000000-0000-4000-8000-000000000011';
  no_heartbeat_source_v constant uuid := '74000000-0000-4000-8000-000000000012';
  recovery_newer_v constant uuid := '74000000-0000-4000-8000-000000000013';
  recovery_request constant uuid := '75000000-0000-4000-8000-000000000001';
  replay_request constant uuid := '75000000-0000-4000-8000-000000000002';
  conflict_request constant uuid := '75000000-0000-4000-8000-000000000003';
  unavailable_request constant uuid := '75000000-0000-4000-8000-000000000004';
  no_heartbeat_request constant uuid := '75000000-0000-4000-8000-000000000005';
  member_claims text := jsonb_build_object('sub',member_a,'role','authenticated')::text;
  recovery_created record;
  recovery_replayed record;
  recovery_target public.plan_document_versions%rowtype;
  error_message text;
  row_count integer;
begin
  if has_function_privilege('anon','public.get_project_plan_scanner_status(uuid)','EXECUTE')
    or has_function_privilege('anon','public.list_project_plan_scan_versions(uuid)','EXECUTE')
    or has_function_privilege('anon','public.list_blocked_plan_scan_alerts()','EXECUTE')
    or has_function_privilege('service_role','public.get_project_plan_scanner_status(uuid)','EXECUTE')
    or has_function_privilege('service_role','public.list_project_plan_scan_versions(uuid)','EXECUTE')
    or has_function_privilege('service_role','public.list_blocked_plan_scan_alerts()','EXECUTE')
    or has_function_privilege('anon','public.prepare_expired_plan_scan_recovery(uuid,uuid,uuid,uuid)','EXECUTE')
    or has_function_privilege('service_role','public.prepare_expired_plan_scan_recovery(uuid,uuid,uuid,uuid)','EXECUTE')
    or has_table_privilege('authenticated','private.plan_scan_recoveries','SELECT')
    or has_table_privilege('service_role','private.plan_scan_recoveries','SELECT')
    or not has_function_privilege('authenticated','public.get_project_plan_scanner_status(uuid)','EXECUTE')
    or not has_function_privilege('authenticated','public.list_project_plan_scan_versions(uuid)','EXECUTE')
    or not has_function_privilege('authenticated','public.list_blocked_plan_scan_alerts()','EXECUTE')
    or not has_function_privilege('authenticated','public.prepare_expired_plan_scan_recovery(uuid,uuid,uuid,uuid)','EXECUTE') then
    raise exception 'Incident visibility RPC privileges are incorrect';
  end if;

  insert into auth.users(id,email) values
    (owner_a,'incident-owner-a@qa.invalid'),
    (member_a,'incident-member-a@qa.invalid'),
    (owner_b,'incident-owner-b@qa.invalid'),
    (owner_no_plans,'incident-no-plans@qa.invalid'),
    (super_admin,'incident-super-admin@qa.invalid');
  insert into public.organizations(id,name,owner_user_id) values
    (org_a,'Incident company A',owner_a),
    (org_b,'Incident company B',owner_b),
    (org_no_plans,'Incident company without Plans',owner_no_plans),
    (org_no_heartbeat,'Incident company without heartbeat',super_admin)
    on conflict (id) do nothing;
  insert into public.organization_members(organization_id,user_id,role) values
    (org_a,owner_a,'owner'),
    (org_a,member_a,'member'),
    (org_b,owner_b,'owner'),
    (org_no_plans,owner_no_plans,'owner'),
    (org_no_heartbeat,super_admin,'owner')
    on conflict do nothing;
  insert into public.projects(id,organization_id,user_id,title) values
    (project_a,org_a,owner_a,'Incident project A'),
    (project_b,org_b,owner_b,'Incident project B'),
    (project_no_plans,org_no_plans,owner_no_plans,'Incident project without Plans'),
    (project_no_heartbeat,org_no_heartbeat,super_admin,'Incident project without heartbeat');
  insert into private.beta_organization_access(feature_key,organization_id,starts_at,expires_at) values
    ('plans_metres',org_a,statement_timestamp()-interval '1 hour',statement_timestamp()+interval '1 hour'),
    ('plans_metres',org_b,statement_timestamp()-interval '1 hour',statement_timestamp()+interval '1 hour'),
    ('plans_metres',org_no_heartbeat,statement_timestamp()-interval '1 hour',statement_timestamp()+interval '1 hour');

  insert into public.plan_documents
    (id,organization_id,project_id,original_file_name,media_type,classification,created_by)
  values
    (document_a,org_a,project_a,'incident-synthetic.pdf','application/pdf','floor_plan',owner_a),
    (document_no_heartbeat,org_no_heartbeat,project_no_heartbeat,'incident-no-heartbeat.pdf','application/pdf','floor_plan',super_admin),
    (document_no_plans,org_no_plans,project_no_plans,'incident-no-plans.pdf','application/pdf','floor_plan',owner_no_plans),
    (recovery_document,org_a,project_a,'incident-recovery.pdf','application/pdf','floor_plan',owner_a),
    (conflict_document,org_a,project_a,'incident-conflict.pdf','application/pdf','floor_plan',owner_a),
    (unavailable_document,org_a,project_a,'incident-unavailable.pdf','application/pdf','floor_plan',owner_a),
    (no_heartbeat_document,org_b,project_b,'incident-scanner-offline.pdf','application/pdf','floor_plan',owner_b);
  insert into public.plan_document_versions
    (id,document_id,organization_id,project_id,version_number,storage_path,file_size_bytes,
      validation_status,rejection_reason,created_by,created_at,validated_at)
  values
    (waiting_v,document_a,org_a,project_a,1,org_a||'/'||project_a||'/'||document_a||'/'||waiting_v,1000,
      'quarantined',null,owner_a,statement_timestamp()-interval '3 minutes',null),
    (scanning_v,document_a,org_a,project_a,2,org_a||'/'||project_a||'/'||document_a||'/'||scanning_v,1000,
      'quarantined',null,owner_a,statement_timestamp()-interval '4 minutes',null),
    (expired_v,document_a,org_a,project_a,3,org_a||'/'||project_a||'/'||document_a||'/'||expired_v,1000,
      'quarantined',null,owner_a,statement_timestamp()-interval '2 hours',null),
    (rejected_v,document_a,org_a,project_a,4,org_a||'/'||project_a||'/'||document_a||'/'||rejected_v,1000,
      'rejected','INVALID_STRUCTURE',owner_a,statement_timestamp()-interval '5 minutes',statement_timestamp()-interval '4 minutes'),
    (validated_v,document_a,org_a,project_a,5,org_a||'/'||project_a||'/'||document_a||'/'||validated_v,1000,
      'validated',null,owner_a,statement_timestamp()-interval '5 minutes',statement_timestamp()-interval '4 minutes'),
    (failed_v,document_a,org_a,project_a,6,org_a||'/'||project_a||'/'||document_a||'/'||failed_v,1000,
      'quarantined',null,owner_a,statement_timestamp()-interval '6 minutes',null),
    (no_job_v,document_no_heartbeat,org_no_heartbeat,project_no_heartbeat,1,
      org_no_heartbeat||'/'||project_no_heartbeat||'/'||document_no_heartbeat||'/'||no_job_v,1000,
      'quarantined',null,super_admin,statement_timestamp()-interval '10 minutes',null),
    (no_plans_v,document_no_plans,org_no_plans,project_no_plans,1,
      org_no_plans||'/'||project_no_plans||'/'||document_no_plans||'/'||no_plans_v,1000,
      'quarantined',null,owner_no_plans,statement_timestamp()-interval '10 minutes',null),
    (recovery_source_v,recovery_document,org_a,project_a,1,
      org_a||'/'||project_a||'/'||recovery_document||'/'||recovery_source_v,599897,
      'quarantined',null,owner_a,statement_timestamp()-interval '2 hours',null),
    (conflict_source_v,conflict_document,org_a,project_a,1,
      org_a||'/'||project_a||'/'||conflict_document||'/'||conflict_source_v,2000,
      'quarantined',null,owner_a,statement_timestamp()-interval '2 hours',null),
    (unavailable_source_v,unavailable_document,org_a,project_a,1,
      org_a||'/'||project_a||'/'||unavailable_document||'/'||unavailable_source_v,3000,
      'quarantined',null,owner_a,statement_timestamp()-interval '2 hours',null),
    (no_heartbeat_source_v,no_heartbeat_document,org_b,project_b,1,
      org_b||'/'||project_b||'/'||no_heartbeat_document||'/'||no_heartbeat_source_v,4000,
      'quarantined',null,owner_b,statement_timestamp()-interval '2 hours',null);

  insert into private.plan_scan_jobs
    (version_id,organization_id,project_id,object_id,status,attempt_count,reason,
      enqueued_at,available_at,deadline_at,lease_token,lease_expires_at)
  values
    (waiting_v,org_a,project_a,gen_random_uuid(),'queued',0,null,
      statement_timestamp()-interval '3 minutes',statement_timestamp()-interval '3 minutes',statement_timestamp()+interval '1 hour',null,null),
    (scanning_v,org_a,project_a,gen_random_uuid(),'scanning',1,null,
      statement_timestamp()-interval '4 minutes',statement_timestamp()-interval '4 minutes',statement_timestamp()+interval '1 hour',gen_random_uuid(),statement_timestamp()+interval '1 minute'),
    (expired_v,org_a,project_a,gen_random_uuid(),'failed',0,'SCAN_TIMEOUT',
      statement_timestamp()-interval '2 hours',statement_timestamp()-interval '2 hours',statement_timestamp()-interval '1 minute',null,null),
    (rejected_v,org_a,project_a,gen_random_uuid(),'rejected',1,'INVALID_STRUCTURE',
      statement_timestamp()-interval '5 minutes',statement_timestamp()-interval '5 minutes',statement_timestamp()+interval '1 hour',null,null),
    (validated_v,org_a,project_a,gen_random_uuid(),'clean',1,null,
      statement_timestamp()-interval '5 minutes',statement_timestamp()-interval '5 minutes',statement_timestamp()+interval '1 hour',null,null),
    (failed_v,org_a,project_a,gen_random_uuid(),'failed',3,'SCAN_UNAVAILABLE',
      statement_timestamp()-interval '6 minutes',statement_timestamp()+interval '80 seconds',statement_timestamp()+interval '1 hour',null,null),
    (recovery_source_v,org_a,project_a,gen_random_uuid(),'failed',0,'SCAN_TIMEOUT',
      statement_timestamp()-interval '2 hours',statement_timestamp()-interval '2 hours',statement_timestamp()-interval '1 minute',null,null),
    (conflict_source_v,org_a,project_a,gen_random_uuid(),'failed',0,'SCAN_TIMEOUT',
      statement_timestamp()-interval '2 hours',statement_timestamp()-interval '2 hours',statement_timestamp()-interval '1 minute',null,null),
    (unavailable_source_v,org_a,project_a,gen_random_uuid(),'failed',3,'SCAN_UNAVAILABLE',
      statement_timestamp()-interval '2 hours',statement_timestamp()-interval '1 minute',statement_timestamp()+interval '1 hour',null,null),
    (no_heartbeat_source_v,org_b,project_b,gen_random_uuid(),'failed',0,'SCAN_TIMEOUT',
      statement_timestamp()-interval '2 hours',statement_timestamp()-interval '2 hours',statement_timestamp()-interval '1 minute',null,null);
  insert into private.plan_scanner_heartbeats
    (organization_id,first_poll_at,last_poll_at,last_job_claimed_at,poll_count)
  values (org_a,statement_timestamp()-interval '1 hour',statement_timestamp()-interval '1 minute',
    statement_timestamp()-interval '2 minutes',4);

  set local role authenticated;
  perform set_config('request.jwt.claims',member_claims,true);
  if (select (status.reachability,status.last_poll_at is not null)
      from public.get_project_plan_scanner_status(project_a) status)
    is distinct from row('reachable'::text,true) then
    raise exception 'Authorized member did not receive the scoped heartbeat';
  end if;
  reset role;
  update private.plan_scanner_heartbeats set
    last_poll_at=statement_timestamp()-interval '5 minutes',
    last_job_claimed_at=statement_timestamp()-interval '6 minutes'
    where organization_id=org_a;
  set local role authenticated;
  perform set_config('request.jwt.claims',member_claims,true);
  if (select status.reachability from public.get_project_plan_scanner_status(project_a) status)<>'stale' then
    raise exception 'The scoped heartbeat did not become stale';
  end if;
  reset role;
  update private.plan_scanner_heartbeats set
    last_poll_at=statement_timestamp()-interval '11 minutes',
    last_job_claimed_at=statement_timestamp()-interval '12 minutes'
    where organization_id=org_a;
  set local role authenticated;
  perform set_config('request.jwt.claims',member_claims,true);
  if (select status.reachability from public.get_project_plan_scanner_status(project_a) status)<>'offline' then
    raise exception 'The scoped heartbeat did not become offline';
  end if;
  reset role;
  update private.plan_scanner_heartbeats set
    last_poll_at=statement_timestamp()-interval '1 minute',
    last_job_claimed_at=statement_timestamp()-interval '2 minutes'
    where organization_id=org_a;
  set local role authenticated;
  perform set_config('request.jwt.claims',member_claims,true);
  if (select array_agg(scan_state order by version_number)
      from public.list_project_plan_scan_versions(project_a)
      where document_id=document_a)
    is distinct from array['waiting','scanning','expired','rejected','validated','failed']::text[] then
    raise exception 'Version states do not match the incident contract';
  end if;
  if (select count(*) from public.plan_document_versions version
      where version.project_id=project_a and version.document_id=document_a)<>6 then
    raise exception 'The member RPC is stricter than the current Plans RLS read policy';
  end if;

  begin
    perform public.prepare_expired_plan_scan_recovery(project_a,recovery_document,recovery_source_v,null);
    raise exception 'Recovery accepted a null request id';
  exception when invalid_parameter_value then null;
  end;
  select * into strict recovery_created from public.prepare_expired_plan_scan_recovery(
    project_a,recovery_document,recovery_source_v,recovery_request
  );
  if recovery_created.request_id is distinct from recovery_request
    or recovery_created.source_version_id is distinct from recovery_source_v
    or recovery_created.target_version_number<>2
    or recovery_created.recovery_state<>'upload_required'
    or not recovery_created.upload_required
    or recovery_created.idempotent then
    raise exception 'First recovery did not create the expected immutable target';
  end if;
  select * into strict recovery_replayed from public.prepare_expired_plan_scan_recovery(
    project_a,recovery_document,recovery_source_v,recovery_request
  );
  if recovery_replayed.target_version_id is distinct from recovery_created.target_version_id
    or recovery_replayed.request_id is distinct from recovery_request
    or not recovery_replayed.idempotent
    or not recovery_replayed.upload_required then
    raise exception 'Lost-response replay did not return the same upload target';
  end if;
  select * into strict recovery_replayed from public.prepare_expired_plan_scan_recovery(
    project_a,recovery_document,recovery_source_v,replay_request
  );
  if recovery_replayed.target_version_id is distinct from recovery_created.target_version_id
    or recovery_replayed.request_id is distinct from recovery_request
    or not recovery_replayed.idempotent then
    raise exception 'A new operation key created a second target for the same source';
  end if;
  begin
    perform public.prepare_expired_plan_scan_recovery(
      project_a,conflict_document,conflict_source_v,recovery_request
    );
    raise exception 'A request id was reused for another recovery source';
  exception when unique_violation then
    get stacked diagnostics error_message=message_text;
    if error_message<>'Plan recovery request idempotency conflict' then
      raise exception 'Unexpected request conflict message: %',error_message;
    end if;
  end;
  begin
    perform public.prepare_expired_plan_scan_recovery(
      project_a,document_a,expired_v,conflict_request
    );
    raise exception 'Recovery accepted an expired source that was no longer latest';
  exception when object_not_in_prerequisite_state then
    get stacked diagnostics error_message=message_text;
    if error_message<>'Plan recovery source is no longer current' then
      raise exception 'Unexpected stale source message: %',error_message;
    end if;
  end;
  begin
    perform public.prepare_expired_plan_scan_recovery(
      project_a,unavailable_document,unavailable_source_v,unavailable_request
    );
    raise exception 'Recovery accepted a non-timeout failure';
  exception when object_not_in_prerequisite_state then
    get stacked diagnostics error_message=message_text;
    if error_message<>'Plan version is not eligible for recovery' then
      raise exception 'Unexpected ineligible source message: %',error_message;
    end if;
  end;

  reset role;
  select * into strict recovery_target from public.plan_document_versions
  where id=recovery_created.target_version_id;
  if recovery_target.document_id is distinct from recovery_document
    or recovery_target.organization_id is distinct from org_a
    or recovery_target.project_id is distinct from project_a
    or recovery_target.file_size_bytes<>599897
    or recovery_target.created_by is distinct from member_a
    or recovery_target.validation_status<>'quarantined'
    or recovery_target.storage_path is distinct from
      org_a::text||'/'||project_a::text||'/'||recovery_document::text||'/'||recovery_target.id::text then
    raise exception 'Recovery target changed canonical document identity or metadata';
  end if;
  if (select count(*) from public.plan_document_versions where document_id=recovery_document)<>2
    or (select count(*) from private.plan_scan_recoveries where source_version_id=recovery_source_v)<>1 then
    raise exception 'Recovery created duplicate targets or registry rows';
  end if;
  insert into storage.objects(bucket_id,name,version,metadata)
    values ('project-plans',recovery_target.storage_path,gen_random_uuid()::text,'{"size":599897}'::jsonb);

  set local role authenticated;
  perform set_config('request.jwt.claims',member_claims,true);
  select * into strict recovery_replayed from public.prepare_expired_plan_scan_recovery(
    project_a,recovery_document,recovery_source_v,recovery_request
  );
  if recovery_replayed.recovery_state<>'uploaded'
    or recovery_replayed.upload_required
    or not recovery_replayed.idempotent then
    raise exception 'Existing Storage object still requested an upload URL';
  end if;
  perform public.enqueue_plan_scan(project_a,recovery_created.target_version_id);
  select * into strict recovery_replayed from public.prepare_expired_plan_scan_recovery(
    project_a,recovery_document,recovery_source_v,recovery_request
  );
  if recovery_replayed.recovery_state<>'waiting'
    or recovery_replayed.upload_required
    or not recovery_replayed.idempotent then
    raise exception 'Enqueued recovery was not replayed without upload';
  end if;
  reset role;
  insert into public.plan_document_versions(
    id,document_id,organization_id,project_id,version_number,storage_path,file_size_bytes,created_by
  ) values (
    recovery_newer_v,recovery_document,org_a,project_a,3,
    org_a||'/'||project_a||'/'||recovery_document||'/'||recovery_newer_v,599897,owner_a
  );
  set local role authenticated;
  perform set_config('request.jwt.claims',member_claims,true);
  begin
    perform public.prepare_expired_plan_scan_recovery(
      project_a,recovery_document,recovery_source_v,recovery_request
    );
    raise exception 'Recovery replay accepted a non-current target';
  exception when object_not_in_prerequisite_state then
    get stacked diagnostics error_message=message_text;
    if error_message<>'Plan recovery target is no longer current' then
      raise exception 'Unexpected stale target message: %',error_message;
    end if;
  end;

  reset role;
  update private.plan_scanner_heartbeats set
    last_poll_at=statement_timestamp()-interval '4 minutes',
    last_job_claimed_at=statement_timestamp()-interval '5 minutes'
    where organization_id=org_a;
  set local role authenticated;
  perform set_config('request.jwt.claims',member_claims,true);
  begin
    perform public.prepare_expired_plan_scan_recovery(
      project_a,conflict_document,conflict_source_v,conflict_request
    );
    raise exception 'Recovery ignored a stale scanner heartbeat';
  exception when object_not_in_prerequisite_state then
    get stacked diagnostics error_message=message_text;
    if error_message<>'Plan scanner is not reachable' then
      raise exception 'Unexpected scanner heartbeat message: %',error_message;
    end if;
  end;
  reset role;
  update private.plan_scanner_heartbeats set
    last_poll_at=statement_timestamp()-interval '1 minute',
    last_job_claimed_at=statement_timestamp()-interval '2 minutes'
    where organization_id=org_a;
  update private.beta_organization_access set revoked_at=statement_timestamp()
    where feature_key='plans_metres' and organization_id=org_a;
  set local role authenticated;
  perform set_config('request.jwt.claims',member_claims,true);
  begin
    perform public.prepare_expired_plan_scan_recovery(
      project_a,conflict_document,conflict_source_v,conflict_request
    );
    raise exception 'Recovery ignored a revoked Plans right';
  exception when object_not_in_prerequisite_state then
    get stacked diagnostics error_message=message_text;
    if error_message<>'Plans and measurements are disabled' then
      raise exception 'Unexpected Plans access message: %',error_message;
    end if;
  end;
  reset role;
  update private.beta_organization_access set revoked_at=null
    where feature_key='plans_metres' and organization_id=org_a;
  if (select count(*) from private.plan_scan_recoveries)<>1
    or (select count(*) from public.plan_document_versions where document_id=conflict_document)<>1 then
    raise exception 'A refused recovery left a durable target';
  end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_b,'role','authenticated')::text,true);
  set local role authenticated;
  begin
    perform public.prepare_expired_plan_scan_recovery(
      project_a,recovery_document,recovery_source_v,gen_random_uuid()
    );
    raise exception 'Another tenant replayed a recovery target';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.prepare_expired_plan_scan_recovery(
      project_b,no_heartbeat_document,no_heartbeat_source_v,no_heartbeat_request
    );
    raise exception 'Recovery ignored a missing organization heartbeat';
  exception when object_not_in_prerequisite_state then
    get stacked diagnostics error_message=message_text;
    if error_message<>'Plan scanner is not reachable' then
      raise exception 'Unexpected missing heartbeat message: %',error_message;
    end if;
  end;
  begin
    perform public.get_project_plan_scanner_status(project_a);
    raise exception 'Another tenant received the project heartbeat';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.list_project_plan_scan_versions(project_a);
    raise exception 'Another tenant received project version states';
  exception when insufficient_privilege then null;
  end;
  if exists(select from public.plan_document_versions version where version.project_id=project_a) then
    raise exception 'The fixture no longer proves the matching cross-tenant RLS denial';
  end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_no_plans,'role','authenticated')::text,true);
  begin
    perform public.get_project_plan_scanner_status(project_no_plans);
    raise exception 'A member without Plans access received the heartbeat';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.list_project_plan_scan_versions(project_no_plans);
    raise exception 'A member without Plans access received version states';
  exception when insufficient_privilege then null;
  end;
  if exists(select from public.plan_document_versions version where version.project_id=project_no_plans) then
    raise exception 'The fixture no longer proves the matching Plans entitlement RLS denial';
  end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',super_admin,'role','authenticated')::text,true);
  if (select (status.reachability,status.last_poll_at,status.last_job_claimed_at)
      from public.get_project_plan_scanner_status(project_no_heartbeat) status)
    is distinct from row('never_seen'::text,null::timestamptz,null::timestamptz) then
    raise exception 'An authorized project without heartbeat did not return never_seen';
  end if;

  perform set_config('request.jwt.claims',member_claims,true);
  begin
    perform public.list_blocked_plan_scan_alerts();
    raise exception 'An ordinary member received Super Admin alerts';
  exception when insufficient_privilege then null;
  end;

  reset role;
  insert into public.admin_users(user_id,role) values (super_admin,'super_admin');
  set local role authenticated;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',super_admin,'role','authenticated')::text,true);
  if not exists(
    select from public.list_blocked_plan_scan_alerts() alert
    where alert.version_id=no_job_v
      and alert.scan_state='failed'
      and alert.reason='SCAN_UNAVAILABLE'
      and alert.reachability='never_seen'
      and alert.last_poll_at is null
  ) then
    raise exception 'Super Admin alert omitted a blocked document without heartbeat';
  end if;
  select count(*) into row_count from public.list_blocked_plan_scan_alerts() alert
  where alert.version_id in (waiting_v,expired_v,failed_v,no_job_v);
  if row_count<>4 then
    raise exception 'Blocked alert cases are incomplete: %',row_count;
  end if;
  if exists(
    select from public.list_blocked_plan_scan_alerts() alert
    where alert.version_id in (scanning_v,rejected_v,validated_v)
  ) then
    raise exception 'Alerts included a live, rejected or validated version';
  end if;

  raise notice 'PLAN_SCAN_INCIDENT_VISIBILITY_OK: scoped reads, no-heartbeat alert, atomic recovery, idempotency, and tenant refusal';
end;
$$;

rollback;
