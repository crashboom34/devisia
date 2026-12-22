\set ON_ERROR_STOP on
-- Internal costs, margins and job profitability: who reads what, once both 20261222 migrations are
-- installed. Runs after consolidation-v26.sql on the same disposable database. Synthetic data only.
\set admin '13700000-0000-4000-8000-000000000001'
\set starter '13700000-0000-4000-8000-000000000002'
\set business '13700000-0000-4000-8000-000000000003'
\set member '13700000-0000-4000-8000-000000000005'
\set project '13700000-0000-4000-9000-000000000003'
\set quote '26000000-0000-4000-a000-000000000003'
\set accepted '26000000-0000-4000-a000-000000000002'
\set marker 987654

create function pg_temp.ok(passed boolean, label text) returns text language plpgsql as $$
begin
  if passed is distinct from true then raise exception 'Échec confidentialité V2.6 : %', label; end if;
  return 'OK confidentialité V2.6 ' || label;
end $$;
create function pg_temp.expect_state(command text, expected text) returns boolean language plpgsql as $$
begin
  execute command;
  return false;
exception when others then
  if sqlstate <> expected then raise; end if;
  return true;
end $$;
create function pg_temp.as_actor(actor uuid) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'role', 'authenticated')::text, false);
$$;
-- What a caller reads, table by table, with the caller's own rights.
create function pg_temp.visible_rows(org uuid) returns jsonb language sql as $$
  select jsonb_build_object(
    'quote_cost_items', (select count(*) from public.quote_cost_items where organization_id = org),
    'job_budget_snapshots', (select count(*) from public.job_budget_snapshots where organization_id = org),
    'job_cost_entries', (select count(*) from public.job_cost_entries where organization_id = org),
    'job_change_orders', (select count(*) from public.job_change_orders where organization_id = org),
    'job_performance_snapshots', (select count(*) from public.job_performance_snapshots where organization_id = org),
    'jobs', (select count(*) from public.jobs where organization_id = org));
$$;

select pg_temp.ok(current_database() like 'devisia137_%_consolidation' and inet_server_addr() = '127.0.0.1'::inet, 'base locale dédiée');
-- The member has one recognisable amount in every place that can hold a cost.
insert into public.organization_members(organization_id, user_id, role) values (:'business', :'member', 'member') on conflict do nothing;
insert into public.feature_entitlements(tier_id, feature_key, enabled)
  select t.id, k, true from public.subscription_tiers t,
    unnest(array['job_management', 'purchase_tracking', 'time_tracking', 'historical_cost_learning', 'cost_engine_basic', 'workspace_search']) k
  where t.name = 'business' on conflict (tier_id, feature_key) do update set enabled = true;
update private.beta_features set mode = 'commercial' where feature_key = 'workspace_search';
update public.jobs set name = 'Chantier témoin' where source_estimate_id = :'accepted';
select id as job from public.jobs where source_estimate_id = :'accepted' \gset
insert into public.job_cost_entries(organization_id, job_id, category, description, amount_ht_cents, created_by)
  values (:'business', :'job', 'material', 'Dépense témoin', :marker, :'business');
insert into public.job_change_orders(organization_id, job_id, title, description, status, sold_delta_cents, planned_cost_delta_cents, cost_category, created_by)
  values (:'business', :'job', 'Avenant témoin', '', 'draft', 100000, 50000, 'other', :'business');
alter table public.estimates disable trigger user;
update public.estimates set line_items = jsonb_build_array(jsonb_build_object('poste', 'Ligne', 'materials_cost', :marker)),
  estimate_data = coalesce(estimate_data, '{}') || jsonb_build_object('assumptions', jsonb_build_array('Hypothèse visible'), 'raw_margin', :marker),
  categories = jsonb_set(categories, '{0,items,0}', (categories->0->'items'->0) || jsonb_build_object('materials_cost', :marker, 'labor_cost', :marker,
    'cost_price', :marker, 'sell_price', 1, 'future_internal_field', :marker))
  where id = :'quote';
alter table public.estimates enable trigger user;
select pg_temp.as_actor(:'business');
set role authenticated;
select public.capture_job_performance_snapshot(:'job', 50, false) is not null;

