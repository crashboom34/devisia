-- One scan job per immutable upload. The browser never receives a lease or
-- Storage locator from this queue. Only a service receipt can settle a job.
create table private.plan_scan_jobs (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null unique references public.plan_document_versions(id) on delete cascade,
  organization_id uuid not null,
  project_id uuid not null,
  object_id uuid not null,
  object_version text,
  status text not null default 'queued' check (status in ('queued','scanning','retry','clean','infected','rejected','failed')),
  attempt_count integer not null default 0 check (attempt_count between 0 and 3),
  reason text check (reason in ('SCAN_UNAVAILABLE','SCAN_TIMEOUT','SCAN_INFECTED','INVALID_STRUCTURE')),
  enqueued_at timestamptz not null default clock_timestamp(),
  available_at timestamptz not null default clock_timestamp(),
  deadline_at timestamptz not null,
  lease_token uuid,
  lease_expires_at timestamptz,
  receipt_token uuid,
  receipt_verdict text,
  receipt_sha256_hex text,
  receipt_page_count integer,
  receipt_reason text,
  check ((status='scanning') = (lease_token is not null and lease_expires_at is not null)),
  check ((lease_token is null) = (lease_expires_at is null))
);

alter table private.plan_scan_jobs enable row level security;
revoke all on private.plan_scan_jobs from public,anon,authenticated,service_role;

create index plan_scan_jobs_claim_idx on private.plan_scan_jobs(organization_id,available_at,id)
  where status in ('queued','scanning','retry');
create index plan_scan_jobs_project_idx on private.plan_scan_jobs(organization_id,project_id,enqueued_at desc,id);

-- Preserve the old service RPC for uploads already using the synchronous flow.
-- Once a version enters the queue, only its leased receipt may settle it.
alter function public.finalize_plan_document_version(uuid,uuid,text,integer,boolean,text) set schema private;
revoke all on function private.finalize_plan_document_version(uuid,uuid,text,integer,boolean,text)
  from public,anon,authenticated,service_role;

create function public.finalize_plan_document_version(p_version_id uuid,p_actor_user_id uuid,
  p_sha256_hex text,p_page_count integer,p_valid boolean,p_reason text default null)
returns public.plan_document_versions language plpgsql security definer set search_path='' as $$
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  -- Enqueue holds a conflicting lock on this version while inserting its job.
  perform 1 from public.plan_document_versions v where v.id=p_version_id for update;
  if exists (select 1 from private.plan_scan_jobs j where j.version_id=p_version_id) then
    raise exception 'Queued upload requires a leased scan receipt' using errcode='55000';
  end if;
  return private.finalize_plan_document_version(p_version_id,p_actor_user_id,p_sha256_hex,p_page_count,p_valid,p_reason);
end;
$$;
revoke all on function public.finalize_plan_document_version(uuid,uuid,text,integer,boolean,text)
  from public,anon,authenticated,service_role;
grant execute on function public.finalize_plan_document_version(uuid,uuid,text,integer,boolean,text) to service_role;

-- Lock the actual rollout rows so settlement serializes with a revoke, global
-- stop, or mode change. Use wall time for grants that expire during lock waits.
create function private.lock_plan_scan_access(p_organization_id uuid)
returns boolean language plpgsql set search_path='' as $$
declare v_mode text;
begin
  select mode into v_mode from private.beta_features where feature_key='plans_metres' for share;
  perform 1 from private.plan_measurement_settings where id=true for share;
  if v_mode='beta' then
    perform 1 from private.beta_organization_access
      where organization_id=p_organization_id and feature_key='plans_metres'
        and revoked_at is null and starts_at<=clock_timestamp()
        and (expires_at is null or expires_at>clock_timestamp()) for share;
    if not found then return false; end if;
  end if;
  return private.organization_feature_enabled(p_organization_id,'plans_metres');
end;
$$;
revoke all on function private.lock_plan_scan_access(uuid) from public,anon,authenticated,service_role;

