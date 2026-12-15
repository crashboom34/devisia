-- Candidate only. This additive migration follows the Plans & Métrés access gate.
create table public.project_knowledge_facts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  operation_id uuid not null,
  previous_id uuid unique references public.project_knowledge_facts(id),
  revision integer not null check (revision > 0),
  kind text not null check (kind in ('ceiling_height','project_surface','habitable_area','levels','room_count','window_count','area','length','count','volume','dimension','material','annotation')),
  label text not null check (length(label) between 1 and 200),
  value jsonb not null,
  unit text,
  level text check (length(level) between 1 and 100),
  room text check (length(room) between 1 and 120),
  work text check (length(work) between 1 and 120),
  method text not null check (method in ('documented','observation_ai','hypothesis','geometry','artisan')),
  status text not null check (status in ('observed','validated','rejected')),
  source_version_id uuid references public.plan_document_versions(id),
  source_page integer,
  source_zone jsonb,
  hypotheses text check (length(hypotheses) <= 500),
  actor_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique(project_id,operation_id),
  foreign key (project_id,organization_id) references public.projects(id,organization_id),
  check ((source_version_id is null and source_page is null and source_zone is null)
     or (source_version_id is not null and source_page is not null and source_page > 0)),
  check (source_version_id is not null or method in ('artisan','hypothesis')),
  check (status <> 'validated' or method not in ('observation_ai','hypothesis')),
  check (room is null or level is not null),
  check (coalesce(case
    when kind in ('annotation','material') then unit is null and jsonb_typeof(value)='string'
      and length(value #>> '{}') between 1 and 500
    when jsonb_typeof(value)='number' then case
      when kind in ('levels','room_count','window_count','count') then unit='u'
        and (value #>> '{}')::numeric between 0 and 1000000
        and trunc((value #>> '{}')::numeric)=(value #>> '{}')::numeric
      else unit=case when kind in ('area','project_surface','habitable_area') then 'm²' when kind='volume' then 'm³' else 'm' end
        and (value #>> '{}')::numeric > 0
        and (value #>> '{}')::numeric <= case when kind='ceiling_height' then 100 else 1000000000 end
      end
    else false end,false))
);
alter table public.project_knowledge_facts enable row level security;
revoke all on public.project_knowledge_facts from public, anon, authenticated, service_role;
create index project_knowledge_facts_project_history on public.project_knowledge_facts(project_id,created_at desc,id);

create function private.assert_project_knowledge_access(p_project_id uuid,p_write boolean)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid;
begin
  select organization_id into v_org from public.projects where id=p_project_id;
  if auth.uid() is null or v_org is null or not private.is_org_member(v_org)
    or (p_write and not private.is_org_admin(v_org)) then
    raise exception 'Project knowledge access denied' using errcode='42501';
  end if;
  if not private.plan_measurement_enabled() then
    raise exception 'Project knowledge disabled' using errcode='55000';
  end if;
  return v_org;
end;
$$;
revoke all on function private.assert_project_knowledge_access(uuid,boolean) from public,anon,authenticated,service_role;

create function public.save_project_knowledge_fact(p_project_id uuid,p_operation_id uuid,p_fact jsonb,p_previous_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
  v_previous public.project_knowledge_facts;
  v_version public.plan_document_versions;
  v_id uuid;
  v_zone jsonb;
  v_source uuid;
  v_page integer;
begin
  v_org := private.assert_project_knowledge_access(p_project_id,true);
  if p_operation_id is null or jsonb_typeof(p_fact) is distinct from 'object' or octet_length(p_fact::text)>5000 then
    raise exception 'Invalid knowledge input' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('devisia-knowledge:' || p_project_id::text,0));
  select id into v_id from public.project_knowledge_facts
    where project_id=p_project_id and operation_id=p_operation_id and actor_id=auth.uid();
  if found then return v_id; end if;
  if (select count(*) from public.project_knowledge_facts where project_id=p_project_id) >= 500 then
    raise exception 'Project knowledge capacity reached' using errcode='55000';
  end if;
  if p_previous_id is not null then
    select * into v_previous from public.project_knowledge_facts
      where id=p_previous_id and organization_id=v_org and project_id=p_project_id;
    if not found or exists(select 1 from public.project_knowledge_facts where previous_id=p_previous_id) then
      raise exception 'Previous knowledge revision unavailable' using errcode='23505';
    end if;
    v_source := v_previous.source_version_id;
    v_page := v_previous.source_page;
    v_zone := v_previous.source_zone;
  else
    v_source := (p_fact->>'sourceVersionId')::uuid;
    v_page := (p_fact->>'sourcePage')::integer;
    v_zone := nullif(p_fact->'sourceZone','null'::jsonb);
    if v_zone is not null and (
      jsonb_typeof(v_zone) <> 'array' or jsonb_array_length(v_zone) not between 1 and 8
      or exists(select 1 from jsonb_array_elements(v_zone) pt
        where jsonb_typeof(pt) is distinct from 'object'
          or jsonb_typeof(pt->'x') is distinct from 'number' or jsonb_typeof(pt->'y') is distinct from 'number'
          or (pt->>'x')::numeric not between 0 and 1 or (pt->>'y')::numeric not between 0 and 1)
    ) then raise exception 'Invalid source zone' using errcode='22023'; end if;
  end if;
  if v_source is not null then
    select * into v_version from public.plan_document_versions
      where id=v_source and organization_id=v_org and project_id=p_project_id
        and validation_status='validated' and deleted_at is null;
    if not found or v_page is null or v_page not between 1 and v_version.page_count then
      raise exception 'Document source unavailable' using errcode='23514';
    end if;
  end if;
  insert into public.project_knowledge_facts(
    organization_id,project_id,operation_id,previous_id,revision,kind,label,value,unit,level,room,work,
    method,status,source_version_id,source_page,source_zone,hypotheses,actor_id)
  values(v_org,p_project_id,p_operation_id,p_previous_id,coalesce(v_previous.revision,0)+1,
    coalesce(v_previous.kind,p_fact->>'kind'),coalesce(v_previous.label,btrim(p_fact->>'label')),
    p_fact->'value',case when p_previous_id is not null then v_previous.unit else p_fact->>'unit' end,
    case when p_previous_id is not null then v_previous.level else nullif(btrim(p_fact->>'level'),'') end,
    case when p_previous_id is not null then v_previous.room else nullif(btrim(p_fact->>'room'),'') end,
    case when p_previous_id is not null then v_previous.work else nullif(btrim(p_fact->>'work'),'') end,
    case when p_previous_id is null then p_fact->>'method'
      when v_previous.value=p_fact->'value' then v_previous.method else 'artisan' end,
    p_fact->>'status',v_source,v_page,v_zone,p_fact->>'hypotheses',auth.uid()) returning id into v_id;

  if p_previous_id is not null then
    -- Invalidate only dependent quantities. Quote snapshots stay immutable and
    -- the existing proposal guard rejects a new application of stale measurements.
    update public.plan_measurements m set status='rejected'
    where m.project_id=p_project_id and m.organization_id=v_org and m.status<>'rejected'
      and m.source->>'knowledgeFactId'=p_previous_id::text;
  end if;
  return v_id;
end;
$$;
revoke all on function public.save_project_knowledge_fact(uuid,uuid,jsonb,uuid) from public,anon,service_role;
grant execute on function public.save_project_knowledge_fact(uuid,uuid,jsonb,uuid) to authenticated;

create function public.list_project_knowledge(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid;
begin
  v_org := private.assert_project_knowledge_access(p_project_id,false);
  return coalesce((
    select jsonb_agg(to_jsonb(k) - 'operation_id' - 'actor_id' || jsonb_build_object(
      'document_name',d.original_file_name,'document_id',v.document_id,'document_revision',v.version_number,
      'source_available',k.source_version_id is null or (v.deleted_at is null and v.validation_status='validated')
    ) order by k.created_at desc,k.id)
    from public.project_knowledge_facts k
    left join public.plan_document_versions v on v.id=k.source_version_id
    left join public.plan_documents d on d.id=v.document_id
    where k.project_id=p_project_id and k.organization_id=v_org
  ),'[]'::jsonb);
end;
$$;
revoke all on function public.list_project_knowledge(uuid) from public,anon,service_role;
grant execute on function public.list_project_knowledge(uuid) to authenticated;

create function public.list_project_knowledge_answers(p_project_id uuid)
returns table(answer_key text, answer_value text, answer_unit text, fact_ids uuid[], sources jsonb, validated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid;
begin
  v_org := private.assert_project_knowledge_access(p_project_id,false);
  return query
    with candidates as (
      select k.*, v.document_id, d.original_file_name,
        case k.kind when 'project_surface' then 'surface-projet-m2'
          when 'levels' then 'nombre-niveaux' when 'window_count' then 'nombre-fenetres'
          when 'ceiling_height' then 'hauteur-sous-plafond-m' end as question_key
      from public.project_knowledge_facts k
      left join public.plan_document_versions v on v.id=k.source_version_id
      left join public.plan_documents d on d.id=v.document_id
      where k.project_id=p_project_id and k.organization_id=v_org
        and k.kind in ('project_surface','levels','window_count','ceiling_height')
        and k.level is null and k.room is null and k.work is null
        and k.status in ('validated','observed') and k.method not in ('hypothesis','observation_ai')
        and not exists(select 1 from public.project_knowledge_facts r where r.previous_id=k.id)
        and (k.source_version_id is null or (v.deleted_at is null and v.validation_status='validated'
          and not exists(select 1 from public.plan_document_versions newer where newer.document_id=v.document_id
            and newer.version_number>v.version_number and newer.deleted_at is null
            and newer.validation_status='validated')))
    )
    select c.question_key,
      min(c.value #>> '{}'),
      nullif(min(c.unit),'u'),
      array_agg(c.id order by c.created_at,c.id) filter(where c.status='validated'),
      jsonb_agg(jsonb_build_object(
        'fact_id',c.id,'source_type',case when c.source_version_id is null then 'artisan' else 'plan' end,
        'document_id',c.document_id,'document_version_id',c.source_version_id,'page_number',c.source_page,
        'label',case when c.source_version_id is null then c.label else left(c.original_file_name,180) end
      ) order by c.created_at,c.id) filter(where c.status='validated'),
      max(c.created_at) filter(where c.status='validated')
    from candidates c group by c.question_key
    having count(distinct jsonb_build_array(c.value,c.unit))=1
      and count(*) filter(where c.status='validated') between 1 and 20;
end;
$$;
revoke all on function public.list_project_knowledge_answers(uuid) from public,anon,service_role;
grant execute on function public.list_project_knowledge_answers(uuid) to authenticated;

create function private.guard_plan_knowledge_dependency()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='UPDATE' and old.source ? 'knowledgeFactId'
    and (old.source->>'knowledgeFactId') is distinct from (new.source->>'knowledgeFactId') then
    raise exception 'Knowledge dependency is immutable' using errcode='55000';
  end if;
  if new.source ? 'knowledgeFactId' and new.status <> 'rejected' then
    if not pg_try_advisory_xact_lock(hashtextextended('devisia-knowledge:' || new.project_id::text,0)) then
      raise exception 'Knowledge correction in progress' using errcode='40001';
    end if;
    if new.kind <> 'volume' or new.method <> 'geometric' or not exists(
      select 1 from public.project_knowledge_facts k
      left join public.plan_document_versions v on v.id=k.source_version_id
      where k.id::text=new.source->>'knowledgeFactId' and k.project_id=new.project_id
        and k.organization_id=new.organization_id and k.status='validated' and k.kind='ceiling_height'
        and (k.source_version_id is null or (v.deleted_at is null and v.validation_status='validated'))
        and not exists(select 1 from public.plan_document_versions newer where newer.document_id=v.document_id
          and newer.version_number>v.version_number and newer.deleted_at is null and newer.validation_status='validated')
        and k.value=new.source->'heightMeters'
        and not exists(select 1 from public.project_knowledge_facts r where r.previous_id=k.id)
    ) then raise exception 'Validated current height required' using errcode='23514'; end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_plan_knowledge_dependency() from public,anon,authenticated,service_role;
create trigger guard_plan_knowledge_dependency before insert or update on public.plan_measurements
for each row execute function private.guard_plan_knowledge_dependency();

create function private.guard_plan_knowledge_quote()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status='applied' and old.status is distinct from new.status and exists(
    select 1 from public.plan_quote_proposal_items i join public.plan_measurements m on m.id=i.measurement_id
    where i.proposal_id=new.id and m.source ? 'knowledgeFactId'
  ) then
    perform pg_advisory_xact_lock(hashtextextended('devisia-knowledge:' || new.project_id::text,0));
    if exists(
      select 1 from public.plan_quote_proposal_items i join public.plan_measurements m on m.id=i.measurement_id
      left join public.project_knowledge_facts k on k.id::text=m.source->>'knowledgeFactId'
      left join public.plan_document_versions v on v.id=k.source_version_id
      where i.proposal_id=new.id and (
        m.status<>'validated' or m.source ? 'knowledgeFactId' and (
          k.id is null or k.status<>'validated'
          or exists(select 1 from public.project_knowledge_facts r where r.previous_id=k.id)
          or k.source_version_id is not null and (v.deleted_at is not null or v.validation_status<>'validated'
            or exists(select 1 from public.plan_document_versions newer where newer.document_id=v.document_id
              and newer.version_number>v.version_number and newer.deleted_at is null and newer.validation_status='validated'))
        )
      )
    ) then raise exception 'Obsolete measurement for this proposal' using errcode='55000'; end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_plan_knowledge_quote() from public,anon,authenticated,service_role;
create trigger guard_plan_knowledge_quote before update of status on public.plan_quote_proposals
for each row execute function private.guard_plan_knowledge_quote();