-- 1. Ordinary member: commercial content only, whatever the path.
reset role;
select pg_temp.as_actor(:'member');
set role authenticated;
select pg_temp.ok(not private.can_view_internal_costs(:'business'), 'membre : aucun droit par défaut');
select pg_temp.ok((select bool_and(value = '0') from jsonb_each_text(pg_temp.visible_rows(:'business'))), 'membre : coûts, budgets, dépenses, avenants, projections et chantiers illisibles');
select pg_temp.ok(pg_temp.expect_state('select categories from public.estimates', '42501')
  and pg_temp.expect_state('select line_items from public.estimates', '42501')
  and pg_temp.expect_state('select estimate_data from public.estimates', '42501')
  and pg_temp.expect_state('select * from public.estimates', '42501')
  and pg_temp.expect_state('select to_jsonb(e) from public.estimates e', '42501')
  and pg_temp.expect_state('select 1 from public.estimates where categories::text like ''%9%''', '42501')
  and pg_temp.expect_state('update public.estimates set quote_title = quote_title returning categories', '42501'),
  'membre : colonnes de lignes refusées en lecture, en filtre et en retour d’écriture');
select pg_temp.ok(pg_temp.expect_state('select hourly_cost_cents_snapshot from public.time_entries', '42501')
  and (select count(id) >= 0 from public.time_entries), 'membre : durées lisibles, coût horaire refusé');
select public.get_project_estimates_for_client(:'project') as answer \gset
select pg_temp.ok(jsonb_array_length(:'answer') > 0 and :'answer' not like '%987654%' and :'answer' !~ '(materials_cost|labor_cost|cost_price|sell_price|future_internal|raw_margin)'
  and :'answer' like '%Hypothèse visible%' and (select bool_and((q->>'internal_costs_visible')::boolean = false) from jsonb_array_elements(:'answer') q),
  'membre : la réponse réseau du projet ne contient aucun coût, les informations commerciales restent');
select pg_temp.ok((select q->'categories'->0->'items'->0->>'poste' is not null and q->'categories'->0->>'subtotal_ht' is not null
    and (q->'categories'->0->'items'->0) ?& array['cost_line_key', 'quantity', 'unit', 'unit_price_ht', 'amount_ht', 'tva_percent', 'tva_amount', 'amount_ttc']
  from jsonb_array_elements(:'answer') q where q->>'id' = :'quote'), 'membre : devis client complet');
select pg_temp.ok(pg_temp.expect_state(format('select public.get_job_financial_summary(%L)', :'job'), '42501')
  and pg_temp.expect_state(format('select * from public.list_internal_cost_access(%L)', :'business'), '42501')
  and pg_temp.expect_state(format('select public.set_internal_cost_access(%L,%L,true)', :'business', :'member'), '42501')
  and pg_temp.expect_state('select * from private.internal_cost_access', '42501')
  and not exists (select from private.quote_copy_source(:'quote') q where q.id is not null), 'membre : bilan de chantier et gestion des droits refusés, pas d’auto-attribution');
select pg_temp.ok((select count(*) = 1 and bool_and(not internal_costs_visible) from public.list_organization_jobs(:'business') where id = :'job')
  and (select count(*) = 1 from public.search_workspace(:'business', 'Chantier témoin') where kind = 'job' and id = :'job'),
  'membre : chantiers toujours listés et trouvés, sans budget');
reset role;

-- 2. Explicit grant by an administrator, then revocation. Reading only.
select pg_temp.as_actor(:'business');
set role authenticated;
select pg_temp.ok(public.set_internal_cost_access(:'business', :'member', true) and public.set_internal_cost_access(:'business', :'member', true), 'droit accordé, rejeu sans effet');
select pg_temp.ok((select count(*) = 1 from public.list_internal_cost_access(:'business') where user_id = :'member' and allowed and member_role = 'member' and granted_at is not null)
  and (select bool_and(allowed) from public.list_internal_cost_access(:'business') where member_role <> 'member'), 'liste des accès : membre autorisé, dirigeants toujours autorisés');
select pg_temp.ok(pg_temp.expect_state(format('select public.set_internal_cost_access(%L,%L,false)', :'business', :'business'), '22023')
  and pg_temp.expect_state(format('select public.set_internal_cost_access(%L,%L,true)', :'business', :'starter'), '42501')
  and pg_temp.expect_state(format('select public.set_internal_cost_access(%L,%L,true)', :'starter', :'member'), '42501'),
  'droit : dirigeant non modifiable, personne étrangère à l’entreprise et autre entreprise refusées');
reset role;
select pg_temp.as_actor(:'member');
set role authenticated;
select pg_temp.ok((select bool_and(value <> '0') from jsonb_each_text(pg_temp.visible_rows(:'business'))), 'membre habilité : les six tables deviennent lisibles');
select pg_temp.ok(public.get_project_estimates_for_client(:'project')::text like '%987654%'
  and (public.get_job_financial_summary(:'job')->>'actual_cost_cents')::bigint >= :marker, 'membre habilité : coûts du devis et bilan de chantier');
