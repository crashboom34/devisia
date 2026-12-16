-- Incident visibility plus an idempotent, manual recovery preparation for an
-- expired immutable upload. This migration does not mutate the source version,
-- enqueue, claim, retry, settle or purge any scanner job.

-- One recovery target at most may be prepared for an expired immutable upload.
-- The registry is private and stores no file name, Storage locator or signed URL.
create table private.plan_scan_recoveries (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  organization_id uuid not null,
  project_id uuid not null,
  document_id uuid not null,
  source_version_id uuid not null unique,
  target_version_id uuid not null unique,
  requested_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  check (source_version_id<>target_version_id)
);

alter table private.plan_scan_recoveries enable row level security;
revoke all on private.plan_scan_recoveries from public,anon,authenticated,service_role;

create function public.get_project_plan_scanner_status(p_project_id uuid)
returns table(
  project_id uuid,
  reachability text,
  last_poll_at timestamptz,
  last_job_claimed_at timestamptz
)
language plpgsql stable security definer set search_path='' as $$
declare
  v_organization_id uuid;
begin
  select project.organization_id into v_organization_id
  from public.projects project
  where project.id=p_project_id;

  -- Mirror the effective Plans read policies: authenticated organization
  -- membership, the global Plans switch and the organization entitlement.
  if auth.uid() is null or v_organization_id is null
    or not private.plan_access_for_member(v_organization_id) then
    raise exception 'Project plan scan access denied' using errcode='42501';
  end if;

  return query
    select p_project_id,
      case
        when heartbeat.last_poll_at is null then 'never_seen'
        when heartbeat.last_poll_at>=statement_timestamp()-interval '3 minutes' then 'reachable'
        when heartbeat.last_poll_at>=statement_timestamp()-interval '10 minutes' then 'stale'
        else 'offline'
      end,
      heartbeat.last_poll_at,
      heartbeat.last_job_claimed_at
    from (values (v_organization_id)) requested(organization_id)
    left join private.plan_scanner_heartbeats heartbeat
      on heartbeat.organization_id=requested.organization_id;
end;
$$;

create function public.list_project_plan_scan_versions(p_project_id uuid)
returns table(
  document_id uuid,
  version_id uuid,
  version_number integer,
  scan_state text,
  reason text,
  attempt_count integer,
  created_at timestamptz,
  enqueued_at timestamptz,
  deadline_at timestamptz
)
language plpgsql stable security definer set search_path='' as $$
declare
  v_organization_id uuid;
begin
  select project.organization_id into v_organization_id
  from public.projects project
  where project.id=p_project_id;

  if auth.uid() is null or v_organization_id is null
    or not private.plan_access_for_member(v_organization_id) then
    raise exception 'Project plan scan access denied' using errcode='42501';
  end if;

  return query
    select version.document_id,
      version.id,
      version.version_number,
      case
        when version.validation_status='validated' then 'validated'
        when version.validation_status='rejected'
          or job.status in ('infected','rejected') then 'rejected'
        when job.id is not null and (
          job.deadline_at<=statement_timestamp()
          or job.status='failed' and job.reason='SCAN_TIMEOUT'
          or job.status in ('queued','scanning','retry') and job.attempt_count=3
            and job.lease_expires_at<=statement_timestamp()
        ) then 'expired'
        when job.status='scanning' and job.lease_expires_at>statement_timestamp() then 'scanning'
        when job.status in ('queued','retry')
          or job.status='scanning' and job.lease_expires_at<=statement_timestamp()
          or job.id is null and version.created_at>statement_timestamp()-interval '2 minutes'
          then 'waiting'
        else 'failed'
      end,
      case
        when version.validation_status='validated' then null
        when job.id is not null and (
          job.deadline_at<=statement_timestamp()
          or job.status='failed' and job.reason='SCAN_TIMEOUT'
          or job.status in ('queued','scanning','retry') and job.attempt_count=3
            and job.lease_expires_at<=statement_timestamp()
        ) then 'SCAN_TIMEOUT'
        when job.status='queued'
          and job.enqueued_at<=statement_timestamp()-interval '2 minutes'
          then 'SCAN_UNAVAILABLE'
        else coalesce(job.reason,version.rejection_reason)
      end,
      coalesce(job.attempt_count,0),
      version.created_at,
      job.enqueued_at,
      job.deadline_at
    from public.plan_document_versions version
    join public.plan_documents document
      on document.id=version.document_id
      and document.organization_id=version.organization_id
      and document.project_id=version.project_id
    left join private.plan_scan_jobs job
      on job.version_id=version.id
      and job.organization_id=version.organization_id
      and job.project_id=version.project_id
    where version.organization_id=v_organization_id
      and version.project_id=p_project_id
      and version.deleted_at is null
      and document.deleted_at is null
    order by version.created_at desc,version.id;
