/*
  Reconcile terminal plan versions whose exact Storage catalogue entry still
  exists after a purge receipt was marked purged.

  Storage remains the only component allowed to remove physical objects. These
  functions only inspect storage.objects through its existing (bucket_id,name)
  lookup and requeue bounded receipts. Retained capacity uses one value per
  unique version path: the greater of the immutable declared size and the
  catalogue metadata size when that metadata is usable. A catalogued object
  without a usable size reserves at least the effective per-file maximum.
*/

create or replace function public.count_stale_plan_storage(p_cutoff timestamptz)
returns integer language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_count integer;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_cutoff is null or p_cutoff > now() - interval '2 hours 15 minutes' then
    raise exception 'Storage reconciliation safety window not elapsed' using errcode='22023';
  end if;
  select count(*)::integer into v_count
  from public.plan_document_versions v
  left join private.plan_storage_purge_receipts receipt on receipt.version_id=v.id
  where (
      v.deleted_at is null
      and v.validation_status in ('quarantined','rejected')
      and v.created_at < p_cutoff
      and (receipt.id is null or receipt.status='retry' or (receipt.status='pending' and receipt.updated_at < now()-interval '15 minutes'))
    ) or (
      v.deleted_at is not null
      and receipt.reason_code='DELETED_DOCUMENT'
      and (receipt.status='retry' or (receipt.status='pending' and receipt.updated_at < now()-interval '15 minutes'))
    ) or (
      v.created_at < p_cutoff
      and (v.deleted_at is not null or v.validation_status='rejected')
      and receipt.status='purged'
      and exists (
        select 1 from storage.objects object
        where object.bucket_id='project-plans' and object.name=v.storage_path
      )
    );
  return v_count;
end;
$$;

create or replace function public.claim_stale_plan_storage(
  p_cutoff timestamptz,
  p_limit integer default 50
)
returns table(receipt_id uuid, version_id uuid, storage_path text)
language plpgsql security definer set search_path=public,private,pg_temp as $$
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_cutoff is null or p_cutoff > now() - interval '2 hours 15 minutes' then
    raise exception 'Storage reconciliation safety window not elapsed' using errcode='22023';
  end if;
  if p_limit not between 1 and 100 then
    raise exception 'Storage reconciliation limit rejected' using errcode='22023';
  end if;

  return query
  with candidates as (
    select v.id,
      v.storage_path,
      case
        when v.deleted_at is not null then 'DELETED_DOCUMENT'
        when v.validation_status='rejected' then 'REJECTED_FILE'
        else 'ABANDONED_UPLOAD'
      end as reason_code
    from public.plan_document_versions v
    left join private.plan_storage_purge_receipts receipt on receipt.version_id=v.id
    where (
        v.deleted_at is null
        and v.validation_status in ('quarantined','rejected')
        and v.created_at < p_cutoff
        and (receipt.id is null or receipt.status='retry' or (receipt.status='pending' and receipt.updated_at < now()-interval '15 minutes'))
      ) or (
        v.deleted_at is not null
        and receipt.reason_code='DELETED_DOCUMENT'
        and (receipt.status='retry' or (receipt.status='pending' and receipt.updated_at < now()-interval '15 minutes'))
      ) or (
        v.created_at < p_cutoff
        and (v.deleted_at is not null or v.validation_status='rejected')
        and receipt.status='purged'
        and exists (
          select 1 from storage.objects object
          where object.bucket_id='project-plans' and object.name=v.storage_path
        )
      )
    order by v.created_at,v.id
    for update of v skip locked
    limit p_limit
  ), rejected as (
    update public.plan_document_versions v set
      validation_status='rejected',
      rejection_reason=case when v.validation_status='quarantined' then 'ABANDONED_UPLOAD' else v.rejection_reason end
    from candidates c
    where v.id=c.id and v.deleted_at is null and v.validation_status='quarantined'
    returning v.id
  ), receipts as (
    insert into private.plan_storage_purge_receipts(version_id,storage_path,status,reason_code)
    select c.id,c.storage_path,'pending',c.reason_code from candidates c
    on conflict on constraint plan_storage_purge_receipts_version_id_key do update set
      status='pending',
      attempt_count=private.plan_storage_purge_receipts.attempt_count+
        case when private.plan_storage_purge_receipts.status in ('retry','purged')
               or private.plan_storage_purge_receipts.updated_at < now()-interval '15 minutes'
             then 1 else 0 end,
      last_error_code=null,
      claimed_at=now(),
      updated_at=now(),
      purged_at=null
    where private.plan_storage_purge_receipts.status in ('retry','pending')
       or (
         private.plan_storage_purge_receipts.status='purged'
         and exists (
           select 1 from storage.objects object
           where object.bucket_id='project-plans'
             and object.name=private.plan_storage_purge_receipts.storage_path
         )
       )
    returning id,private.plan_storage_purge_receipts.version_id,private.plan_storage_purge_receipts.storage_path
  )
  select receipts.id,receipts.version_id,receipts.storage_path from receipts;
