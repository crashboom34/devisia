-- A successful empty claim is the scanner heartbeat. It proves that the
-- dedicated broker credential, target guard, ClamAV health/signature check in
-- the worker and the database call all succeeded. It does not expose a worker
-- token or a lease to the browser.
create table private.plan_scanner_heartbeats (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  first_poll_at timestamptz not null,
  last_poll_at timestamptz not null,
  last_job_claimed_at timestamptz,
  poll_count bigint not null default 1 check (poll_count > 0),
  check (first_poll_at <= last_poll_at),
  check (last_job_claimed_at is null or last_job_claimed_at <= last_poll_at)
);

alter table private.plan_scanner_heartbeats enable row level security;
revoke all on private.plan_scanner_heartbeats from public, anon, authenticated, service_role;

create or replace function public.claim_plan_scan_job(p_organization_id uuid)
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

  -- This upsert is in the claim transaction. Any later SQL failure rolls it
  -- back, so a failed poll cannot advance the externally visible heartbeat.
  insert into private.plan_scanner_heartbeats as heartbeat
    (organization_id,first_poll_at,last_poll_at,poll_count)
  values (p_organization_id,v_now,v_now,1)
  on conflict (organization_id) do update set
    last_poll_at=excluded.last_poll_at,
    poll_count=heartbeat.poll_count+1;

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
    ), claimed as (
      update private.plan_scan_jobs j set status='scanning',attempt_count=j.attempt_count+1,reason=null,
        lease_token=gen_random_uuid(),lease_expires_at=least(j.deadline_at,v_now+interval '2 minutes'),
        receipt_token=null,receipt_verdict=null,receipt_sha256_hex=null,receipt_page_count=null,receipt_reason=null
      from candidate c where j.id=c.id
      returning j.id,j.lease_token,j.version_id,j.project_id,c.storage_path,c.file_size_bytes,c.media_type,c.created_by
    ), marked as (
      update private.plan_scanner_heartbeats heartbeat set last_job_claimed_at=v_now
      from claimed where heartbeat.organization_id=p_organization_id
      returning heartbeat.organization_id
    )
    select c.id,c.lease_token,c.version_id,c.project_id,c.storage_path,c.file_size_bytes,c.media_type,c.created_by
    from claimed c left join marked on marked.organization_id=p_organization_id;
end;
$$;

-- Status is deliberately derived at read time. A stale record can never be
-- presented as reachable after the worker stops or its heartbeat fails.
create function public.get_plan_scanner_status()
returns table(
  organization_id uuid,
  reachability text,
  last_poll_at timestamptz,
  last_job_claimed_at timestamptz,
  pending_jobs bigint,
  scanning_jobs bigint,
  failed_jobs bigint
)
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not public.is_super_admin() then
    raise exception 'Super administrator access required' using errcode='42501';
  end if;
  return query
    select heartbeat.organization_id,
      case
        when heartbeat.last_poll_at >= statement_timestamp()-interval '3 minutes' then 'reachable'
        when heartbeat.last_poll_at >= statement_timestamp()-interval '10 minutes' then 'stale'
        else 'offline'
      end,
      heartbeat.last_poll_at,
      heartbeat.last_job_claimed_at,
      count(job.id) filter (where job.status in ('queued','retry')),
      count(job.id) filter (where job.status='scanning'),
      count(job.id) filter (where job.status='failed')
    from private.plan_scanner_heartbeats heartbeat
    left join private.plan_scan_jobs job on job.organization_id=heartbeat.organization_id
    group by heartbeat.organization_id,heartbeat.last_poll_at,heartbeat.last_job_claimed_at
    order by heartbeat.last_poll_at desc,heartbeat.organization_id;
end;
$$;

revoke all on function public.get_plan_scanner_status() from public, anon, service_role;
grant execute on function public.get_plan_scanner_status() to authenticated;