create function public.enqueue_plan_scan(p_project_id uuid,p_version_id uuid)
returns table(job_id uuid,version_id uuid,status text,attempt_count integer,reason text)
language plpgsql security definer set search_path='' as $$
declare
  v_org uuid;
  v_actor uuid := auth.uid();
  v_document_id uuid;
  v_version public.plan_document_versions%rowtype;
  v_job private.plan_scan_jobs%rowtype;
  v_object_id uuid;
  v_object_version text;
  v_now timestamptz;
begin
  select p.organization_id into v_org from public.projects p where p.id=p_project_id;
  if v_actor is null or v_org is null or not private.is_org_member(v_org) then
    raise exception 'Plan scan access denied' using errcode='42501';
  end if;
  if not private.lock_plan_scan_access(v_org) then
    raise exception 'Plans and measurements are disabled' using errcode='55000';
  end if;
  perform 1 from public.organization_members m where m.organization_id=v_org and m.user_id=v_actor for share;
  if not found then raise exception 'Plan scan access denied' using errcode='42501'; end if;

  select v.document_id into v_document_id from public.plan_document_versions v
    where v.id=p_version_id and v.project_id=p_project_id and v.organization_id=v_org and v.created_by=v_actor;
  perform 1 from public.plan_documents d where d.id=v_document_id and d.project_id=p_project_id
    and d.organization_id=v_org and d.deleted_at is null for share;
  if not found then raise exception 'Plan scan access denied' using errcode='42501'; end if;
  select v.* into v_version from public.plan_document_versions v where v.id=p_version_id and v.document_id=v_document_id
    and v.project_id=p_project_id and v.organization_id=v_org and v.created_by=v_actor and v.deleted_at is null for share;
  if not found then raise exception 'Plan scan access denied' using errcode='42501'; end if;
  if v_version.storage_path is distinct from (v_org::text||'/'||p_project_id::text||'/'||v_document_id::text||'/'||p_version_id::text) then
    raise exception 'Plan upload path is not canonical' using errcode='55000';
  end if;

  select j.* into v_job from private.plan_scan_jobs j where j.version_id=p_version_id;
  if not found then
    v_now := clock_timestamp();
    if v_version.validation_status<>'quarantined' or v_version.created_at<=v_now-interval '2 hours' then
      raise exception 'Plan upload is no longer eligible for scanning' using errcode='55000';
    end if;
    select o.id,o.version into v_object_id,v_object_version from storage.objects o
      where o.bucket_id='project-plans' and o.name=v_version.storage_path
        and o.metadata->>'size'=v_version.file_size_bytes::text;
    if not found then raise exception 'Plan upload is not available for scanning' using errcode='55000'; end if;
    insert into private.plan_scan_jobs as j (version_id,organization_id,project_id,object_id,object_version,deadline_at)
      values (p_version_id,v_org,p_project_id,v_object_id,v_object_version,
        least(v_now+interval '90 minutes',v_version.created_at+interval '2 hours'))
      on conflict on constraint plan_scan_jobs_version_id_key do nothing returning j.* into v_job;
    if not found then
      select j.* into strict v_job from private.plan_scan_jobs j where j.version_id=p_version_id;
    end if;
  end if;
  return query select v_job.id,v_job.version_id,v_job.status,v_job.attempt_count,v_job.reason;
end;
$$;

