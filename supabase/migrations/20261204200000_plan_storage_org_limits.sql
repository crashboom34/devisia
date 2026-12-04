/*
  Per-organization admission limits for Plans & Metres storage.

  The organization row is locked before counts are read so concurrent version
  reservations for the same tenant cannot each pass on a stale snapshot.
  Other organizations keep independent locks and limits.
*/

alter table private.plan_measurement_settings
  add column max_org_retained_bytes bigint not null default 1073741824
    check (max_org_retained_bytes between 1048576 and 107374182400),
  add column max_org_quarantined integer not null default 4
    check (max_org_quarantined between 1 and 100),
  add column max_org_admissions_per_hour integer not null default 30
    check (max_org_admissions_per_hour between 1 and 10000);

create or replace function private.enforce_plan_storage_org_limits()
returns trigger language plpgsql security definer
set search_path=public,private,pg_temp as $$
declare
  v_max_retained_bytes bigint;
  v_max_quarantined integer;
  v_max_admissions integer;
  v_retained_bytes bigint;
  v_quarantined integer;
  v_admissions integer;
begin
  perform 1 from public.organizations where id=new.organization_id for update;
  if not found then
    raise exception 'PLAN_STORAGE_ORG_UNKNOWN' using errcode='23503';
  end if;

  select max_org_retained_bytes,max_org_quarantined,max_org_admissions_per_hour
    into strict v_max_retained_bytes,v_max_quarantined,v_max_admissions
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

  select coalesce(sum(v.file_size_bytes),0)::bigint into v_retained_bytes
  from public.plan_document_versions v
  left join private.plan_storage_purge_receipts receipt on receipt.version_id=v.id
  where v.organization_id=new.organization_id
    and (receipt.id is null or receipt.status <> 'purged');
  if v_retained_bytes + new.file_size_bytes > v_max_retained_bytes then
      raise exception 'PLAN_STORAGE_ORG_BYTES' using errcode='23514';
  end if;
  return new;
end;
$$;

create trigger enforce_plan_storage_org_limits_before_insert
before insert on public.plan_document_versions
for each row execute function private.enforce_plan_storage_org_limits();

revoke all on function private.enforce_plan_storage_org_limits() from public,anon,authenticated,service_role;