end;
$$;

create or replace function private.enforce_plan_storage_org_limits()
returns trigger language plpgsql security definer
set search_path=public,private,pg_temp as $$
declare
  v_max_retained_bytes bigint;
  v_max_quarantined integer;
  v_max_admissions integer;
  v_max_file_bytes bigint;
  v_retained_bytes numeric;
  v_quarantined integer;
  v_admissions integer;
begin
  perform 1 from public.organizations where id=new.organization_id for update;
  if not found then
    raise exception 'PLAN_STORAGE_ORG_UNKNOWN' using errcode='23503';
  end if;

  select max_org_retained_bytes,max_org_quarantined,max_org_admissions_per_hour,max_file_bytes
    into strict v_max_retained_bytes,v_max_quarantined,v_max_admissions,v_max_file_bytes
  from private.plan_measurement_settings where id=true;

  select count(*)::integer into v_admissions
  from public.plan_document_versions
  where organization_id=new.organization_id and created_at >= now()-interval '1 hour';
  if v_admissions >= v_max_admissions then
    raise exception 'PLAN_STORAGE_ADMISSION_RATE' using errcode='23514';
  end if;

  if new.validation_status='quarantined' then
    select count(*)::integer into v_quarantined
    from public.plan_document_versions
    where organization_id=new.organization_id
      and deleted_at is null and validation_status='quarantined';
    if v_quarantined >= v_max_quarantined then
      raise exception 'PLAN_STORAGE_QUARANTINE_LIMIT' using errcode='23514';
    end if;
  end if;

  select coalesce(sum(case
      when catalogue.object_exists then greatest(
        v.file_size_bytes::numeric,
        coalesce(catalogue.metadata_size_bytes,v_max_file_bytes::numeric)
      )
      else v.file_size_bytes::numeric
    end),0)::numeric into v_retained_bytes
  from public.plan_document_versions v
  left join private.plan_storage_purge_receipts receipt on receipt.version_id=v.id
  left join lateral (
    select count(*) > 0 as object_exists,
      max(case
        when char_length(object.metadata->>'size') between 1 and 20
          and (object.metadata->>'size') ~ '^[0-9]+$'
        then (object.metadata->>'size')::numeric
        else null
      end) as metadata_size_bytes
    from storage.objects object
    where object.bucket_id='project-plans' and object.name=v.storage_path
  ) catalogue on true
  where v.organization_id=new.organization_id
    and (
      receipt.id is null
      or receipt.status <> 'purged'
      or catalogue.object_exists
    );
  if v_retained_bytes + new.file_size_bytes::numeric > v_max_retained_bytes::numeric then
    raise exception 'PLAN_STORAGE_ORG_BYTES' using errcode='23514';
  end if;
  return new;
end;
$$;

revoke all on function public.count_stale_plan_storage(timestamptz) from public,anon,authenticated;
revoke all on function public.claim_stale_plan_storage(timestamptz,integer) from public,anon,authenticated;
grant execute on function public.count_stale_plan_storage(timestamptz) to service_role;
grant execute on function public.claim_stale_plan_storage(timestamptz,integer) to service_role;
revoke all on function private.enforce_plan_storage_org_limits() from public,anon,authenticated,service_role;
