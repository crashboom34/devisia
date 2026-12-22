\set ON_ERROR_STOP on
-- Unknown, partial, zero and manual internal costs, from the quote to the job summary. Runs after
-- confidentiality-v26.sql on the same disposable database. Synthetic data only.
\set owner '13700000-0000-4000-8000-000000000003'
\set project '13700000-0000-4000-9000-000000000003'

create function pg_temp.ok(passed boolean, label text) returns text language plpgsql as $$
begin
  if passed is distinct from true then raise exception 'Échec coûts V2.6 : %', label; end if;
  return 'OK coûts V2.6 ' || label;
end $$;
create function pg_temp.line(label text, costs jsonb, sale numeric default 100) returns jsonb language sql as $$
  select jsonb_build_object('cost_line_key', label, 'poste', label, 'quantity', 1, 'unit', 'u', 'unit_price_ht', sale,
    'amount_ht', sale, 'tva_percent', 20, 'tva_amount', round(sale * 0.2, 2), 'amount_ttc', round(sale * 1.2, 2)) || costs;
$$;
create function pg_temp.quote(id uuid, project uuid, org uuid, variadic items jsonb[]) returns uuid language sql as $$
  insert into public.estimates(id, project_id, user_id, organization_id, estimate_kind, quote_status, quote_title, categories, total_ht, total_tva, total_ttc, total_amount)
  select id, project, org, org, 'quote', 'draft', 'Couverture', jsonb_build_array(jsonb_build_object('name', 'Lot', 'items', to_jsonb(items),
      'subtotal_ht', ht, 'subtotal_tva', tva, 'subtotal_ttc', ht + tva)), ht, tva, ht + tva, ht + tva
  from (select sum((i->>'amount_ht')::numeric) as ht, sum((i->>'tva_amount')::numeric) as tva from unnest(items) i) t returning id;
$$;

select pg_temp.ok(current_database() like 'devisia137_%_consolidation', 'base locale dédiée');
select set_config('request.jwt.claims', jsonb_build_object('sub', :'owner', 'role', 'authenticated')::text, false);
select pg_temp.quote('26110000-0000-4000-a000-000000000001', :'project', :'owner', pg_temp.line('a', '{}'), pg_temp.line('b', '{"materials_cost":null,"labor_cost":null}')) as none,
  pg_temp.quote('26110000-0000-4000-a000-000000000002', :'project', :'owner', pg_temp.line('a', '{"materials_cost":40,"labor_cost":20}'), pg_temp.line('b', '{"materials_cost":30}'),
    pg_temp.line('c', '{}'), pg_temp.line('d', '{"materials_cost":0,"labor_cost":0}'), pg_temp.line('vide', '{}', 0)) as mixed,
  pg_temp.quote('26110000-0000-4000-a000-000000000003', :'project', :'owner', pg_temp.line('a', '{"materials_cost":0,"labor_cost":60}'), pg_temp.line('b', '{"materials_cost":10,"labor_cost":0}')) as complete \gset

select pg_temp.ok(private.quote_cost_coverage(:'none') = '{"status":"unknown","lines":2,"known_lines":0,"partial_lines":0,"unknown_lines":2,"zero_cost_lines":0,"uncovered_sale_ht_cents":20000}', 'devis sans aucun coût : inconnu');
select pg_temp.ok(private.quote_cost_coverage(:'mixed') = '{"status":"partial","lines":4,"known_lines":2,"partial_lines":1,"unknown_lines":1,"zero_cost_lines":1,"uncovered_sale_ht_cents":20000}', 'coût partiel, inconnu et nul distingués, ligne vide ignorée');
select pg_temp.ok(private.quote_cost_coverage(:'complete')->>'status' = 'complete' and private.quote_cost_coverage(:'complete')->>'zero_cost_lines' = '0', 'zéro saisi d’un seul côté : coût connu');
-- An administrator's manual cost completes the line it belongs to, and only that line.
update public.quote_cost_items set other_cost_cents = 4500 where estimate_id = :'mixed' and line_key = 'c-unallocated';
select pg_temp.ok(private.quote_cost_coverage(:'mixed')->>'known_lines' = '3' and private.quote_cost_coverage(:'mixed')->>'status' = 'partial', 'coût saisi à la main reconnu');

set role authenticated;
select public.accept_estimate_and_create_job(:'none') as job_none \gset
select public.accept_estimate_and_create_job(:'complete') as job_complete \gset
select pg_temp.ok(public.get_job_financial_summary(:'job_none')->'cost_coverage'->>'status' = 'unknown'
  and (public.get_job_financial_summary(:'job_none')->>'initial_budget_cents')::bigint = 0, 'chantier sans coût : budget nul signalé inconnu');
select pg_temp.ok(public.get_job_financial_summary(:'job_complete')->'cost_coverage'->>'status' = 'complete'
  and (public.get_job_financial_summary(:'job_complete')->>'initial_budget_cents')::bigint = 7000, 'chantier complet : budget exact');
reset role;
select pg_temp.ok((select source_payload ? 'cost_coverage' from public.job_budget_snapshots where job_id = :'job_none'), 'couverture figée avec le budget');
-- A job accepted before this migration has no recorded coverage: it is read from its immutable quote.
alter table public.job_budget_snapshots disable trigger user;
update public.job_budget_snapshots set source_payload = source_payload - 'cost_coverage' where job_id = :'job_complete';
alter table public.job_budget_snapshots enable trigger user;
set role authenticated;
select pg_temp.ok(public.get_job_financial_summary(:'job_complete')->'cost_coverage'->>'status' = 'complete', 'ancien chantier : couverture relue, sans réécriture');
reset role;
set role authenticated;
select pg_temp.ok((select count(*) = (select count(*) from public.jobs where organization_id = :'owner') and bool_and(cost_coverage ? 'status')
  from public.list_job_cost_coverage(:'owner')), 'liste : couverture de chaque chantier');
reset role;
select pg_temp.ok(not has_function_privilege('authenticated', 'private.quote_cost_coverage(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.job_cost_coverage(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.list_job_cost_coverage(uuid)', 'execute'), 'fonctions internes fermées');
select set_config('request.jwt.claims', jsonb_build_object('sub', '13700000-0000-4000-8000-000000000005', 'role', 'authenticated')::text, false);
set role authenticated;
do $$ begin
  perform * from public.list_job_cost_coverage('13700000-0000-4000-8000-000000000003');
  raise exception 'Échec coûts V2.6 : couverture lue par un membre sans droit';
exception when insufficient_privilege then raise notice 'OK coûts V2.6 membre sans droit : couverture refusée';
end $$;
reset role;
