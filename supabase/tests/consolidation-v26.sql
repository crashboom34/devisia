\set ON_ERROR_STOP on
-- V2.1 to V2.6 together, on the real 71-version chain plus the four candidate
-- migrations. Disposable local database only; synthetic data; no external call.
\set admin '13700000-0000-4000-8000-000000000001'
\set starter '13700000-0000-4000-8000-000000000002'
\set business '13700000-0000-4000-8000-000000000003'
\set pro '13700000-0000-4000-8000-000000000004'
\set member '13700000-0000-4000-8000-000000000005'
\set project '13700000-0000-4000-9000-000000000003'
\set target '13700000-0000-4000-9000-000000000013'
\set foreign_project '13700000-0000-4000-9000-000000000002'
\set import_id '26000000-0000-4000-a000-000000000001'
\set copy_id '26000000-0000-4000-a000-000000000002'
\set second_copy '26000000-0000-4000-a000-000000000003'
\set same_copy '26000000-0000-4000-a000-000000000004'

create function pg_temp.ok(passed boolean, label text) returns text language plpgsql as $$
begin
  if passed is distinct from true then raise exception 'Échec V2.6 : %', label; end if;
  return 'OK V2.6 ' || label;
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
create function pg_temp.set_right(organization uuid, effect_name text) returns jsonb language sql as $$
  select public.apply_commercial_change_admin(c, public.preview_commercial_change_admin(c)->>'token', 'Témoin de consolidation V2.6')
  from (select jsonb_build_object('type', 'override', 'organization_id', organization,
    'feature_keys', array['library_assemblies', 'quote_gap_review', 'quote_pdf_import'], 'effect', effect_name) c) change;
$$;
create function pg_temp.set_mode(mode_name text) returns boolean language sql as $$
  select bool_and(public.apply_commercial_change_admin(c, public.preview_commercial_change_admin(c)->>'token', 'Témoin de consolidation V2.6') is not null)
  from unnest(array['library_assemblies', 'quote_gap_review', 'quote_pdf_import']) feature
  cross join lateral (select jsonb_build_object('type', 'mode', 'feature_key', feature, 'mode', mode_name) c) change;
$$;
-- Line amounts and totals exactly as lib/pricing/engine.ts and the validator compute them.
create function pg_temp.priced(items jsonb) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('name', 'Lot unique', 'description', '',
    'items', jsonb_agg(line || jsonb_build_object('amount_ht', ht, 'tva_amount', vat, 'amount_ttc', ht + vat) order by position),
    'subtotal_ht', sum(ht), 'subtotal_tva', sum(vat), 'subtotal_ttc', sum(ht + vat)))
  from (select line, position, ht, round(ht * (line->>'tva_percent')::numeric / 100, 2) vat
    from (select line, position, round((line->>'quantity')::numeric * (line->>'unit_price_ht')::numeric, 2) ht
      from jsonb_array_elements(items) with ordinality e(line, position)) amounts) priced;
$$;

select pg_temp.ok(current_database() like 'devisia137_%_consolidation' and inet_server_addr() = '127.0.0.1'::inet, 'base locale dédiée');

-- 1. Installed closed.
select pg_temp.ok((select count(*) = 3 and bool_and(mode = 'closed' and available and editable) from private.beta_features
  where feature_key in ('library_assemblies', 'quote_gap_review', 'quote_pdf_import')), 'trois entrées disponibles et fermées');
select pg_temp.ok(not exists (select from public.organizations o, unnest(array['library_assemblies', 'quote_gap_review', 'quote_pdf_import']) f
  where private.has_entitlement(o.id, f)), 'aucune entreprise n’a de droit après migration');
