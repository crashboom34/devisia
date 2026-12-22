-- Quotes whose internal costs are missing, partial or doubtful, and the jobs whose budget was built
-- from them. Read only: a read-only transaction, no function of the V2.6 migrations needed, no title,
-- client, description or amount in the result. Usage:
--   psql -X -v ON_ERROR_STOP=1 -f scripts/quotes/diagnostic-couts-incomplets.sql "$DATABASE_URL"
-- On real data this needs the explicit agreement required by docs/operations; it changes nothing.
--
-- Same rule as lib/quote-margin.ts and private.quote_cost_coverage:
--   known    material AND labour cost present (0 counts as a value), or cost entered by hand;
--   partial  only one of the two;
--   unknown  neither.
-- classement:
--   complet     every line sold is known;
--   a_verifier  every line is known but some are sold with a cost of exactly 0 €: before V2.6 the
--               generation wrote 0 when the model did not know, so these may be unknown;
--   partiel     at least one line partial or unknown, at least one known or partial;
--   inconnu     no cost at all.
-- budget_errone: a job exists and its planned margin counts missing costs as free.
begin transaction isolation level repeatable read read only;

with lines as (
  select e.id as estimate_id, coalesce(nullif(i.value->>'cost_line_key', ''), c.ordinality || '-' || i.ordinality) as line_key,
    case when jsonb_typeof(i.value->'amount_ht') = 'number' then (i.value->>'amount_ht')::numeric else 0 end as sale,
    jsonb_typeof(i.value->'materials_cost') is not distinct from 'number' as material,
    jsonb_typeof(i.value->'labor_cost') is not distinct from 'number' as labor,
    case when jsonb_typeof(i.value->'materials_cost') = 'number' then (i.value->>'materials_cost')::numeric else 0 end
      + case when jsonb_typeof(i.value->'labor_cost') = 'number' then (i.value->>'labor_cost')::numeric else 0 end as cost
  from public.estimates e
  cross join lateral jsonb_array_elements(case when jsonb_typeof(e.categories) = 'array' then e.categories else '[]'::jsonb end) with ordinality c
  cross join lateral jsonb_array_elements(case when jsonb_typeof(c.value->'items') = 'array' then c.value->'items' else '[]'::jsonb end) with ordinality i
  where e.estimate_kind = 'quote'
), manual as (
  select q.estimate_id, regexp_replace(q.line_key, '-(material|labor|unallocated)$', '') as line_key,
    bool_or(q.line_key like '%-material') as material, bool_or(q.line_key like '%-labor') as labor, bool_or(q.line_key like '%-unallocated') as whole
  from public.quote_cost_items q where q.source = 'manual' group by 1, 2
), states as (
  select l.estimate_id, l.sale, l.sale > 0 and l.material and l.labor and l.cost = 0 and m.line_key is null as zero_cost,
    case when coalesce(m.whole, false) or ((l.material or coalesce(m.material, false)) and (l.labor or coalesce(m.labor, false))) then 'known'
      when l.material or l.labor or coalesce(m.material, false) or coalesce(m.labor, false) then 'partial' else 'unknown' end as state
  from lines l left join manual m using (estimate_id, line_key)
), quotes as (
  select e.id as devis, e.organization_id as entreprise, e.quote_status as statut, e.created_at::date as cree_le,
    count(s.state) as postes, count(*) filter (where s.state = 'known') as connus, count(*) filter (where s.state = 'partial') as partiels,
    count(*) filter (where s.state = 'unknown') as inconnus, count(*) filter (where s.zero_cost) as couts_a_zero
  from public.estimates e left join states s on s.estimate_id = e.id and not (s.sale = 0 and s.state = 'unknown')
  where e.estimate_kind = 'quote' group by e.id
), classified as (
  select q.*, case when connus + partiels = 0 then 'inconnu' when connus < postes then 'partiel' when couts_a_zero > 0 then 'a_verifier' else 'complet' end as classement,
    j.id as chantier
  from quotes q left join public.jobs j on j.source_estimate_id = q.devis
)
select jsonb_pretty(jsonb_build_object(
  'synthese', (select coalesce(jsonb_agg(to_jsonb(t) order by t.classement, t.statut), '[]')
    from (select classement, statut, count(*) as devis, count(chantier) as chantiers from classified group by 1, 2) t),
  'budgets_errones', (select count(*) from classified where chantier is not null and classement in ('partiel', 'inconnu')),
  'devis', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('budget_errone', chantier is not null and classement in ('partiel', 'inconnu')) order by cree_le, devis), '[]')
    from classified c where classement <> 'complet')
)) as diagnostic;

rollback;
