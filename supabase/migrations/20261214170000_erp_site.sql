/* V2.0 local synthetic ERP site study. Fail closed; no public operational writes. */

insert into private.beta_features(feature_key,name,description,category,mode,available,editable,
  base_access,parent_feature_key,secondary_parent_feature_key,requires_plans_switch,terms) values
('erp_site','Suivi d''exécution chantier','Simuler planning, temps, stock et clôture sur un dossier synthétique.',
 'Futurs modules ERP','closed',true,true,false,null,null,false,'Responsables habilités, sources figées et étude locale uniquement.'),
('central_btp_simulation','Simulation Central BTP','Préparer un message local après clôture, sans connecteur ni réseau.',
 'Futurs modules ERP','closed',true,true,false,'erp_site',null,false,'Simulation locale avec consentement exprès, sans transmission.');

create table private.erp_settings(
  id boolean primary key default true check(id),
  read_enabled boolean not null default false,
  write_enabled boolean not null default false,
  plan_enabled boolean not null default false,
  time_enabled boolean not null default false,
  stock_enabled boolean not null default false,
  review_enabled boolean not null default false,
  central_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into private.erp_settings(id) values(true);

create table private.erp_stock_states(
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  ordered integer not null default 0 check(ordered between 0 and 30),
  received integer not null default 0 check(received between 0 and 30),
  physical integer not null default 0 check(physical between 0 and 30),
  reserved_total integer not null default 0 check(reserved_total between 0 and 30),
  movement_serial integer not null default 0 check(movement_serial>=0),
  order_workspace_id uuid,
  receive_workspace_id uuid,
  unit_cents integer not null default 456 check(unit_cents=456),
  updated_at timestamptz not null default now(),
  check(received<=ordered and reserved_total<=physical)
);

create table private.erp_workspaces(
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  job_id uuid not null references public.jobs(id) on delete restrict,
  quote_id uuid not null references public.estimates(id) on delete restrict,
  quote_fingerprint text not null check(quote_fingerprint ~ '^[0-9a-f]{64}$'),
  source_fingerprint text check(source_fingerprint ~ '^[0-9a-f]{64}$'),
  expected_actual_cents bigint not null check(expected_actual_cents>=0),
  worker_a_id uuid not null references public.employees(id) on delete restrict,
  worker_b_id uuid not null references public.employees(id) on delete restrict,
  current_revision integer not null default 0 check(current_revision between 0 and 1000000),
  schedule_day date,
  schedule_start integer,
  change_approved boolean not null default false,
  need_quantity integer not null default 21 check(need_quantity in (21,23)),
  a_minutes integer,
  a_hourly_cents integer,
  b_minutes integer,
  b_hourly_cents integer,
  received_own boolean not null default false,
  own_reserved integer not null default 0 check(own_reserved between 0 and 30),
  own_issued integer not null default 0 check(own_issued between 0 and 30000000),
  own_returned integer not null default 0 check(own_returned between 0 and 30000000),
  last_own_movement_serial integer not null default 0 check(last_own_movement_serial>=0),
  inventory_quantity integer,
  inventory_movement_serial integer,
  fa_confirmed boolean not null default false,
  bt_confirmed boolean not null default false,
  closed_revision integer,
  close_snapshot jsonb,
  central_transfer_id text check(central_transfer_id ~ '^[0-9a-f]{64}$'),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(project_id),unique(id,organization_id,project_id),unique(job_id),
  constraint erp_workspace_project_org_fk foreign key(project_id,organization_id)
    references public.projects(id,organization_id) on delete cascade,
  check((schedule_day is null)=(schedule_start is null)),
  check(schedule_day is null or schedule_day in (date '2026-12-11',date '2026-12-14')),
  check(schedule_start is null or (schedule_start between 420 and 840 and schedule_start%30=0)),
  check((a_minutes is null)=(a_hourly_cents is null)),
  check((b_minutes is null)=(b_hourly_cents is null)),
  check(a_minutes is null or a_minutes between 1 and 240),
  check(b_minutes is null or b_minutes between 1 and 240),
  check(own_returned<=own_issued),
  check(own_reserved+own_issued-own_returned<=30),
  check((closed_revision is null)=(close_snapshot is null))
);

alter table private.erp_stock_states add constraint erp_stock_order_workspace_fk
  foreign key(order_workspace_id) references private.erp_workspaces(id) on delete restrict;
alter table private.erp_stock_states add constraint erp_stock_receive_workspace_fk
  foreign key(receive_workspace_id) references private.erp_workspaces(id) on delete restrict;

create table private.erp_events(
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  organization_id uuid not null,
  project_id uuid not null,
  revision integer not null check(revision between 1 and 1000000),
  request_id uuid not null,
  request_hash text not null check(request_hash ~ '^[0-9a-f]{64}$'),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check(action in ('schedule','time','correct','approve','order','receive','reserve','release','issue','return','count','document','close','simulate')),
  payload jsonb not null check(jsonb_typeof(payload)='object'),
  hourly_cents integer check(hourly_cents between 1 and 100000),
  created_at timestamptz not null default clock_timestamp(),
  unique(workspace_id,revision),
  unique(organization_id,request_id),
  constraint erp_event_workspace_fk foreign key(workspace_id,organization_id,project_id)
    references private.erp_workspaces(id,organization_id,project_id) on delete cascade,
  check((action in ('time','correct'))=(hourly_cents is not null))
);

create index erp_event_history_idx on private.erp_events(workspace_id,revision);

alter table private.erp_settings enable row level security;
alter table private.erp_stock_states enable row level security;
alter table private.erp_workspaces enable row level security;
alter table private.erp_events enable row level security;
revoke all on private.erp_settings,private.erp_stock_states,private.erp_workspaces,private.erp_events
  from public,anon,authenticated,service_role;

create function private.erp_reject_history_mutation() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'ERP_EVENT_IMMUTABLE' using errcode='55000'; end $$;
create trigger reject_erp_event_mutation before update or delete on private.erp_events
  for each row execute function private.erp_reject_history_mutation();

create function private.erp_access_enabled(p_organization_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select private.is_org_admin(p_organization_id)
    and private.has_entitlement(p_organization_id,'erp_site')
    and private.has_entitlement(p_organization_id,'job_management')
    and private.has_entitlement(p_organization_id,'team_management')
    and private.has_entitlement(p_organization_id,'time_tracking')
    and private.has_entitlement(p_organization_id,'purchase_tracking')
$$;

create function private.erp_payload_valid(p_action text,p_payload jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare keys integer; value_text text;
begin
  if p_action is null or p_payload is null or jsonb_typeof(p_payload)<>'object' then return false; end if;
  select count(*) into keys from jsonb_object_keys(p_payload);
  if p_action='schedule' then
    return keys=2 and p_payload ?& array['day','start']
      and jsonb_typeof(p_payload->'day')='string' and p_payload->>'day' in ('2026-12-11','2026-12-14')
      and jsonb_typeof(p_payload->'start')='number' and p_payload->>'start' ~ '^[0-9]+$'
      and (p_payload->>'start')::integer between 420 and 840 and (p_payload->>'start')::integer%30=0;
  elsif p_action='time' then
    return keys=3 and p_payload ?& array['worker','day','minutes']
      and p_payload->>'worker' in ('A','B') and p_payload->>'day' in ('2026-12-11','2026-12-14')
      and jsonb_typeof(p_payload->'minutes')='number' and p_payload->>'minutes' ~ '^[0-9]+$'
      and (p_payload->>'minutes')::integer between 1 and 240;
  elsif p_action='correct' then
    return keys=4 and p_payload ?& array['worker','day','minutes','reason']
      and p_payload->>'worker' in ('A','B') and p_payload->>'day' in ('2026-12-11','2026-12-14')
      and p_payload->>'reason' in ('pause','oubli','erreur')
      and jsonb_typeof(p_payload->'minutes')='number' and p_payload->>'minutes' ~ '^[0-9]+$'
      and (p_payload->>'minutes')::integer between 1 and 240;
  elsif p_action in ('approve','document') then
    return keys=1 and p_payload ? 'document' and jsonb_typeof(p_payload->'document')='string'
      and ((p_action='approve' and p_payload->>'document'='AV-01')
        or (p_action='document' and p_payload->>'document' in ('FA-01','BT-01')));
  elsif p_action in ('order','receive','reserve','release','issue','return','count') then
    return keys=1 and p_payload ? 'quantity' and jsonb_typeof(p_payload->'quantity')='number'
      and p_payload->>'quantity' ~ '^[0-9]+$'
      and ((p_action in ('order','receive') and (p_payload->>'quantity')::integer=30)
        or (p_action in ('reserve','release','issue','return') and (p_payload->>'quantity')::integer between 1 and 30)
        or (p_action='count' and (p_payload->>'quantity')::numeric between 0 and 1000000));
  elsif p_action='close' then
    return keys=1 and p_payload='{"confirmed":true}'::jsonb;
  elsif p_action='simulate' then
    return keys=2 and p_payload ?& array['consent','transferId']
      and p_payload->'consent'='true'::jsonb and jsonb_typeof(p_payload->'transferId')='string'
      and p_payload->>'transferId' ~ '^[0-9a-f]{64}$';
  end if;
  return false;
exception when others then return false;
end $$;

create function private.erp_hourly_rate(p_worker text,p_day date)
returns integer language sql immutable set search_path='' as $$
  select case when p_worker='A' and p_day=date '2026-12-11' then 4600
    when p_worker='A' and p_day=date '2026-12-14' then 4800
    when p_worker='B' and p_day in (date '2026-12-11',date '2026-12-14') then 4200 end
$$;

create function private.erp_source_fingerprint(p_workspace_id uuid)
returns text language sql stable security definer set search_path='' as $$
  with w as (select * from private.erp_workspaces where id=p_workspace_id),
  j as (select job.* from public.jobs job join w on job.id=w.job_id),
  b as (select budget.* from public.job_budget_snapshots budget join j on budget.job_id=j.id and budget.version=1),
  q as (select private.tce_quote_snapshot(w.quote_id) payload from w),
  t as (select coalesce(jsonb_agg(jsonb_build_array(entry.id,entry.employee_id,entry.work_date,
      entry.minutes,entry.hourly_cost_cents_snapshot,entry.source) order by entry.id),'[]'::jsonb) payload
    from public.time_entries entry join j on entry.job_id=j.id),
  c as (select coalesce(jsonb_agg(jsonb_build_array(entry.id,entry.category,entry.description,
      entry.quantity,entry.amount_ht_cents,entry.incurred_on,entry.source) order by entry.id),'[]'::jsonb) payload
    from public.job_cost_entries entry join j on entry.job_id=j.id),
  o as (select coalesce(jsonb_agg(jsonb_build_array(entry.id,entry.title,entry.status,
      entry.sold_delta_cents,entry.planned_cost_delta_cents) order by entry.id),'[]'::jsonb) payload
    from public.job_change_orders entry join j on entry.job_id=j.id),
  e as (select jsonb_agg(jsonb_build_array(employee.id,employee.status,
      employee.direct_hourly_cost_cents,employee.revision) order by employee.id) payload
    from public.employees employee join w on employee.id in (w.worker_a_id,w.worker_b_id)),
  m as (select jsonb_build_array(model.model_key,model.mechanism_cents,model.minutes,
      model.hourly_cents,model.sale_cents,model.price_date,model.source) payload
    from private.work_library_common_models model where model.model_key='EL-01@1')
  select encode(pg_catalog.sha256(convert_to(jsonb_build_object(
    'workspace',jsonb_build_array(w.organization_id,w.project_id,w.job_id,w.quote_id,w.quote_fingerprint,
      w.expected_actual_cents,w.worker_a_id,w.worker_b_id),
    'job',jsonb_build_array(j.organization_id,j.source_estimate_id,j.source_project_id,j.status,
      j.sold_total_ht_cents,j.initial_budget_cents),
    'budget',jsonb_build_array(b.version,b.sold_total_ht_cents,b.material_cents,b.labor_cents,
      b.subcontract_cents,b.equipment_cents,b.other_cents,b.source_payload),
    'quote',q.payload,'times',t.payload,'costs',c.payload,'orders',o.payload,
    'employees',e.payload,'model',m.payload)::text,'UTF8')),'hex')
  from w join j on true join b on true cross join q cross join t cross join c cross join o cross join e cross join m
$$;

create function private.erp_sources_valid(p_workspace_id uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare
  w private.erp_workspaces%rowtype;
  j public.jobs%rowtype;
  b public.job_budget_snapshots%rowtype;
  q jsonb;
  summary record;
begin
  select * into w from private.erp_workspaces where id=p_workspace_id;
  if w.id is null or w.source_fingerprint is null
     or private.erp_source_fingerprint(w.id) is distinct from w.source_fingerprint then return false; end if;
  select * into j from public.jobs where id=w.job_id and organization_id=w.organization_id
    and source_project_id=w.project_id and source_estimate_id=w.quote_id and status='active';
  if j.id is null then return false; end if;
  b:=private.require_job_budget_v1(j);
  q:=private.tce_quote_snapshot(w.quote_id);
  if q is null or q->>'fingerprint' is distinct from w.quote_fingerprint
     or q->>'number' is distinct from 'DEV-TCE-001' or q->>'status' is distinct from 'accepted'
     or (q->>'version')::integer is distinct from 1
     or jsonb_typeof(q->'items') is distinct from 'array'
     or (select count(*) from jsonb_array_elements(q->'items') item where item->>'code'='EL-01')<>1
     or (select count(*)=1 from jsonb_array_elements(q->'items') item
       where item->>'code'='EL-01' and item->>'unit'='u'
         and jsonb_typeof(item->'quantity') is not distinct from 'number'
         and jsonb_typeof(item->'unitPriceCents') is not distinct from 'number'
         and jsonb_typeof(item->'option') is not distinct from 'boolean'
         and (item->>'quantity')::numeric is not distinct from 21::numeric
         and (item->>'unitPriceCents')::integer is not distinct from 2500
         and (item->>'option')::boolean is not distinct from false) is not true
     or j.sold_total_ht_cents<>839700 or j.initial_budget_cents<>107436
     or b.material_cents<>37044 or b.labor_cents<>69846 or b.other_cents<>546
     or b.subcontract_cents<>0 or b.equipment_cents<>0 then return false; end if;
  select * into summary from private.calculate_job_financial_summary(j);
  if summary.actual_cost_cents is distinct from w.expected_actual_cents then return false; end if;
  return exists(select from public.employees e where e.id=w.worker_a_id
      and e.organization_id=w.organization_id and e.status='active' and e.direct_hourly_cost_cents=4800)
    and exists(select from public.employees e where e.id=w.worker_b_id
      and e.organization_id=w.organization_id and e.status='active' and e.direct_hourly_cost_cents=4200)
    and exists(select from private.work_library_common_models m where m.model_key='EL-01@1'
      and m.mechanism_cents=480 and m.minutes=15 and m.hourly_cents=4600 and m.sale_cents=2500);
exception when others then return false;
end $$;

create function private.erp_time_compatible(p_workspace_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  with target as (
    select organization_id from private.erp_workspaces where id=p_workspace_id
  ), allocations as (
    select w.worker_a_id employee_id,w.schedule_day work_date,w.a_minutes minutes
      from private.erp_workspaces w join target t using(organization_id)
      where w.schedule_day is not null and w.a_minutes is not null
    union all
    select w.worker_b_id,w.schedule_day,w.b_minutes
      from private.erp_workspaces w join target t using(organization_id)
      where w.schedule_day is not null and w.b_minutes is not null
  )
  select exists(select from target) and not exists(
    select from allocations a group by a.employee_id,a.work_date
    having sum(a.minutes)+(select coalesce(sum(t.minutes),0) from public.time_entries t
      where t.employee_id=a.employee_id and t.work_date=a.work_date)>1440
  )
$$;

-- One decision per call in the current snapshot. Never reuse it across statements.
-- A writer takes the commercial, tenant and source locks first. Time and close
-- also recheck their sources after the employee/day lock, which may have waited.
create function private.erp_checked_context(p_workspace_id uuid,p_writing boolean)
returns table(fingerprint text,central_allowed boolean)
language plpgsql stable security definer set search_path='' as $$
declare organization uuid; can_read boolean; can_write boolean;
begin
  select w.organization_id,cfg.read_enabled,cfg.write_enabled into organization,can_read,can_write
    from private.erp_workspaces w join private.erp_settings cfg on cfg.id where w.id=p_workspace_id;
  if can_read is not true or organization is null or private.erp_access_enabled(organization) is not true then
    raise exception 'ERP_ACCESS_CLOSED' using errcode='42501'; end if;
  if p_writing is not false and can_write is not true then
    raise exception 'ERP_WRITE_CLOSED' using errcode='42501'; end if;
  if private.erp_sources_valid(p_workspace_id) is not true then
    raise exception 'ERP_SOURCE_INVALID' using errcode='P2003'; end if;
  if private.erp_time_compatible(p_workspace_id) is not true then
    raise exception 'ERP_TIME_SOURCE_INVALID' using errcode='P2003'; end if;
  central_allowed:=private.has_entitlement(organization,'central_btp_simulation') is true;
  select encode(pg_catalog.sha256(convert_to(jsonb_build_object(
    'workspace',jsonb_build_array(w.id,w.organization_id,w.project_id,w.current_revision,
      w.schedule_day,w.schedule_start,w.change_approved,w.need_quantity,w.a_minutes,w.a_hourly_cents,
      w.b_minutes,w.b_hourly_cents,w.received_own,w.own_reserved,w.own_issued,w.own_returned,
      w.last_own_movement_serial,w.inventory_quantity,w.inventory_movement_serial,w.fa_confirmed,
      w.bt_confirmed,w.closed_revision,w.central_transfer_id),
    'source',w.source_fingerprint,
    'stock',jsonb_build_array(s.ordered,s.received,s.physical,s.reserved_total,s.movement_serial,
      s.order_workspace_id,s.receive_workspace_id,s.unit_cents),
    'settings',jsonb_build_array(cfg.read_enabled,cfg.write_enabled,cfg.plan_enabled,cfg.time_enabled,
      cfg.stock_enabled,cfg.review_enabled,cfg.central_enabled),
    'access',jsonb_build_array(true,central_allowed),
    'commercialRevision',r.revision)::text,'UTF8')),'hex')
    into fingerprint
  from private.erp_workspaces w join private.erp_stock_states s on s.organization_id=w.organization_id
  join private.erp_settings cfg on cfg.id join private.commercial_access_revision r on r.id
  where w.id=p_workspace_id and w.organization_id=organization;
  if fingerprint is null then raise exception 'ERP_SOURCE_INVALID' using errcode='P2003'; end if;
  return next;
end $$;

create function public.get_erp_workspace(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' set timezone='UTC' as $$
declare
  actor uuid:=auth.uid(); organization uuid; actor_role text;
  cfg private.erp_settings%rowtype; w private.erp_workspaces%rowtype; s private.erp_stock_states%rowtype;
  can_write boolean; can_simulate boolean; events jsonb; fp text; summary record; j public.jobs%rowtype;
  plan_control boolean; time_control boolean; stock_control boolean; review_control boolean; central_control boolean;
begin
  if actor is null or p_project_id is null then raise insufficient_privilege; end if;
  select p.organization_id,m.role into organization,actor_role from public.projects p
    join public.organization_members m on m.organization_id=p.organization_id and m.user_id=actor
    where p.id=p_project_id;
  if organization is null or actor_role not in ('owner','admin') then raise insufficient_privilege; end if;
  select * into strict cfg from private.erp_settings where id;
  select * into w from private.erp_workspaces where project_id=p_project_id and organization_id=organization;
  if w.id is null or not cfg.read_enabled then return null; end if;
  begin
    select c.fingerprint,c.central_allowed into strict fp,can_simulate
      from private.erp_checked_context(w.id,false) c;
  exception when insufficient_privilege or sqlstate 'P2003' then return null;
  end;
  select * into s from private.erp_stock_states where organization_id=organization;
  if s.organization_id is null or fp is null
     or w.current_revision<>(select count(*) from private.erp_events e where e.workspace_id=w.id) then return null; end if;
  select * into j from public.jobs where id=w.job_id;
  select * into summary from private.calculate_job_financial_summary(j);
  can_write:=cfg.write_enabled;
  plan_control:=can_write and cfg.plan_enabled and w.closed_revision is null and w.a_minutes is null and w.b_minutes is null;
  time_control:=can_write and cfg.time_enabled and w.closed_revision is null and w.schedule_day is not null;
  stock_control:=can_write and cfg.stock_enabled and w.closed_revision is null;
  review_control:=can_write and cfg.review_enabled and w.closed_revision is null;
  central_control:=can_write and cfg.central_enabled and w.closed_revision is not null
    and can_simulate;
  select coalesce(jsonb_agg(jsonb_build_object('revision',e.revision,'requestId',e.request_id,
    'createdAt',e.created_at,'action',e.action,'payload',e.payload,'hourlyCents',e.hourly_cents)
    order by e.revision),'[]'::jsonb) into events from private.erp_events e where e.workspace_id=w.id;
  return jsonb_build_object('projectId',w.project_id,'organizationId',w.organization_id,
    'revision',w.current_revision,'canSave',can_write,'fingerprint',fp,'asOf','2026-12-14',
    'quote',jsonb_build_object('number','DEV-TCE-001','version',1,'fingerprint',w.quote_fingerprint),
    'base',jsonb_build_object('soldCents',summary.initial_sold_total_ht_cents,
      'budgetCents',summary.initial_budget_cents,'actualCents',summary.actual_cost_cents),
    'controls',jsonb_build_object('plan',plan_control,'time',time_control,'stock',stock_control,
      'review',review_control,'central',central_control),
    'stock',jsonb_build_object('physical',s.physical,'reserved',s.reserved_total),'events',events);
end $$;

create function public.record_erp_event(
  p_project_id uuid,p_expected_revision integer,p_fingerprint text,p_action text,
  p_payload jsonb,p_request_id uuid
) returns jsonb language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
  actor uuid:=auth.uid(); organization uuid; actor_role text;
  cfg private.erp_settings%rowtype; w private.erp_workspaces%rowtype; s private.erp_stock_states%rowtype;
  existing private.erp_events%rowtype; request_hash text; fp text; can_simulate boolean; next_revision integer;
  q integer; worker text; day date; minutes_value integer; rate integer; current_minutes integer;
  transfer text; net_issued integer; el_material bigint; el_labor bigint; el_other bigint;
  sold bigint; budget bigint; actual bigint; close_data jsonb; family text; lock_employee uuid;
begin
  if actor is null or p_project_id is null or p_expected_revision is null or p_expected_revision<0
     or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$'
     or p_action is null or private.erp_payload_valid(p_action,p_payload) is not true
     or p_request_id is null or p_request_id='00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'ERP_INPUT_INVALID' using errcode='22023';
  end if;
  request_hash:=encode(pg_catalog.sha256(convert_to(jsonb_build_array(p_project_id,p_expected_revision,
    p_fingerprint,p_action,p_payload,p_request_id)::text,'UTF8')),'hex');

  perform 1 from private.commercial_access_revision where id for share;
  select * into strict cfg from private.erp_settings where id for share;
  select p.organization_id,m.role into organization,actor_role from public.projects p
    join public.organization_members m on m.organization_id=p.organization_id and m.user_id=actor
    where p.id=p_project_id for share of p,m;
  if organization is null or actor_role not in ('owner','admin') then raise insufficient_privilege; end if;
  select * into s from private.erp_stock_states where organization_id=organization for update;
  perform locked.id from private.erp_workspaces locked where locked.organization_id=organization
    order by locked.id for update;
  select * into w from private.erp_workspaces where project_id=p_project_id and organization_id=organization;
  if w.id is null or s.organization_id is null then raise exception 'ERP_WORKSPACE_MISSING' using errcode='P2002'; end if;

  perform 1 from public.jobs j where j.id=w.job_id for share;
  perform 1 from public.job_budget_snapshots b where b.job_id=w.job_id order by b.version for share;
  perform 1 from public.estimates e where e.id=w.quote_id for share;
  perform 1 from public.employees e where e.id in (w.worker_a_id,w.worker_b_id) order by e.id for share;
  perform 1 from public.time_entries e where e.job_id=w.job_id order by e.id for share;
  perform 1 from public.job_cost_entries e where e.job_id=w.job_id order by e.id for share;
  perform 1 from public.job_change_orders e where e.job_id=w.job_id order by e.id for share;

  select c.fingerprint,c.central_allowed into strict fp,can_simulate
    from private.erp_checked_context(w.id,true) c;

  family:=case when p_action='schedule' then 'plan' when p_action in ('time','correct') then 'time'
    when p_action in ('order','receive','reserve','release','issue','return','count') then 'stock'
    when p_action in ('approve','document','close') then 'review' else 'central' end;
  if (family='plan' and not cfg.plan_enabled) or (family='time' and not cfg.time_enabled)
     or (family='stock' and not cfg.stock_enabled) or (family='review' and not cfg.review_enabled)
     or (family='central' and (not cfg.central_enabled or can_simulate is not true)) then
    raise exception 'ERP_MODULE_CLOSED' using errcode='42501'; end if;

  select * into existing from private.erp_events e
    where e.organization_id=organization and e.request_id=p_request_id;
  if existing.id is not null then
    if existing.workspace_id<>w.id or existing.actor_user_id<>actor
       or existing.request_hash<>request_hash or existing.action<>p_action then
      raise exception 'ERP_IDEMPOTENCY_CONFLICT' using errcode='P2005'; end if;
    return jsonb_build_object('action',existing.action,'requestId',existing.request_id,'revision',existing.revision);
  end if;
  if w.current_revision<>p_expected_revision then
    raise exception 'ERP_STALE_REVISION' using errcode='P2001'; end if;
  if fp is null or fp<>p_fingerprint then
    raise exception 'ERP_STALE_FINGERPRINT' using errcode='P2004'; end if;

  if w.closed_revision is not null and p_action<>'simulate' then
    raise exception 'ERP_ALREADY_CLOSED' using errcode='P2005'; end if;
  if w.closed_revision is null and p_action='simulate' then
    raise exception 'ERP_NOT_CLOSED' using errcode='P2007'; end if;
  next_revision:=w.current_revision+1;

  if p_action='schedule' then
    day:=(p_payload->>'day')::date; q:=(p_payload->>'start')::integer;
    if w.a_minutes is not null or w.b_minutes is not null then raise exception 'ERP_TIME_ALREADY_ENTERED' using errcode='P2007'; end if;
    if w.schedule_day=day and w.schedule_start=q then raise exception 'ERP_DUPLICATE_SCHEDULE' using errcode='P2007'; end if;
    if exists(select from private.erp_workspaces other where other.organization_id=organization and other.id<>w.id
      and other.schedule_day=day and q<other.schedule_start+240 and other.schedule_start<q+240) then
      raise exception 'ERP_SCHEDULE_CONFLICT' using errcode='P2007'; end if;
    update private.erp_workspaces set schedule_day=day,schedule_start=q,updated_at=clock_timestamp() where id=w.id;
  elsif p_action in ('time','correct') then
    worker:=p_payload->>'worker'; day:=(p_payload->>'day')::date; minutes_value:=(p_payload->>'minutes')::integer;
    if w.schedule_day is distinct from day then raise exception 'ERP_DAY_INVALID' using errcode='P2007'; end if;
    lock_employee:=case worker when 'A' then w.worker_a_id else w.worker_b_id end;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(lock_employee::text||':'||day::text,0));
    if private.erp_sources_valid(w.id) is not true or private.erp_time_compatible(w.id) is not true then
      raise exception 'ERP_TIME_SOURCE_INVALID' using errcode='P2003'; end if;
    rate:=private.erp_hourly_rate(worker,day);
    if rate is null or not exists(select from public.employees e
      where e.id=case worker when 'A' then w.worker_a_id else w.worker_b_id end
        and e.organization_id=organization and e.status='active') then
      raise exception 'ERP_WORKER_INVALID' using errcode='P2003'; end if;
    current_minutes:=case worker when 'A' then w.a_minutes else w.b_minutes end;
    if p_action='time' and current_minutes is not null then raise exception 'ERP_TIME_EXISTS' using errcode='P2007'; end if;
    if p_action='correct' and (current_minutes is null or current_minutes=minutes_value) then
      raise exception 'ERP_CORRECTION_INVALID' using errcode='P2007'; end if;
    if (select coalesce(sum(e.minutes),0) from public.time_entries e
      where e.organization_id=organization and e.employee_id=case worker when 'A' then w.worker_a_id else w.worker_b_id end
        and e.work_date=day)
      +(select coalesce(sum(case worker when 'A' then other.a_minutes else other.b_minutes end),0)
        from private.erp_workspaces other where other.organization_id=organization and other.schedule_day=day
          and other.id<>w.id)+minutes_value>1440 then
      raise exception 'ERP_DAILY_TIME_EXCEEDED' using errcode='P2007'; end if;
    if worker='A' then update private.erp_workspaces set a_minutes=minutes_value,a_hourly_cents=rate,
      updated_at=clock_timestamp() where id=w.id;
    else update private.erp_workspaces set b_minutes=minutes_value,b_hourly_cents=rate,
      updated_at=clock_timestamp() where id=w.id; end if;
  elsif p_action='approve' then
    if w.change_approved or w.bt_confirmed then raise exception 'ERP_CHANGE_INVALID' using errcode='P2007'; end if;
    update private.erp_workspaces set change_approved=true,need_quantity=23,updated_at=clock_timestamp() where id=w.id;
  elsif p_action='order' then
    if s.ordered<>0 then raise unique_violation using message='ERP_ORDER_EXISTS'; end if;
    update private.erp_stock_states set ordered=30,order_workspace_id=w.id,updated_at=clock_timestamp()
      where organization_id=organization;
  elsif p_action='receive' then
    if s.ordered<>30 or s.received<>0 or s.order_workspace_id is distinct from w.id then
      raise exception 'ERP_RECEIPT_INVALID' using errcode='P2007'; end if;
    update private.erp_stock_states set received=30,physical=30,receive_workspace_id=w.id,
      movement_serial=movement_serial+1,updated_at=clock_timestamp() where organization_id=organization returning * into s;
    update private.erp_workspaces set received_own=true,last_own_movement_serial=s.movement_serial,
      updated_at=clock_timestamp() where id=w.id;
  elsif p_action in ('reserve','release','issue','return') then
    q:=(p_payload->>'quantity')::integer;
    if s.received<>30 then raise exception 'ERP_STOCK_NOT_RECEIVED' using errcode='P2007'; end if;
    if w.bt_confirmed then raise exception 'ERP_MATERIAL_FROZEN' using errcode='P2007'; end if;
    if p_action='reserve' then
      if q>s.physical-s.reserved_total then raise exception 'ERP_STOCK_UNAVAILABLE' using errcode='P2007'; end if;
      update private.erp_stock_states set reserved_total=reserved_total+q,movement_serial=movement_serial+1,
        updated_at=clock_timestamp() where organization_id=organization returning * into s;
      update private.erp_workspaces set own_reserved=own_reserved+q,last_own_movement_serial=s.movement_serial,
        updated_at=clock_timestamp() where id=w.id;
    elsif p_action='release' then
      if q>w.own_reserved then raise exception 'ERP_RELEASE_INVALID' using errcode='P2007'; end if;
      update private.erp_stock_states set reserved_total=reserved_total-q,movement_serial=movement_serial+1,
        updated_at=clock_timestamp() where organization_id=organization returning * into s;
      update private.erp_workspaces set own_reserved=own_reserved-q,last_own_movement_serial=s.movement_serial,
        updated_at=clock_timestamp() where id=w.id;
    elsif p_action='issue' then
      if not w.received_own or q>w.own_reserved or q>s.physical then raise exception 'ERP_ISSUE_INVALID' using errcode='P2007'; end if;
      update private.erp_stock_states set reserved_total=reserved_total-q,physical=physical-q,
        movement_serial=movement_serial+1,updated_at=clock_timestamp() where organization_id=organization returning * into s;
      update private.erp_workspaces set own_reserved=own_reserved-q,own_issued=own_issued+q,
        last_own_movement_serial=s.movement_serial,updated_at=clock_timestamp() where id=w.id;
    else
      if q>w.own_issued-w.own_returned then raise exception 'ERP_RETURN_INVALID' using errcode='P2007'; end if;
      update private.erp_stock_states set physical=physical+q,movement_serial=movement_serial+1,
        updated_at=clock_timestamp() where organization_id=organization returning * into s;
      update private.erp_workspaces set own_returned=own_returned+q,last_own_movement_serial=s.movement_serial,
        updated_at=clock_timestamp() where id=w.id;
    end if;
  elsif p_action='count' then
    q:=(p_payload->>'quantity')::integer;
    if s.received<>30 or not w.received_own or q<>s.physical
       or (w.inventory_movement_serial=w.last_own_movement_serial and w.inventory_quantity=q) then
      raise exception 'ERP_INVENTORY_INVALID' using errcode='P2007'; end if;
    update private.erp_workspaces set inventory_quantity=q,inventory_movement_serial=last_own_movement_serial,
      updated_at=clock_timestamp() where id=w.id;
  elsif p_action='document' then
    if p_payload->>'document'='FA-01' then
      if not w.received_own or w.fa_confirmed then raise exception 'ERP_FA_INVALID' using errcode='P2007'; end if;
      update private.erp_workspaces set fa_confirmed=true,updated_at=clock_timestamp() where id=w.id;
    else
      net_issued:=w.own_issued-w.own_returned;
      if w.bt_confirmed or not w.fa_confirmed or w.a_minutes is null or w.b_minutes is null
         or w.own_reserved<>0 or net_issued<>w.need_quantity then
        raise exception 'ERP_BT_INVALID' using errcode='P2007'; end if;
      update private.erp_workspaces set bt_confirmed=true,updated_at=clock_timestamp() where id=w.id;
    end if;
  elsif p_action='close' then
    for lock_employee in select value from unnest(array[w.worker_a_id,w.worker_b_id]) value order by value loop
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(lock_employee::text||':'||w.schedule_day::text,0));
    end loop;
    if private.erp_sources_valid(w.id) is not true or private.erp_time_compatible(w.id) is not true then
      raise exception 'ERP_TIME_SOURCE_INVALID' using errcode='P2003'; end if;
    net_issued:=w.own_issued-w.own_returned;
    if w.schedule_day is null or w.a_minutes is null or w.b_minutes is null or not w.received_own
       or not w.fa_confirmed or not w.bt_confirmed or w.own_reserved<>0 or net_issued<>w.need_quantity
       or w.inventory_quantity is distinct from s.physical
       or w.inventory_movement_serial is distinct from w.last_own_movement_serial then
      raise exception 'ERP_CLOSE_INCOMPLETE' using errcode='P2007'; end if;
    el_material:=net_issued*456+net_issued*24;
    el_other:=net_issued*26;
    el_labor:=round(w.a_minutes::numeric*w.a_hourly_cents/60)+round(w.b_minutes::numeric*w.b_hourly_cents/60);
    sold:=839700+case when w.change_approved then 5000 else 0 end;
    budget:=107436+case when w.change_approved then 3360 else 0 end;
    actual:=76860+el_material+el_labor+el_other;
    close_data:=jsonb_build_object('soldCents',sold,'budgetCents',budget,'actualCents',actual,
      'varianceCents',actual-budget,'contributionCents',sold-actual,'complete',true,
      'needQuantity',w.need_quantity,'materialCents',el_material,'laborCents',el_labor,'otherCents',el_other);
    update private.erp_workspaces set closed_revision=next_revision,close_snapshot=close_data,
      updated_at=clock_timestamp() where id=w.id;
  else
    transfer:=encode(pg_catalog.sha256(convert_to('devisia-central-test-v1|'||p_project_id::text||'|'||w.closed_revision::text,'UTF8')),'hex');
    if p_payload->>'transferId'<>transfer or w.central_transfer_id is not null then
      raise exception 'ERP_TRANSFER_INVALID' using errcode='P2007'; end if;
    update private.erp_workspaces set central_transfer_id=transfer,updated_at=clock_timestamp() where id=w.id;
  end if;

  insert into private.erp_events(workspace_id,organization_id,project_id,revision,request_id,
    request_hash,actor_user_id,action,payload,hourly_cents)
  values(w.id,organization,p_project_id,next_revision,p_request_id,request_hash,actor,p_action,p_payload,
    case when p_action in ('time','correct') then rate end);
  update private.erp_workspaces set current_revision=next_revision,updated_at=clock_timestamp() where id=w.id;
  return jsonb_build_object('action',p_action,'requestId',p_request_id,'revision',next_revision);
end $$;

revoke all on function private.erp_reject_history_mutation(),private.erp_access_enabled(uuid),
  private.erp_payload_valid(text,jsonb),
  private.erp_hourly_rate(text,date),private.erp_source_fingerprint(uuid),private.erp_sources_valid(uuid),
  private.erp_time_compatible(uuid),private.erp_checked_context(uuid,boolean),public.get_erp_workspace(uuid),
  public.record_erp_event(uuid,integer,text,text,jsonb,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.get_erp_workspace(uuid),
  public.record_erp_event(uuid,integer,text,text,jsonb,uuid) to authenticated;