\set lines '[{"name":"Démolition","items":[{"poste":"Dépose carrelage","quantity":25,"unit":"m²","unit_price_ht":15,"tva_percent":10,"amount_ht":1,"materials_cost":0}]},{"name":"Finitions","items":[{"poste":"Joint","quantity":3,"unit":"m²","unit_price_ht":10.335,"tva_percent":20}]}]'
\set source '{"file_name":"ancien-devis.pdf","page_count":1,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","document_total_ht":406.01}'
select format('select public.import_pdf_quote(%L,%L,%L,%L,%L)', :'project', :'import_id', 'Reprise PDF', :'lines', :'source') as import_command \gset
select pg_temp.as_actor(:'business');
set role authenticated;
select pg_temp.ok(pg_temp.expect_state(:'import_command', '42501')
  and pg_temp.expect_state(format('select public.list_quote_assemblies(%L)', :'business'), '42501'), 'RPC refusées tant que le droit est fermé');
reset role;

-- 2. Opened for one organization through the audited commercial RPC. The closed mode is a
-- global stop: an organization exception alone opens nothing.
select pg_temp.as_actor(:'admin');
set role authenticated;
select pg_temp.set_right(:'business', 'allow') is not null;
reset role;
select pg_temp.ok(not exists (select from unnest(array['library_assemblies', 'quote_gap_review', 'quote_pdf_import']) f
  where private.has_entitlement(:'business', f)), 'mode fermé : une exception d’entreprise seule n’ouvre rien');
set role authenticated;
select pg_temp.set_mode('beta');
reset role;
select pg_temp.ok(private.has_entitlement(:'business', 'quote_pdf_import') and private.has_entitlement(:'business', 'library_assemblies')
  and private.has_entitlement(:'business', 'quote_gap_review') and not private.has_entitlement(:'starter', 'quote_pdf_import')
  and not private.has_entitlement(:'pro', 'library_assemblies'), 'ouverture limitée à une entreprise');
select pg_temp.as_actor(:'business');
insert into public.projects(id, title, organization_id, user_id, client_name, client_address)
  values (:'target', 'Chantier cible', :'business', :'business', 'Client cible', '4 rue Cible');
update public.projects set client_name = 'Client source', client_address = '1 rue Source' where id = :'project';

-- 3. PDF import: server amounts, inactive draft, no invented cost.
set role authenticated;
select pg_temp.ok((:'import_command') is not null, 'commande préparée');
:import_command;
-- The lines of a quote are read through the RPC only; the checks below read them as the database owner.
reset role;
select pg_temp.ok((select quote_status = 'draft' and not is_active and total_ht = 406.01 and total_tva = 43.70 and total_ttc = 449.71
    and client_name = 'Client source' and categories::text not like '%materials_cost%' from public.estimates where id = :'import_id'),
  'import : brouillon inactif, montants du serveur, TVA mixte, coûts reçus ignorés');
set role authenticated;
:import_command;
select pg_temp.ok((select count(*) = 1 from public.estimates where id = :'import_id')
  and pg_temp.expect_state(replace(:'import_command', 'Reprise PDF', 'Autre titre'), '23505')
  and pg_temp.expect_state(replace(:'import_command', '"quantity":25', '"quantity":26'), '23505'), 'import : rejeu sans doublon, réemploi ou lignes corrigées refusés');
select pg_temp.ok(pg_temp.expect_state(replace(:'import_command', :'project', :'foreign_project'), '42501'), 'import : projet d’une autre entreprise refusé');
reset role;
select pg_temp.ok((select count(*) = 2 and bool_and(source = 'estimate-unallocated') from public.quote_cost_items where estimate_id = :'import_id'),
  'import : coûts marqués non répartis');

-- 4. Library assembly, then an edited draft with it, a new quantity and a discount.
set role authenticated;
select (public.save_quote_assembly(:'business', null, null, 'Peinture murs', '', 'm²', 32, 10, 8, 20, 36, 'Tarif 2026', current_date))->>'id' as assembly_id \gset
select pg_temp.ok(jsonb_array_length(public.list_quote_assemblies(:'business', 'PEINTURE')) = 1, 'bibliothèque : ouvrage enregistré et retrouvé');
reset role;
select pg_temp.priced(jsonb_build_array(
    (categories->0->'items'->0) || '{"quantity":30}',
    categories->1->'items'->0,
    '{"cost_line_key":"new-26000000-0000-4000-8000-0000000000aa","poste":"Peinture murs","description":"","quantity":25,"unit":"m²","unit_price_ht":32,"tva_percent":10,"materials_cost":200,"labor_cost":300,"cost_price":500}'::jsonb
  )) as edited, revision as revision from public.estimates where id = :'import_id' \gset
