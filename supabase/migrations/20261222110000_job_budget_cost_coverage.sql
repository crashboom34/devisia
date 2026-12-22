-- An unknown internal cost stays unknown when a quote becomes a job.
--
-- quote_cost_items stores 0 for a line without cost, and the job budget is the sum of these rows: a
-- quote without any cost produced a budget of 0 and a planned margin of 100 %. The amounts are kept
-- as they are; the coverage of these amounts is now recorded beside them and returned with the job
-- summary, so that no margin is presented as reliable while a cost is missing.
--
-- Additive: no table is changed, no accepted quote, budget or cost entry is rewritten. Jobs created
-- before this migration get their coverage from their accepted quote, which is immutable.

-- 1. Coverage of the costs of one quote. Same rule as lib/quote-margin.ts: a line is known when it has
-- a material AND a labour cost (0 is a value when it was entered), or when an administrator entered
-- its cost by hand. An empty line without price is ignored.
create function private.quote_cost_coverage(p_estimate_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with lines as (
    select coalesce(nullif(i.value->>'cost_line_key', ''), c.ordinality || '-' || i.ordinality) as line_key,
      case when jsonb_typeof(i.value->'amount_ht') = 'number' then (i.value->>'amount_ht')::numeric else 0 end as sale,
      jsonb_typeof(i.value->'materials_cost') is not distinct from 'number' as material,
      jsonb_typeof(i.value->'labor_cost') is not distinct from 'number' as labor,
      case when jsonb_typeof(i.value->'materials_cost') = 'number' then (i.value->>'materials_cost')::numeric else 0 end
        + case when jsonb_typeof(i.value->'labor_cost') = 'number' then (i.value->>'labor_cost')::numeric else 0 end as cost
    from public.estimates e
    cross join lateral jsonb_array_elements(case when jsonb_typeof(e.categories) = 'array' then e.categories else '[]'::jsonb end) with ordinality c
    cross join lateral jsonb_array_elements(case when jsonb_typeof(c.value->'items') = 'array' then c.value->'items' else '[]'::jsonb end) with ordinality i
    where e.id = p_estimate_id
  ), manual as (
    select regexp_replace(q.line_key, '-(material|labor|unallocated)$', '') as line_key,
      bool_or(q.line_key like '%-material') as material, bool_or(q.line_key like '%-labor') as labor,
      bool_or(q.line_key like '%-unallocated') as whole
    from public.quote_cost_items q where q.estimate_id = p_estimate_id and q.source = 'manual' group by 1
  ), states as (
    select l.sale, case
        when coalesce(m.whole, false) or ((l.material or coalesce(m.material, false)) and (l.labor or coalesce(m.labor, false))) then 'known'
        when l.material or l.labor or coalesce(m.material, false) or coalesce(m.labor, false) then 'partial'
        else 'unknown' end as state,
      l.sale > 0 and l.material and l.labor and l.cost = 0 and m.line_key is null as zero_cost
    from lines l left join manual m using (line_key)
  ), counted as (
    select * from states where not (sale = 0 and state = 'unknown')
  ), totals as (
    select count(*) as lines, count(*) filter (where state = 'known') as known, count(*) filter (where state = 'partial') as partial,
      count(*) filter (where state = 'unknown') as unknown, count(*) filter (where zero_cost) as zero_cost,
      coalesce(round(sum(sale) filter (where state <> 'known') * 100), 0)::bigint as uncovered
    from counted
  )
  select jsonb_build_object(
    'status', case when lines = 0 or known + partial = 0 then 'unknown' when known = lines then 'complete' else 'partial' end,
    'lines', lines, 'known_lines', known, 'partial_lines', partial, 'unknown_lines', unknown,
    'zero_cost_lines', zero_cost, 'uncovered_sale_ht_cents', uncovered)
  from totals;
$$;
comment on function private.quote_cost_coverage(uuid) is
  'Couverture des coûts internes d’un devis. zero_cost_lines : postes vendus avec un coût nul, à vérifier.';
revoke all on function private.quote_cost_coverage(uuid) from public, anon, authenticated, service_role;

-- 2. Coverage of a job: the one recorded with its budget, else the one of its accepted quote.
create function private.job_cost_coverage(p_job_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select b.source_payload->'cost_coverage' from public.job_budget_snapshots b where b.job_id = j.id and b.version = 1),
    case when j.source_estimate_id is not null then private.quote_cost_coverage(j.source_estimate_id) end)
  from public.jobs j where j.id = p_job_id;
$$;
revoke all on function private.job_cost_coverage(uuid) from public, anon, authenticated, service_role;

create function public.list_job_cost_coverage(p_organization_id uuid)
returns table(job_id uuid, cost_coverage jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_organization_id is null or not coalesce(private.can_view_internal_costs(p_organization_id), false)
     or not coalesce(private.has_entitlement(p_organization_id, 'job_management'), false) then
    raise insufficient_privilege;
  end if;
  return query select j.id, private.job_cost_coverage(j.id) from public.jobs j where j.organization_id = p_organization_id;
end;
$$;
revoke all on function public.list_job_cost_coverage(uuid) from public, anon, authenticated, service_role;
grant execute on function public.list_job_cost_coverage(uuid) to authenticated;

-- 3. Recorded with the budget at acceptance, returned with the job summary.
do $$
declare
  v_patch record;
  v_definition text;
begin
  for v_patch in select * from (values
    ('public.accept_estimate_and_create_job(uuid)',
      'jsonb_build_object(''estimate_id'', v_estimate.id, ''captured_at'', now())',
      'jsonb_build_object(''estimate_id'', v_estimate.id, ''captured_at'', now(), ''cost_coverage'', private.quote_cost_coverage(v_estimate.id))'),
    ('public.get_job_financial_summary(uuid)',
      'to_jsonb(summary) from',
      'to_jsonb(summary) || jsonb_build_object(''cost_coverage'', private.job_cost_coverage(v_job.id)) from')
  ) as patches(signature, before, after)
  loop
    v_definition := pg_catalog.pg_get_functiondef(v_patch.signature::regprocedure);
    if (length(v_definition) - length(replace(v_definition, v_patch.before, ''))) <> length(v_patch.before) then
      raise exception using errcode = '55000', message = 'COST_COVERAGE_PREREQUISITE_MISMATCH', detail = v_patch.signature;
    end if;
    execute replace(v_definition, v_patch.before, v_patch.after);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