create function public.get_plan_scan_status(p_project_id uuid)
returns table(job_id uuid,version_id uuid,status text,attempt_count integer,reason text)
language plpgsql stable security definer set search_path='' as $$
declare v_org uuid;
begin
  select p.organization_id into v_org from public.projects p where p.id=p_project_id;
  if v_org is null or not private.is_org_member(v_org) then
    raise exception 'Plan scan access denied' using errcode='42501';
  end if;
  if not private.organization_feature_enabled(v_org,'plans_metres') then
    raise exception 'Plans and measurements are disabled' using errcode='55000';
  end if;
  return query
    select j.id,j.version_id,
      case when timing.timed_out then 'failed'
        when timing.lease_expired or timing.waiting_for_worker then 'retry' else j.status end,
      j.attempt_count,case when timing.timed_out or timing.lease_expired then 'SCAN_TIMEOUT'
        when timing.waiting_for_worker then 'SCAN_UNAVAILABLE' else j.reason end
    from private.plan_scan_jobs j
    join public.plan_document_versions v on v.id=j.version_id and v.project_id=j.project_id and v.organization_id=j.organization_id
    join public.plan_documents d on d.id=v.document_id and d.project_id=v.project_id and d.organization_id=v.organization_id
    cross join lateral (select j.status in ('queued','scanning','retry') and
      (j.deadline_at<=statement_timestamp() or (j.attempt_count=3 and j.lease_expires_at<=statement_timestamp())) as timed_out,
      j.status='scanning' and j.lease_expires_at<=statement_timestamp() as lease_expired,
      j.status='queued' and j.enqueued_at<=statement_timestamp()-interval '2 minutes' as waiting_for_worker) timing
    where j.organization_id=v_org and j.project_id=p_project_id and v.deleted_at is null and d.deleted_at is null
    order by j.enqueued_at desc,j.id limit 100;
end;
$$;

create function public.claim_plan_scan_job(p_organization_id uuid)
returns table(job_id uuid,lease_token uuid,version_id uuid,project_id uuid,storage_path text,
  file_size_bytes bigint,media_type text,actor_user_id uuid)
language plpgsql security definer set search_path='' as $$
declare v_now timestamptz;
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if not private.lock_plan_scan_access(p_organization_id) then return; end if;
  v_now := clock_timestamp();

  -- Expiry ends the job only. Existing Storage reconciliation owns deletion.
  with expired as (
    select j.id from private.plan_scan_jobs j
    where j.organization_id=p_organization_id and j.status in ('queued','scanning','retry')
      and (j.deadline_at<=v_now or (j.attempt_count=3 and j.lease_expires_at<=v_now))
    order by j.deadline_at,j.id limit 8 for update of j skip locked
  )
  update private.plan_scan_jobs j set status='failed',reason='SCAN_TIMEOUT',lease_token=null,lease_expires_at=null
    from expired x where j.id=x.id;

  return query
    with candidate as (
      select j.id,v.storage_path,v.file_size_bytes,d.media_type,v.created_by
      from private.plan_scan_jobs j
      join public.plan_document_versions v on v.id=j.version_id and v.project_id=j.project_id and v.organization_id=j.organization_id
      join public.plan_documents d on d.id=v.document_id and d.project_id=v.project_id and d.organization_id=v.organization_id
      join storage.objects o on o.id=j.object_id and o.bucket_id='project-plans' and o.name=v.storage_path
        and o.version::text is not distinct from j.object_version and o.metadata->>'size'=v.file_size_bytes::text
      where j.organization_id=p_organization_id and j.attempt_count<3 and j.deadline_at>v_now
        and ((j.status in ('queued','retry') and j.available_at<=v_now) or (j.status='scanning' and j.lease_expires_at<=v_now))
        and v.validation_status='quarantined' and v.deleted_at is null and d.deleted_at is null
        and exists (select 1 from public.organization_members m where m.organization_id=j.organization_id and m.user_id=v.created_by)
      order by j.available_at,j.id limit 1 for update of j skip locked
    )
    update private.plan_scan_jobs j set status='scanning',attempt_count=j.attempt_count+1,reason=null,
      lease_token=gen_random_uuid(),lease_expires_at=least(j.deadline_at,v_now+interval '2 minutes'),
      receipt_token=null,receipt_verdict=null,receipt_sha256_hex=null,receipt_page_count=null,receipt_reason=null
      from candidate c where j.id=c.id
      returning j.id,j.lease_token,j.version_id,j.project_id,c.storage_path,c.file_size_bytes,c.media_type,c.created_by;
end;
$$;

create function public.get_plan_scan_lease(p_job_id uuid,p_lease_token uuid,p_organization_id uuid)
returns table(job_id uuid,lease_token uuid,version_id uuid,project_id uuid,storage_path text,
  file_size_bytes bigint,media_type text,actor_user_id uuid,status text,max_pages integer,
  receipt_verdict text,receipt_sha256_hex text,receipt_reason text)
