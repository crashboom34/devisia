-- Internal costs, margins and job profitability are confidential.
-- Default: owners and admins of the organization. Exception: a named member, granted by them.
-- Additive for rows. Requires 20261221120000 (four-argument duplicate_quote).
-- Specification: docs/architecture/CONFIDENTIALITE_RENTABILITE.md

-- 1. Named grants. A revoked grant stays as history; a removed member never recovers one.
create table private.internal_cost_access (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  revoked_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz
);
create unique index internal_cost_access_active on private.internal_cost_access(organization_id, user_id)
  where revoked_at is null;
create index internal_cost_access_user on private.internal_cost_access(user_id);
alter table private.internal_cost_access enable row level security;
revoke all on private.internal_cost_access from public, anon, authenticated, service_role;

create function private.can_view_internal_costs(p_organization_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = p_organization_id and m.user_id = (select auth.uid())
      and (m.role in ('owner', 'admin') or exists (
        select 1 from private.internal_cost_access a
        where a.organization_id = m.organization_id and a.user_id = m.user_id and a.revoked_at is null))
  );
$$;
revoke all on function private.can_view_internal_costs(uuid) from public, anon, authenticated, service_role;
grant execute on function private.can_view_internal_costs(uuid) to authenticated;

create function private.close_internal_cost_access()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update private.internal_cost_access set revoked_at = now(), revoked_by = (select auth.uid())
  where organization_id = old.organization_id and user_id = old.user_id and revoked_at is null;
  return null;
end;
$$;
revoke all on function private.close_internal_cost_access() from public, anon, authenticated, service_role;
create trigger close_internal_cost_access after delete on public.organization_members
  for each row execute function private.close_internal_cost_access();