end;
$$;

create function public.list_blocked_plan_scan_alerts()
returns table(
  organization_id uuid,
  project_id uuid,
  document_id uuid,
  version_id uuid,
  scan_state text,
  reason text,
  blocked_since timestamptz,
  last_poll_at timestamptz,
  reachability text
)
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not public.is_super_admin() then
    raise exception 'Super administrator access required' using errcode='42501';
  end if;

  return query
    with blocked as (
      select version.organization_id,
        version.project_id,
        version.document_id,
        version.id as version_id,
        case
          when job.id is null then 'failed'
          when job.deadline_at<=statement_timestamp()
            or job.status='failed' and job.reason='SCAN_TIMEOUT'
            then 'expired'
          when job.status='failed' then 'failed'
          else 'waiting'
        end as scan_state,
        case
          when job.id is null then 'SCAN_UNAVAILABLE'
          when job.deadline_at<=statement_timestamp()
            or job.status='failed' and job.reason='SCAN_TIMEOUT'
            then 'SCAN_TIMEOUT'
          when job.status='queued' then 'SCAN_UNAVAILABLE'
          when job.status='scanning' and job.lease_expires_at<=statement_timestamp()
            then 'SCAN_TIMEOUT'
          else job.reason
        end as reason,
        case
          when job.id is null then version.created_at+interval '2 minutes'
          when job.deadline_at<=statement_timestamp()
            or job.status='failed' and job.reason='SCAN_TIMEOUT'
            then job.deadline_at
          when job.status='failed' then
            job.available_at-(job.attempt_count*30)*interval '1 second'
          when job.status='queued' then job.enqueued_at+interval '2 minutes'
          when job.status='retry' then job.available_at
          else job.lease_expires_at
        end as blocked_since
      from public.plan_document_versions version
      join public.plan_documents document
        on document.id=version.document_id
        and document.organization_id=version.organization_id
        and document.project_id=version.project_id
      left join private.plan_scan_jobs job
        on job.version_id=version.id
        and job.organization_id=version.organization_id
        and job.project_id=version.project_id
      where version.validation_status='quarantined'
        and version.deleted_at is null
        and document.deleted_at is null
        and (
          job.id is null and version.created_at<=statement_timestamp()-interval '2 minutes'
          or job.deadline_at<=statement_timestamp()
          or job.status='failed'
          or job.status='queued' and job.enqueued_at<=statement_timestamp()-interval '2 minutes'
          or job.status='retry' and job.available_at<=statement_timestamp()
          or job.status='scanning' and job.lease_expires_at<=statement_timestamp()
        )
    )
    select blocked.organization_id,
      blocked.project_id,
      blocked.document_id,
      blocked.version_id,
      blocked.scan_state,
      blocked.reason,
      blocked.blocked_since,
      heartbeat.last_poll_at,
      case
        when heartbeat.last_poll_at is null then 'never_seen'
        when heartbeat.last_poll_at>=statement_timestamp()-interval '3 minutes' then 'reachable'
        when heartbeat.last_poll_at>=statement_timestamp()-interval '10 minutes' then 'stale'
        else 'offline'
      end
    from blocked
    left join private.plan_scanner_heartbeats heartbeat
      on heartbeat.organization_id=blocked.organization_id
    order by blocked.blocked_since,blocked.version_id;