language plpgsql stable security definer set search_path='' as $$
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if not private.organization_feature_enabled(p_organization_id,'plans_metres') then return; end if;
  return query
    select j.id,p_lease_token,j.version_id,j.project_id,v.storage_path,v.file_size_bytes,d.media_type,v.created_by,j.status,
      coalesce((select s.max_pages from private.plan_measurement_settings s where s.id=true),50),
      j.receipt_verdict,j.receipt_sha256_hex,j.receipt_reason
    from private.plan_scan_jobs j
    join public.plan_document_versions v on v.id=j.version_id and v.project_id=j.project_id and v.organization_id=j.organization_id
    join public.plan_documents d on d.id=v.document_id and d.project_id=v.project_id and d.organization_id=v.organization_id
    where j.id=p_job_id and j.organization_id=p_organization_id and v.deleted_at is null and d.deleted_at is null
      and exists (select 1 from public.organization_members m where m.organization_id=j.organization_id and m.user_id=v.created_by)
      and (
        (j.status='scanning' and j.lease_token=p_lease_token and j.lease_expires_at>statement_timestamp()
          and v.validation_status='quarantined' and exists (
            select 1 from storage.objects o where o.id=j.object_id and o.bucket_id='project-plans' and o.name=v.storage_path
              and o.version::text is not distinct from j.object_version and o.metadata->>'size'=v.file_size_bytes::text))
        or (j.status in ('retry','clean','infected','rejected','failed') and j.receipt_token=p_lease_token)
      );
end;
$$;

create function public.finish_plan_scan_job(p_job_id uuid,p_lease_token uuid,p_sha256_hex text,
  p_page_count integer,p_verdict text,p_reason text)