create function public.list_internal_cost_access(p_organization_id uuid)
returns table(user_id uuid, email text, member_role text, allowed boolean, granted_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_organization_id is null or not coalesce(private.is_org_admin(p_organization_id), false) then
    raise exception using errcode = '42501', message = 'Organization administration required';
  end if;
  return query
  select m.user_id, u.email::text, m.role::text, m.role in ('owner', 'admin') or a.id is not null, a.granted_at
  from public.organization_members m
  join auth.users u on u.id = m.user_id
  left join private.internal_cost_access a
    on a.organization_id = m.organization_id and a.user_id = m.user_id and a.revoked_at is null
  where m.organization_id = p_organization_id
  order by m.role = 'member', u.email, m.user_id;
end;
$$;

create function public.set_internal_cost_access(p_organization_id uuid, p_user_id uuid, p_allowed boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_role text;
begin
  if p_organization_id is null or not coalesce(private.is_org_admin(p_organization_id), false) then
    raise exception using errcode = '42501', message = 'Organization administration required';
  end if;
  if p_user_id is null or p_allowed is null then
    raise exception using errcode = '22023', message = 'Invalid internal cost access request';
  end if;
  -- Serializes concurrent changes on the same member.
  select m.role into v_role from public.organization_members m
  where m.organization_id = p_organization_id and m.user_id = p_user_id for update;
  if not found then
    raise exception using errcode = '42501', message = 'Member not found or access denied';
  end if;
  if v_role in ('owner', 'admin') then
    raise exception using errcode = '22023', message = 'Owners and admins always see internal costs';
  end if;
  if p_allowed then
    insert into private.internal_cost_access(organization_id, user_id, granted_by)
    values (p_organization_id, p_user_id, (select auth.uid()))
    on conflict (organization_id, user_id) where revoked_at is null do nothing;
  else
    update private.internal_cost_access a set revoked_at = now(), revoked_by = (select auth.uid())
    where a.organization_id = p_organization_id and a.user_id = p_user_id and a.revoked_at is null;
  end if;
  return p_allowed;
end;
$$;
revoke all on function public.list_internal_cost_access(uuid),
  public.set_internal_cost_access(uuid, uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.list_internal_cost_access(uuid),
  public.set_internal_cost_access(uuid, uuid, boolean) to authenticated;

-- 2. Rows that are costs, budgets or margins. Write policies are unchanged.
drop policy "Members read quote internal costs" on public.quote_cost_items;
create policy "Authorized members read quote internal costs" on public.quote_cost_items for select to authenticated
  using (private.can_view_internal_costs(organization_id) and private.has_entitlement(organization_id, 'cost_engine_basic'));
drop policy "Members read budget snapshots" on public.job_budget_snapshots;
create policy "Authorized members read budget snapshots" on public.job_budget_snapshots for select to authenticated
  using (private.can_view_internal_costs(organization_id) and private.has_entitlement(organization_id, 'job_management'));
drop policy "Members read job costs" on public.job_cost_entries;
create policy "Authorized members read job costs" on public.job_cost_entries for select to authenticated
  using (private.can_view_internal_costs(organization_id) and private.has_entitlement(organization_id, 'purchase_tracking'));
drop policy "Members read job change orders" on public.job_change_orders;
create policy "Authorized members read job change orders" on public.job_change_orders for select to authenticated
  using ((select private.can_view_internal_costs(organization_id)) and (select private.has_entitlement(organization_id, 'job_management')));
drop policy "Members read job performance snapshots" on public.job_performance_snapshots;
create policy "Authorized members read job performance snapshots" on public.job_performance_snapshots for select to authenticated
  using ((select private.can_view_internal_costs(organization_id)) and (select private.has_entitlement(organization_id, 'historical_cost_learning')));
-- jobs.initial_budget_cents is still selected by the frontend kept for rollback, so the column
-- stays readable and the row is restricted. Other members use list_organization_jobs below.
drop policy "Members read jobs" on public.jobs;
create policy "Authorized members read jobs" on public.jobs for select to authenticated
  using (private.can_view_internal_costs(organization_id) and private.has_entitlement(organization_id, 'job_management'));

-- 3. Columns that embed costs. No frontend, current or kept for rollback, selects them directly.
-- A column added later to these tables must be granted explicitly.
do $$
declare
  v_columns text;
begin
  select string_agg(quote_ident(attname), ', ' order by attnum) into strict v_columns from pg_catalog.pg_attribute
  where attrelid = 'public.estimates'::regclass and attnum > 0 and not attisdropped
    and attname not in ('categories', 'line_items', 'estimate_data');
  revoke select on public.estimates from authenticated;
  execute format('grant select (%s) on public.estimates to authenticated', v_columns);
  select string_agg(quote_ident(attname), ', ' order by attnum) into strict v_columns from pg_catalog.pg_attribute
  where attrelid = 'public.time_entries'::regclass and attnum > 0 and not attisdropped
    and attname <> 'hourly_cost_cents_snapshot';
  revoke select on public.time_entries from authenticated;
  execute format('grant select (%s) on public.time_entries to authenticated', v_columns);
end;
$$;

-- 4. The only browser source of quote lines. Without the right, lines are rebuilt from an
-- allowlist: an internal field added later stays hidden until someone lists it here.
create function private.commercial_quote_categories(p_categories jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_categories) is distinct from 'array' then p_categories else
    coalesce((select jsonb_agg(
      (select coalesce(jsonb_object_agg(c.key, c.value), '{}') from jsonb_each(category.value) c
        where c.key in ('name', 'description', 'subtotal_ht', 'subtotal_tva', 'subtotal_ttc'))
      || jsonb_build_object('items', coalesce((select jsonb_agg(
          (select coalesce(jsonb_object_agg(f.key, f.value), '{}') from jsonb_each(item.value) f
            where f.key in ('cost_line_key', 'poste', 'description', 'quantity', 'unit', 'unit_price_ht', 'amount_ht',
              'tva_percent', 'tva_amount', 'amount_ttc')) order by item.ordinality)
        from jsonb_array_elements(case when jsonb_typeof(category.value->'items') = 'array'
          then category.value->'items' else '[]' end) with ordinality item
        where jsonb_typeof(item.value) = 'object'), '[]'))
      order by category.ordinality)
    from jsonb_array_elements(p_categories) with ordinality category
    where jsonb_typeof(category.value) = 'object'), '[]') end;
$$;
revoke all on function private.commercial_quote_categories(jsonb) from public, anon, authenticated, service_role;

-- Definer because the caller can no longer select the embedded cost columns. The membership
-- check and the organization filter carry the isolation.
create or replace function public.get_project_estimates_for_client(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_organization_id uuid;
  v_show_model_names boolean;
  v_costs boolean;
  v_result jsonb;
begin
  select organization_id into v_organization_id from public.projects where id = p_project_id;
  if v_organization_id is null or not coalesce(private.is_org_member(v_organization_id), false) then
    raise exception 'Project access denied' using errcode = '42501';
  end if;
  v_costs := coalesce(private.can_view_internal_costs(v_organization_id), false);
  select expose_model_names_to_clients into v_show_model_names
  from public.ai_system_settings where id = true;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', estimate.id,
      'project_id', estimate.project_id,
      'organization_id', estimate.organization_id,
      'internal_costs_visible', v_costs,
      'estimate_data', case when v_costs then estimate.estimate_data else
        (select coalesce(jsonb_object_agg(d.key, d.value), '{}') from jsonb_each(
          case when jsonb_typeof(estimate.estimate_data) = 'object' then estimate.estimate_data else '{}' end) d
          where d.key in ('status', 'vat_status', 'reviewed_at', 'refinement_version', 'project_description',
            'assumptions', 'missing', 'origin')) end,
      'estimate_kind', estimate.estimate_kind,
      'scenario_type', estimate.scenario_type,
      'total_amount', estimate.total_amount,
      'categories', case when v_costs then estimate.categories
        else private.commercial_quote_categories(estimate.categories) end,
      'estimate_number', estimate.estimate_number,
      'quote_title', estimate.quote_title,
      'client_name', estimate.client_name,
      'client_address', estimate.client_address,
      'options_not_included', estimate.options_not_included,
      'estimate_date', estimate.estimate_date,
      'validity_days', estimate.validity_days,
      'payment_terms', estimate.payment_terms,
      'execution_delay', estimate.execution_delay,
      'deposit_required', estimate.deposit_required,
      'special_conditions', estimate.special_conditions,
      'quote_document_settings_snapshot', estimate.quote_document_settings_snapshot,
      'total_ht', estimate.total_ht,
      'total_tva', estimate.total_tva,
      'total_ttc', estimate.total_ttc,
      'discount_amount', estimate.discount_amount,
      'discount_percent', estimate.discount_percent,
      'model_used', case when v_show_model_names then estimate.model_used else null end,
      'scenario_justification', estimate.scenario_justification,
      'quote_status', estimate.quote_status,
      'revision', estimate.revision,
      'is_active', estimate.is_active,
      'created_at', estimate.created_at
    ) order by estimate.scenario_type asc nulls last, estimate.created_at desc), '[]'::jsonb)
    into v_result
  from public.estimates estimate
  where estimate.project_id = p_project_id and estimate.organization_id = v_organization_id;
  return v_result;
end;
$$;
revoke all on function public.get_project_estimates_for_client(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_project_estimates_for_client(uuid) to authenticated;

-- 5. duplicate_quote keeps the caller's rights for every write. Only its read of the source
-- goes through this helper, limited to administrators of the source organization.
create function private.quote_copy_source(p_source_id uuid)
returns setof public.estimates language sql stable security definer set search_path = '' as $$
  select e.* from public.estimates e
  where e.id = p_source_id and e.estimate_kind = 'quote' and private.is_org_admin(e.organization_id);
$$;
revoke all on function private.quote_copy_source(uuid) from public, anon, authenticated, service_role;
grant execute on function private.quote_copy_source(uuid) to authenticated;

-- 6. Jobs without budget for every member, for the list and the search.
create function private.visible_jobs(p_organization_id uuid)
returns table(id uuid, organization_id uuid, name text, client_name text, status text,
  sold_total_ht_cents bigint, created_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select j.id, j.organization_id, j.name::text, j.client_name::text, j.status::text,
    j.sold_total_ht_cents, j.created_at, j.updated_at
  from public.jobs j
  where j.organization_id = p_organization_id and private.is_org_member(p_organization_id)
    and private.has_entitlement(p_organization_id, 'job_management');
$$;
revoke all on function private.visible_jobs(uuid) from public, anon, authenticated, service_role;
grant execute on function private.visible_jobs(uuid) to authenticated;

create function public.list_organization_jobs(p_organization_id uuid)
returns table(id uuid, name text, client_name text, status text, sold_total_ht_cents bigint,
  created_at timestamptz, internal_costs_visible boolean)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_organization_id is null or not coalesce(private.is_org_member(p_organization_id), false)
     or not coalesce(private.has_entitlement(p_organization_id, 'job_management'), false) then
    raise exception using errcode = '42501', message = 'Jobs unavailable';
  end if;
  return query select j.id, j.name, j.client_name, j.status, j.sold_total_ht_cents, j.created_at,
    private.can_view_internal_costs(p_organization_id)
  from private.visible_jobs(p_organization_id) j order by j.created_at desc, j.id;
end;
$$;
revoke all on function public.list_organization_jobs(uuid) from public, anon, authenticated, service_role;
grant execute on function public.list_organization_jobs(uuid) to authenticated;

-- 7. One expression changes in each of these functions. Patching the installed definition keeps
-- the rest byte for byte, and any unexpected definition stops the migration.
do $$
declare
  v_patch record;
  v_definition text;
begin
  for v_patch in select * from (values
    ('public.duplicate_quote(uuid,text,uuid,uuid)', 'from public.estimates e', 'from private.quote_copy_source(p_source_id) e'),
    ('public.search_workspace(uuid,text)', 'from public.jobs j', 'from private.visible_jobs(org) j'),
    ('public.get_job_financial_summary(uuid)', 'private.is_org_admin(j.organization_id)', 'private.can_view_internal_costs(j.organization_id)')
  ) as patches(signature, before, after)
  loop
    v_definition := pg_catalog.pg_get_functiondef(v_patch.signature::regprocedure);
    if (length(v_definition) - length(replace(v_definition, v_patch.before, ''))) <> length(v_patch.before) then
      raise exception using errcode = '55000', message = 'INTERNAL_COST_PREREQUISITE_MISMATCH', detail = v_patch.signature;
    end if;
    execute replace(v_definition, v_patch.before, v_patch.after);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