set role authenticated;
update public.estimates set categories = :'edited', total_ht = 1281.01, total_tva = 131.20, total_ttc = 1412.21, total_amount = 1412.21,
  discount_percent = 5, discount_amount = 70.61 where id = :'import_id' and quote_status = 'draft' and revision = :revision;
select pg_temp.ok((select total_ht = 1281.01 and discount_amount = 70.61 and revision > :revision from public.estimates where id = :'import_id'),
  'édition : quantité, ouvrage et remise enregistrés, révision avancée');
select pg_temp.ok(pg_temp.expect_state(format('update public.estimates set total_ht = 1 where id = %L', :'import_id'), '23514')
  and pg_temp.expect_state(format('update public.estimates set discount_amount = 10 where id = %L', :'import_id'), '23514'), 'édition : total ou remise falsifiés refusés');
with stale as (update public.estimates set quote_title = 'Écrasé' where id = :'import_id' and revision = :revision returning 1)
select pg_temp.ok((select count(*) = 0 from stale), 'édition : révision périmée sans effet');
reset role;
select pg_temp.ok((select sum(unit_cost_cents) filter (where category = 'material') = 20000 and sum(hourly_cost_cents) filter (where category = 'labor') = 30000
    and count(*) filter (where source = 'estimate-unallocated') = 2 from public.quote_cost_items where estimate_id = :'import_id'),
  'coûts : ouvrage réparti, lignes importées toujours non réparties');

-- 5. Copy to another project of the same organization, with its costs.
set role authenticated;
select public.duplicate_quote(:'import_id', 'Copie cible', :'copy_id', :'target') is not null;
select public.duplicate_quote(:'import_id', 'Copie cible', :'copy_id', :'target') is not null;
reset role;
select pg_temp.ok((select count(*) = 1 and bool_and(e.project_id = :'target' and e.quote_status = 'draft' and not e.is_active and e.client_name = 'Client cible'
    and e.project_address = '4 rue Cible' and e.total_ttc = 1412.21 and e.discount_amount = 70.61 and e.estimate_data->>'origin' is null)
  from public.estimates e where e.id = :'copy_id'), 'copie : une seule, client du projet cible, montants et remise identiques, provenance PDF non reprise');
select pg_temp.ok((select count(*) = 0 from public.estimates a, public.estimates b, jsonb_path_query(a.categories, '$[*].items[*].cost_line_key') x,
    jsonb_path_query(b.categories, '$[*].items[*].cost_line_key') y where a.id = :'import_id' and b.id = :'copy_id' and x = y), 'copie : nouvelles clés de ligne');
set role authenticated;
select public.duplicate_quote(:'import_id', 'Copie même projet', :'same_copy') is not null;
select pg_temp.ok((select project_id = :'project' and client_name = 'Client source' from public.estimates where id = :'same_copy'),
  'copie : ancienne signature à trois arguments compatible avec l’interface déjà en production');
select pg_temp.ok(pg_temp.expect_state(format('select public.duplicate_quote(%L,%L,gen_random_uuid(),%L)', :'import_id', 'Vol', :'foreign_project'), '42501'),
  'copie : projet d’une autre entreprise refusé');
reset role;
select pg_temp.ok((select sum(unit_cost_cents) filter (where category = 'material') = 20000 and sum(hourly_cost_cents) filter (where category = 'labor') = 30000
    and count(*) = 4 from public.quote_cost_items where estimate_id = :'copy_id'), 'copie : coûts prévus repris une seule fois');