select pg_temp.ok(pg_temp.expect_state('select categories from public.estimates', '42501'), 'membre habilité : lecture directe des colonnes toujours fermée');
with changed as (update public.estimates set quote_title = 'Interdit' where id = :'quote' returning 1)
select pg_temp.ok((select count(*) = 0 from changed)
  and pg_temp.expect_state(format('select public.set_internal_cost_access(%L,%L,true)', :'business', :'member'), '42501'), 'membre habilité : lecture seule, aucun pouvoir d’administration');
select pg_temp.ok((select count(*) = 0 from public.quote_cost_items where organization_id <> :'business')
  and not private.can_view_internal_costs(:'starter') and not private.can_view_internal_costs(:'admin'), 'membre habilité : le droit ne vaut que dans l’entreprise qui l’accorde');
reset role;
select pg_temp.as_actor(:'business');
set role authenticated;
select pg_temp.ok(not public.set_internal_cost_access(:'business', :'member', false), 'droit retiré');
reset role;
select pg_temp.as_actor(:'member');
set role authenticated;
select pg_temp.ok((select bool_and(value = '0') from jsonb_each_text(pg_temp.visible_rows(:'business')))
  and public.get_project_estimates_for_client(:'project')::text not like '%987654%', 'retrait immédiat');
reset role;

-- 3. A member who leaves and comes back starts again without the right. History remains.
select pg_temp.as_actor(:'business');
set role authenticated;
select public.set_internal_cost_access(:'business', :'member', true);
reset role;
delete from public.organization_members where organization_id = :'business' and user_id = :'member';
insert into public.organization_members(organization_id, user_id, role) values (:'business', :'member', 'member');
select pg_temp.as_actor(:'member');
select pg_temp.ok(not private.can_view_internal_costs(:'business')
  and (select count(*) = 2 and bool_and(revoked_at is not null and granted_by = :'business') from private.internal_cost_access where user_id = :'member'),
  'départ puis retour : droit éteint, historique conservé');

-- 4. Owners keep everything they had, including edition and copy with costs.
select pg_temp.as_actor(:'business');
set role authenticated;
select pg_temp.ok((select bool_and(value <> '0') from jsonb_each_text(pg_temp.visible_rows(:'business')))
  and public.get_project_estimates_for_client(:'project')::text like '%987654%', 'dirigeant : accès complet');
with saved as (update public.estimates set quote_title = 'Titre enregistré' where id = :'quote' and quote_status = 'draft'
  and revision = (select revision from public.estimates where id = :'quote') returning id)
select pg_temp.ok((select count(*) = 1 from saved), 'dirigeant : enregistrement gardé par la révision, comme le fait l’interface');
reset role;

-- 5. No path left open.
select pg_temp.as_actor(:'starter');
set role authenticated;
select pg_temp.ok((select bool_and(value = '0') from jsonb_each_text(pg_temp.visible_rows(:'business')))
  and pg_temp.expect_state(format('select public.get_project_estimates_for_client(%L)', :'project'), '42501')
  and pg_temp.expect_state(format('select * from public.list_organization_jobs(%L)', :'business'), '42501')
  and pg_temp.expect_state(format('select public.get_job_financial_summary(%L)', :'job'), '42501'), 'autre entreprise : rien');
reset role;
select pg_temp.ok(bool_and(not has_function_privilege('anon', p.oid, 'execute') and (not p.prosecdef or p.proconfig @> array['search_path=""'])),
  'fonctions : fermées à l’anonyme, search_path vide')
from pg_proc p where p.oid in ('public.list_internal_cost_access(uuid)'::regprocedure, 'public.set_internal_cost_access(uuid,uuid,boolean)'::regprocedure,
  'public.list_organization_jobs(uuid)'::regprocedure, 'public.get_project_estimates_for_client(uuid)'::regprocedure, 'public.get_job_financial_summary(uuid)'::regprocedure,
  'private.can_view_internal_costs(uuid)'::regprocedure, 'private.visible_jobs(uuid)'::regprocedure, 'private.quote_copy_source(uuid)'::regprocedure);
-- Any policy that lets a plain member read a table with a cost column must go through the new right.
select pg_temp.ok(not exists (
  select from pg_policies p join information_schema.columns c on c.table_schema = p.schemaname and c.table_name = p.tablename
  where p.schemaname = 'public' and p.cmd in ('SELECT', 'ALL') and p.permissive = 'PERMISSIVE'
    and c.column_name ~ '(cost|margin|budget)' and c.table_name !~ '^(ai_|plan_ai_|admin_|api_usage_logs$|usage_logs$|subscription_tiers$|time_entries$)'
    and p.qual ~ 'is_org_member'), 'inventaire : aucune politique « tout membre » sur une table de coûts');