end;
$$;

-- Prepare one immutable target for a manual re-upload of the original file.
-- Replays return the same target. This RPC never returns a Storage path or URL.
create function public.prepare_expired_plan_scan_recovery(
  p_project_id uuid,
  p_document_id uuid,
  p_expired_version_id uuid,
  p_request_id uuid
)
returns table(
  recovery_id uuid,
  request_id uuid,
  project_id uuid,
  document_id uuid,
  source_version_id uuid,
  target_version_id uuid,
  target_version_number integer,
  recovery_state text,
  upload_required boolean,
  idempotent boolean,
  scanner_last_poll_at timestamptz
)
language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid := auth.uid();
  v_organization_id uuid;
  v_document public.plan_documents%rowtype;
  v_source public.plan_document_versions%rowtype;
  v_source_job private.plan_scan_jobs%rowtype;
  v_recovery private.plan_scan_recoveries%rowtype;
  v_request private.plan_scan_recoveries%rowtype;
  v_target public.plan_document_versions%rowtype;
  v_target_job private.plan_scan_jobs%rowtype;
  v_object_present boolean;
  v_idempotent boolean := false;
  v_state text;
  v_scanner_last_poll_at timestamptz;
begin
  if p_request_id is null then
    raise exception 'Plan recovery request id is required' using errcode='22023';
  end if;

  select project.organization_id into v_organization_id
  from public.projects project
  where project.id=p_project_id;
  if v_actor is null or v_organization_id is null
    or not private.is_org_member(v_organization_id) then
    raise exception 'Plan recovery access denied' using errcode='42501';
  end if;
  if not private.lock_plan_scan_access(v_organization_id) then
    raise exception 'Plans and measurements are disabled' using errcode='55000';
  end if;
  perform 1 from public.organization_members member
  where member.organization_id=v_organization_id and member.user_id=v_actor
  for share;
  if not found then
    raise exception 'Plan recovery access denied' using errcode='42501';
  end if;

  select document.* into v_document
  from public.plan_documents document
  where document.id=p_document_id
    and document.project_id=p_project_id
    and document.organization_id=v_organization_id
    and document.deleted_at is null
  for update;
  if not found then
    raise exception 'Plan recovery access denied' using errcode='42501';
  end if;

  select version.* into v_source
  from public.plan_document_versions version
  where version.id=p_expired_version_id
    and version.document_id=p_document_id
    and version.project_id=p_project_id
    and version.organization_id=v_organization_id
    and version.deleted_at is null
  for update;
  if not found then
    raise exception 'Plan recovery access denied' using errcode='42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_document.id::text,0));

  select recovery.* into v_request
  from private.plan_scan_recoveries recovery
  where recovery.request_id=p_request_id;
  if found and v_request.source_version_id<>v_source.id then
    raise exception 'Plan recovery request idempotency conflict' using errcode='23505';
  end if;

  select heartbeat.last_poll_at into v_scanner_last_poll_at
  from private.plan_scanner_heartbeats heartbeat
  where heartbeat.organization_id=v_organization_id;
  if v_scanner_last_poll_at is null
    or v_scanner_last_poll_at<statement_timestamp()-interval '3 minutes' then
    raise exception 'Plan scanner is not reachable' using errcode='55000';
  end if;

  select recovery.* into v_recovery
  from private.plan_scan_recoveries recovery
  where recovery.source_version_id=v_source.id;

  if found then
    select version.* into v_target
    from public.plan_document_versions version
    where version.id=v_recovery.target_version_id
      and version.document_id=v_document.id
      and version.project_id=p_project_id
      and version.organization_id=v_organization_id
      and version.deleted_at is null;
    if not found or exists(
      select from public.plan_document_versions newer
      where newer.document_id=v_document.id
        and newer.organization_id=v_organization_id
        and newer.project_id=p_project_id
        and newer.deleted_at is null
        and newer.version_number>v_target.version_number
    ) then
      raise exception 'Plan recovery target is no longer current' using errcode='55000';
    end if;
    v_idempotent := true;
  else
    select job.* into v_source_job
    from private.plan_scan_jobs job
    where job.version_id=v_source.id
      and job.organization_id=v_organization_id
      and job.project_id=p_project_id
    for share;
    if v_source.validation_status<>'quarantined'
      or v_source_job.id is null
      or not (
        v_source_job.status='failed' and v_source_job.reason='SCAN_TIMEOUT'
        or v_source_job.status in ('queued','scanning','retry')
          and v_source_job.deadline_at<=statement_timestamp()
        or v_source_job.status='scanning' and v_source_job.attempt_count=3
          and v_source_job.lease_expires_at<=statement_timestamp()
      ) then
      raise exception 'Plan version is not eligible for recovery' using errcode='55000';
    end if;
    if exists(
      select from public.plan_document_versions newer
      where newer.document_id=v_document.id
        and newer.organization_id=v_organization_id
        and newer.project_id=p_project_id
        and newer.deleted_at is null
        and newer.version_number>v_source.version_number
    ) then
      raise exception 'Plan recovery source is no longer current' using errcode='55000';
    end if;

    v_target.id := gen_random_uuid();
    v_target.version_number := v_source.version_number+1;
    insert into public.plan_document_versions(
      id,document_id,organization_id,project_id,version_number,storage_path,
      file_size_bytes,created_by
    ) values (
      v_target.id,v_document.id,v_organization_id,p_project_id,v_target.version_number,
      v_organization_id::text||'/'||p_project_id::text||'/'||v_document.id::text||'/'||v_target.id::text,
      v_source.file_size_bytes,v_actor
    ) returning * into v_target;

    insert into private.plan_scan_recoveries(
      request_id,organization_id,project_id,document_id,source_version_id,target_version_id,requested_by
    ) values (
      p_request_id,v_organization_id,p_project_id,v_document.id,v_source.id,v_target.id,v_actor
    ) returning * into v_recovery;
  end if;

  select job.* into v_target_job
  from private.plan_scan_jobs job
  where job.version_id=v_target.id
    and job.organization_id=v_organization_id
    and job.project_id=p_project_id;
  select exists(
    select from storage.objects object
    where object.bucket_id='project-plans' and object.name=v_target.storage_path
  ) into v_object_present;

  v_state := case
    when v_target.validation_status='validated' then 'validated'
    when v_target.validation_status='rejected'
      or v_target_job.status in ('infected','rejected') then 'rejected'
    when v_target_job.id is not null and (
      v_target_job.deadline_at<=statement_timestamp()
      or v_target_job.status='failed' and v_target_job.reason='SCAN_TIMEOUT'
      or v_target_job.status='scanning' and v_target_job.attempt_count=3
        and v_target_job.lease_expires_at<=statement_timestamp()
    ) then 'expired'
    when v_target_job.status='scanning'
      and v_target_job.lease_expires_at>statement_timestamp() then 'scanning'
    when v_target_job.status in ('queued','retry')
      or v_target_job.status='scanning'
        and v_target_job.lease_expires_at<=statement_timestamp() then 'waiting'
    when v_target_job.id is not null then 'failed'
    when v_object_present then 'uploaded'
    else 'upload_required'
  end;

  return query select
    v_recovery.id,
    v_recovery.request_id,
    v_recovery.project_id,
    v_recovery.document_id,
    v_recovery.source_version_id,
    v_recovery.target_version_id,
    v_target.version_number,
    v_state,
    v_state='upload_required',
    v_idempotent,
    v_scanner_last_poll_at;
end;
$$;

revoke all on function public.get_project_plan_scanner_status(uuid),
  public.list_project_plan_scan_versions(uuid),
  public.list_blocked_plan_scan_alerts(),
  public.prepare_expired_plan_scan_recovery(uuid,uuid,uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.get_project_plan_scanner_status(uuid),
  public.list_project_plan_scan_versions(uuid),
  public.list_blocked_plan_scan_alerts(),
  public.prepare_expired_plan_scan_recovery(uuid,uuid,uuid,uuid)
  to authenticated;