-- 6. Acceptance freezes the quote; it can still be a model for a new draft.
set role authenticated;
select public.accept_estimate_and_create_job(:'copy_id') is not null;
reset role;
select md5(to_jsonb(e)::text) as accepted_state from public.estimates e where id = :'copy_id' \gset
set role authenticated;
with frozen as (update public.estimates set quote_title = 'Modifié après accord' where id = :'copy_id' returning 1)
select pg_temp.ok((select count(*) = 0 from frozen), 'devis accepté : aucune ligne modifiable par l’administrateur');
select public.duplicate_quote(:'copy_id', 'Nouveau brouillon', :'second_copy', :'project') is not null;
reset role;
select pg_temp.ok((select quote_status = 'draft' and not is_active from public.estimates where id = :'second_copy')
  and not exists (select from public.jobs where source_estimate_id = :'second_copy')
  and (select md5(to_jsonb(e)::text) = :'accepted_state' from public.estimates e where id = :'copy_id'), 'devis accepté : copie en brouillon, original inchangé');

-- 7. Tenant isolation, ordinary members and anonymous callers.
select pg_temp.as_actor(:'starter');
set role authenticated;
select pg_temp.ok((select count(*) = 0 from public.estimates where organization_id = :'business')
  and pg_temp.expect_state(format('select public.list_quote_assemblies(%L)', :'business'), '42501')
  and pg_temp.expect_state(format('select public.archive_quote_assembly(%L,%L,1)', :'business', :'assembly_id'), '42501')
  and pg_temp.expect_state(format('select public.duplicate_quote(%L,%L,gen_random_uuid(),%L)', :'import_id', 'Vol', :'foreign_project'), '42501')
  and pg_temp.expect_state(:'import_command', '42501'), 'isolation : une autre entreprise ne lit, ne copie, n’importe ni n’archive rien');
reset role;
insert into public.organization_members(organization_id, user_id, role) values (:'business', :'member', 'member') on conflict do nothing;
select pg_temp.as_actor(:'member');
set role authenticated;
select pg_temp.ok(pg_temp.expect_state(format('select public.list_quote_assemblies(%L)', :'business'), '42501')
  and pg_temp.expect_state(replace(:'import_command', :'import_id', gen_random_uuid()::text), '42501')
  and pg_temp.expect_state(format('select public.duplicate_quote(%L,%L,gen_random_uuid(),%L)', :'import_id', 'Copie', :'target'), '42501'),
  'membre simple : bibliothèque, import et copie refusés');
reset role;
select pg_temp.ok(bool_and(not has_function_privilege('anon', p.oid, 'execute')
    and (not p.prosecdef or p.proconfig @> array['search_path=""'])), 'fonctions V2 : fermées à l’anonyme, search_path vide')
from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('duplicate_quote', 'import_pdf_quote', 'list_quote_assemblies', 'save_quote_assembly', 'archive_quote_assembly');
select pg_temp.ok(not has_table_privilege('authenticated', 'private.quote_assemblies', 'select')
  and (select relrowsecurity from pg_class where oid = 'private.quote_assemblies'::regclass), 'table des ouvrages : aucun accès direct, RLS active');

-- 8. Operational fallback: withdrawing the right closes the entries and keeps the data.
select pg_temp.as_actor(:'admin');
set role authenticated;
select pg_temp.set_right(:'business', 'deny') is not null;
select pg_temp.as_actor(:'business');
select pg_temp.ok(pg_temp.expect_state(format('select public.list_quote_assemblies(%L)', :'business'), '42501')
  and pg_temp.expect_state(replace(:'import_command', :'import_id', gen_random_uuid()::text), '42501')
  and (select count(*) = 4 from public.estimates where id in (:'import_id', :'copy_id', :'second_copy', :'same_copy')),
  'repli : droits retirés, RPC refusées, devis conservés et lisibles');
reset role;
select pg_temp.ok((select count(*) = 1 from private.quote_assemblies where organization_id = :'business'), 'repli : bibliothèque conservée');
select pg_temp.as_actor(:'admin');
set role authenticated;
select pg_temp.set_right(:'business', 'allow') is not null;
reset role;
select pg_temp.ok(private.has_entitlement(:'business', 'quote_pdf_import'), 'repli : droit rouvert');
set role authenticated;
select pg_temp.set_mode('closed');
reset role;
select pg_temp.ok(not exists (select from public.organizations o, unnest(array['library_assemblies', 'quote_gap_review', 'quote_pdf_import']) f
  where private.has_entitlement(o.id, f)), 'repli : arrêt global par le mode fermé');