returns table(job_id uuid,version_id uuid,status text,attempt_count integer,reason text)
language plpgsql security definer set search_path='' as $$
declare
  v_job private.plan_scan_jobs%rowtype;
  v_version public.plan_document_versions%rowtype;
  v_actor uuid;
  v_reason text;
  v_max_pages integer;
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_verdict is null or p_verdict not in ('clean','infected','retry','rejected') then
    raise exception 'Invalid scan verdict' using errcode='22023';
  end if;
  v_reason := case p_verdict
    when 'infected' then 'SCAN_INFECTED' when 'rejected' then 'INVALID_STRUCTURE'
    when 'retry' then coalesce(p_reason,'SCAN_UNAVAILABLE') end;
  if (p_reason is not null and p_reason is distinct from v_reason)
    or (p_verdict='retry' and (v_reason not in ('SCAN_UNAVAILABLE','SCAN_TIMEOUT') or p_sha256_hex is not null))
    or (p_sha256_hex is not null and p_sha256_hex !~ '^[0-9a-f]{64}$')
    or (p_verdict<>'clean' and p_page_count is not null)
    or (p_verdict='clean' and (p_sha256_hex is null or p_page_count is null or p_page_count not between 1 and 500)) then
    raise exception 'Invalid scan receipt' using errcode='22023';
  end if;

  select j.* into v_job from private.plan_scan_jobs j where j.id=p_job_id;
  if not found or p_lease_token is null then raise exception 'Plan scan lease denied' using errcode='42501'; end if;
  -- Acquire rollout locks before the queue row, in the same order as claim.
  if not private.lock_plan_scan_access(v_job.organization_id) then
    raise exception 'Plans and measurements are disabled' using errcode='55000';
  end if;
  select v.created_by into v_actor from public.plan_document_versions v where v.id=v_job.version_id;
  perform 1 from public.organization_members m
    where m.organization_id=v_job.organization_id and m.user_id=v_actor for share;
  if not found then raise exception 'Plan scan lease denied' using errcode='42501'; end if;
  -- Follow document deletion and the version-to-job cascade lock order.
  -- Bind to the exact version, project, organization and original uploader.
  perform 1 from public.plan_documents d join public.plan_document_versions v on v.document_id=d.id
    where v.id=v_job.version_id and d.organization_id=v_job.organization_id and d.project_id=v_job.project_id
      and d.deleted_at is null for share of d;
  if not found then raise exception 'Plan scan lease denied' using errcode='42501'; end if;
  select v.* into v_version from public.plan_document_versions v
    where v.id=v_job.version_id and v.organization_id=v_job.organization_id and v.project_id=v_job.project_id
      and v.deleted_at is null for update;
  if not found or v_version.created_by is distinct from v_actor then
    raise exception 'Plan scan lease denied' using errcode='42501';
  end if;
  select j.* into v_job from private.plan_scan_jobs j where j.id=p_job_id and j.version_id=v_version.id
    and j.organization_id=v_version.organization_id and j.project_id=v_version.project_id for update;
  if not found or (p_lease_token is distinct from v_job.lease_token and p_lease_token is distinct from v_job.receipt_token) then
    raise exception 'Plan scan lease denied' using errcode='42501';
  end if;
  -- Recheck natural beta expiry after waiting for the queue/document locks.
  if not private.lock_plan_scan_access(v_job.organization_id) then
    raise exception 'Plans and measurements are disabled' using errcode='55000';
  end if;

  if v_job.receipt_token=p_lease_token then
    if (p_verdict,p_sha256_hex,p_page_count,v_reason) is distinct from
      (v_job.receipt_verdict,v_job.receipt_sha256_hex,v_job.receipt_page_count,v_job.receipt_reason) then
      raise exception 'Scan receipt conflicts with prior settlement' using errcode='22023';
    end if;
    return query select v_job.id,v_job.version_id,v_job.status,v_job.attempt_count,v_job.reason;
    return;
  end if;
  if v_job.status<>'scanning' or v_job.lease_expires_at<=clock_timestamp() or v_version.validation_status<>'quarantined' then
    raise exception 'Plan scan lease expired' using errcode='55000';
  end if;
  if p_verdict<>'retry' then
    perform 1 from storage.objects o where o.id=v_job.object_id and o.bucket_id='project-plans' and o.name=v_version.storage_path
      and o.version::text is not distinct from v_job.object_version and o.metadata->>'size'=v_version.file_size_bytes::text;
    if not found then raise exception 'Plan upload changed during scanning' using errcode='55000'; end if;
    select max_pages into strict v_max_pages from private.plan_measurement_settings where id=true;
    if p_verdict='clean' and p_page_count>v_max_pages then
      raise exception 'Invalid scan receipt' using errcode='22023';
    end if;
    perform private.finalize_plan_document_version(v_version.id,v_version.created_by,p_sha256_hex,p_page_count,
      p_verdict='clean',v_reason);
  end if;

  update private.plan_scan_jobs j set
    status=case when p_verdict='retry' and j.attempt_count=3 then 'failed' else p_verdict end,
    reason=v_reason,available_at=clock_timestamp()+interval '30 seconds'*j.attempt_count,
    lease_token=null,lease_expires_at=null,receipt_token=p_lease_token,receipt_verdict=p_verdict,
    receipt_sha256_hex=p_sha256_hex,receipt_page_count=p_page_count,receipt_reason=v_reason
    where j.id=p_job_id returning j.* into v_job;
  return query select v_job.id,v_job.version_id,v_job.status,v_job.attempt_count,v_job.reason;
end;
$$;

revoke all on function public.enqueue_plan_scan(uuid,uuid),public.get_plan_scan_status(uuid),
  public.claim_plan_scan_job(uuid),public.get_plan_scan_lease(uuid,uuid,uuid),
  public.finish_plan_scan_job(uuid,uuid,text,integer,text,text) from public,anon,authenticated,service_role;
grant execute on function public.enqueue_plan_scan(uuid,uuid),public.get_plan_scan_status(uuid) to authenticated;
grant execute on function public.claim_plan_scan_job(uuid),public.get_plan_scan_lease(uuid,uuid,uuid),
  public.finish_plan_scan_job(uuid,uuid,text,integer,text,text) to service_role;
