/*
  Durable receipts for bounded cleanup of abandoned Plans & Metres uploads.

  A signed upload token remains valid for two hours. Candidates are therefore
  claimable only after an additional 15-minute safety margin. The claim marks a
  stale quarantine row as rejected before Storage is touched. A failed Storage
  deletion remains retryable and a validated version is never eligible.
*/

create table private.plan_storage_purge_receipts (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.plan_document_versions(id) on delete restrict,
  storage_path text not null,
  status text not null check (status in ('pending','retry','purged')),
  attempt_count integer not null default 1 check (attempt_count between 1 and 1000),
  reason_code text not null check (reason_code in ('ABANDONED_UPLOAD','REJECTED_FILE','DELETED_DOCUMENT')),
  last_error_code text check (last_error_code is null or last_error_code ~ '^[A-Z0-9_]{1,64}$'),
  claimed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  purged_at timestamptz,
  unique(version_id)
);

revoke all on private.plan_storage_purge_receipts from public, anon, authenticated;
grant select on private.plan_storage_purge_receipts to service_role;

create index plan_storage_purge_receipts_retry_idx
  on private.plan_storage_purge_receipts(status,updated_at);

create or replace function private.queue_plan_storage_purge()
returns trigger language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_reason text;
begin
  if new.deleted_at is not null and old.deleted_at is null then
    v_reason := 'DELETED_DOCUMENT';
  elsif new.validation_status='rejected' and old.validation_status='quarantined' then
    v_reason := case when new.rejection_reason='ABANDONED_UPLOAD' then 'ABANDONED_UPLOAD' else 'REJECTED_FILE' end;
  else
    return new;
  end if;
  insert into private.plan_storage_purge_receipts(version_id,storage_path,status,reason_code)
  values(new.id,new.storage_path,'pending',v_reason)
  on conflict(version_id) do update set
    status='pending',
    reason_code=excluded.reason_code,
    last_error_code=null,
    claimed_at=now(),
    updated_at=now(),
    purged_at=null;
  return new;
end;
$$;

create trigger queue_plan_storage_purge_after_update
after update of validation_status,deleted_at on public.plan_document_versions
for each row execute function private.queue_plan_storage_purge();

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
        case when private.plan_storage_purge_receipts.status='retry'
               or private.plan_storage_purge_receipts.updated_at < now()-interval '15 minutes'
             then 1 else 0 end,
      last_error_code=null,
      claimed_at=now(),
      updated_at=now()
    where private.plan_storage_purge_receipts.status in ('retry','pending')
    returning id,private.plan_storage_purge_receipts.version_id,private.plan_storage_purge_receipts.storage_path
  )
  select receipts.id,receipts.version_id,receipts.storage_path from receipts;
end;
$$;

create or replace function public.finish_plan_storage_purge(
  p_receipt_id uuid,
  p_purged boolean,
  p_error_code text default null
)
returns boolean language plpgsql security definer set search_path=public,private,pg_temp as $$
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if not p_purged and coalesce(p_error_code,'') !~ '^[A-Z0-9_]{1,64}$' then
    raise exception 'Sanitized error code required' using errcode='22023';
  end if;
  update private.plan_storage_purge_receipts set
    status=case when p_purged then 'purged' else 'retry' end,
    last_error_code=case when p_purged then null else p_error_code end,
    updated_at=now(),
    purged_at=case when p_purged then now() else null end
  where id=p_receipt_id and status='pending';
  return found;
end;
$$;

create or replace function public.finish_plan_storage_purge_for_version(
  p_version_id uuid,
  p_purged boolean,
  p_error_code text default null
)
returns boolean language plpgsql security definer set search_path=public,private,pg_temp as $$
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if not p_purged and coalesce(p_error_code,'') !~ '^[A-Z0-9_]{1,64}$' then
    raise exception 'Sanitized error code required' using errcode='22023';
  end if;
  update private.plan_storage_purge_receipts set
    status=case when p_purged then 'purged' else 'retry' end,
    last_error_code=case when p_purged then null else p_error_code end,
    updated_at=now(),
    purged_at=case when p_purged then now() else null end
  where version_id=p_version_id and status in ('pending','retry');
  return found;
end;
$$;

revoke all on function public.count_stale_plan_storage(timestamptz) from public,anon,authenticated;
revoke all on function public.claim_stale_plan_storage(timestamptz,integer) from public,anon,authenticated;
revoke all on function public.finish_plan_storage_purge(uuid,boolean,text) from public,anon,authenticated;
revoke all on function public.finish_plan_storage_purge_for_version(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.count_stale_plan_storage(timestamptz) to service_role;
grant execute on function public.claim_stale_plan_storage(timestamptz,integer) to service_role;
grant execute on function public.finish_plan_storage_purge(uuid,boolean,text) to service_role;
grant execute on function public.finish_plan_storage_purge_for_version(uuid,boolean,text) to service_role;
revoke all on function private.queue_plan_storage_purge() from public,anon,authenticated,service_role;
