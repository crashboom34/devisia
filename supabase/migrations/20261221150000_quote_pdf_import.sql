-- Priorité 6 : reprendre un ancien devis PDF en devis brouillon.
-- Le texte du PDF est lu dans le navigateur et relu par l'utilisateur ; le
-- fichier n'est ni envoyé ni stocké. Aucun appel IA. Additive : les devis,
-- coûts et politiques existants restent intacts.

-- L'entrée du catalogue devient attribuable, mais reste fermée : aucune
-- entreprise n'y accède sans ouverture commerciale explicite.
update private.beta_features
set available = true,
    editable = true,
    description = 'Reprendre un ancien devis PDF en devis brouillon, après relecture ligne par ligne.',
    terms = 'Lecture locale du texte du PDF, sans IA ni envoi du fichier. Les PDF scannés ne sont pas pris en charge. Chaque ligne est relue avant création ; les montants sont recalculés.',
    ai_cost = null
where feature_key = 'quote_pdf_import' and mode = 'closed';

create function public.import_pdf_quote(
  p_project_id uuid, p_import_id uuid, p_title text, p_categories jsonb, p_source jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''));
  v_project record;
  v_existing record;
  v_category jsonb;
  v_item jsonb;
  v_name text;
  v_poste text;
  v_description text;
  v_unit text;
  v_quantity numeric;
  v_price numeric;
  v_rate numeric;
  v_line_ht numeric;
  v_line_vat numeric;
  v_category_ht numeric;
  v_category_vat numeric;
  v_total_ht numeric := 0;
  v_total_vat numeric := 0;
  v_items jsonb;
  v_categories jsonb := '[]'::jsonb;
  v_line_count integer := 0;
  v_file_name text;
  v_page_count numeric;
  v_sha256 text;
  v_document_total numeric;
  v_request_sha256 text := encode(sha256(convert_to(coalesce(p_categories::text, '') || coalesce(p_source::text, ''), 'UTF8')), 'hex');
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_project_id is null or p_import_id is null or char_length(v_title) not between 1 and 160 then
    raise exception using errcode = '22023', message = 'Invalid PDF quote import request';
  end if;

  -- Administrateur de l'entreprise du projet et droit commercial ouvert.
  -- Un projet d'une autre entreprise se lit comme introuvable.
  select p.id, p.organization_id, p.client_name, p.client_address into v_project
  from public.projects p where p.id = p_project_id;
  if not found or v_project.organization_id is null
     or not private.is_org_admin(v_project.organization_id)
     or not private.has_entitlement(v_project.organization_id, 'quote_pdf_import') then
    raise exception using errcode = '42501', message = 'PDF quote import access denied';
  end if;

  -- Un rejeu de la même demande renvoie le même devis. Des lignes corrigées
  -- depuis sont une autre demande : l'ancien devis n'est pas rendu à leur place.
  perform pg_advisory_xact_lock(hashtextextended(p_import_id::text, 0));
  select id, project_id, user_id, organization_id, quote_title, estimate_data into v_existing
  from public.estimates where id = p_import_id;
  if found then
    if v_existing.user_id = v_user_id and v_existing.project_id = p_project_id
       and v_existing.organization_id = v_project.organization_id
       and v_existing.estimate_data->>'origin' = 'pdf_import' and v_existing.quote_title = v_title
       and v_existing.estimate_data->>'requestSha256' = v_request_sha256 then
      return p_import_id;
    end if;
    raise exception using errcode = '23505', message = 'PDF quote import request already used';
  end if;

  -- Provenance : nom, nombre de pages et empreinte du fichier relu.
  if jsonb_typeof(p_source) is distinct from 'object'
     or jsonb_typeof(p_source->'file_name') is distinct from 'string'
     or jsonb_typeof(p_source->'page_count') is distinct from 'number'
     or jsonb_typeof(p_source->'sha256') is distinct from 'string'
     or (p_source ? 'document_total_ht' and jsonb_typeof(p_source->'document_total_ht') not in ('number', 'null')) then
    raise exception using errcode = '22023', message = 'Invalid PDF quote source';
  end if;
  v_file_name := btrim(p_source->>'file_name');
  v_page_count := (p_source->>'page_count')::numeric;
  v_sha256 := p_source->>'sha256';
  v_document_total := case when jsonb_typeof(p_source->'document_total_ht') = 'number'
    then (p_source->>'document_total_ht')::numeric end;
  if char_length(v_file_name) not between 1 and 200 or v_page_count <> trunc(v_page_count)
     or v_page_count not between 1 and 20 or v_sha256 !~ '^[0-9a-f]{64}$'
     or (v_document_total is not null and (v_document_total < 0 or v_document_total > 10000000000)) then
    raise exception using errcode = '22023', message = 'Invalid PDF quote source';
  end if;

  if jsonb_typeof(p_categories) is distinct from 'array' or jsonb_array_length(p_categories) not between 1 and 40 then
    raise exception using errcode = '22023', message = 'Invalid PDF quote categories';
  end if;
  for v_category in select value from jsonb_array_elements(p_categories)
  loop
    if jsonb_typeof(v_category) is distinct from 'object'
       or jsonb_typeof(v_category->'name') is distinct from 'string'
       or jsonb_typeof(v_category->'items') is distinct from 'array'
       or jsonb_array_length(v_category->'items') not between 1 and 300 then
      raise exception using errcode = '22023', message = 'Invalid PDF quote category';
    end if;
    v_name := btrim(v_category->>'name');
    if char_length(v_name) not between 1 and 160 then
      raise exception using errcode = '22023', message = 'Invalid PDF quote category';
    end if;
    v_items := '[]'::jsonb;
    v_category_ht := 0;
    v_category_vat := 0;
    for v_item in select value from jsonb_array_elements(v_category->'items')
    loop
      if jsonb_typeof(v_item) is distinct from 'object'
         or jsonb_typeof(v_item->'poste') is distinct from 'string'
         or (v_item ? 'description' and jsonb_typeof(v_item->'description') is distinct from 'string')
         or jsonb_typeof(v_item->'unit') is distinct from 'string'
         or jsonb_typeof(v_item->'quantity') is distinct from 'number'
         or jsonb_typeof(v_item->'unit_price_ht') is distinct from 'number'
         or jsonb_typeof(v_item->'tva_percent') is distinct from 'number' then
        raise exception using errcode = '22023', message = 'Invalid PDF quote line';
      end if;
      v_poste := btrim(v_item->>'poste');
      v_description := btrim(coalesce(v_item->>'description', ''));
      v_unit := btrim(v_item->>'unit');
      v_quantity := (v_item->>'quantity')::numeric;
      v_price := (v_item->>'unit_price_ht')::numeric;
      v_rate := (v_item->>'tva_percent')::numeric;
      if char_length(v_poste) not between 1 and 300 or char_length(v_description) > 2000
         or char_length(v_unit) not between 1 and 20
         or v_quantity <= 0 or v_quantity > 1000000 or v_quantity <> round(v_quantity, 4)
         or v_price < 0 or v_price > 10000000 or v_price <> round(v_price, 4)
         or v_rate not in (0, 2.1, 5.5, 10, 20) then
        raise exception using errcode = '22023', message = 'Invalid PDF quote line';
      end if;
      -- Mêmes arrondis que private.validate_authenticated_quote_totals.
      v_line_ht := round(v_quantity * v_price, 2);
      v_line_vat := round(v_line_ht * v_rate / 100, 2);
      v_category_ht := v_category_ht + v_line_ht;
      v_category_vat := v_category_vat + v_line_vat;
      v_line_count := v_line_count + 1;
      -- Prix de vente seulement : le coût interne reste inconnu jusqu'à sa saisie.
      v_items := v_items || jsonb_build_array(jsonb_build_object(
        'cost_line_key', 'new-' || gen_random_uuid()::text,
        'poste', v_poste, 'description', v_description, 'quantity', v_quantity, 'unit', v_unit,
        'unit_price_ht', v_price, 'amount_ht', v_line_ht, 'tva_percent', v_rate,
        'tva_amount', v_line_vat, 'amount_ttc', v_line_ht + v_line_vat
      ));
    end loop;
    v_total_ht := v_total_ht + v_category_ht;
    v_total_vat := v_total_vat + v_category_vat;
    v_categories := v_categories || jsonb_build_array(jsonb_build_object(
      'name', v_name, 'description', '', 'items', v_items,
      'subtotal_ht', v_category_ht, 'subtotal_tva', v_category_vat, 'subtotal_ttc', v_category_ht + v_category_vat
    ));
  end loop;
  if v_line_count > 500 then
    raise exception using errcode = '22023', message = 'Invalid PDF quote categories';
  end if;

  -- Brouillon inactif : il ne remplace aucun scénario du projet. Le client et
  -- l'adresse du chantier viennent du projet, jamais du PDF.
  insert into public.estimates (
    id, project_id, user_id, organization_id, estimate_kind, quote_status, scenario_type,
    is_active, estimate_number, quote_title, categories, line_items,
    total_ht, total_tva, total_ttc, total_amount, discount_percent, discount_amount,
    client_name, project_address, estimate_data
  ) values (
    p_import_id, p_project_id, v_user_id, v_project.organization_id, 'quote', 'draft', 'standard',
    false, 'DEVIS-' || floor(extract(epoch from statement_timestamp()) * 1000)::bigint || '-' || p_import_id::text,
    v_title, v_categories, '[]'::jsonb,
    v_total_ht, v_total_vat, v_total_ht + v_total_vat, v_total_ht + v_total_vat, 0, 0,
    nullif(v_project.client_name, ''), nullif(v_project.client_address, ''),
    jsonb_build_object(
      'origin', 'pdf_import', 'importId', p_import_id, 'importedAt', statement_timestamp(),
      'requestSha256', v_request_sha256,
      'source', jsonb_build_object('fileName', v_file_name, 'pageCount', v_page_count,
        'sha256', v_sha256, 'documentTotalHt', v_document_total)
    )
  );
  return p_import_id;
end;
$$;

revoke all on function public.import_pdf_quote(uuid, uuid, text, jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.import_pdf_quote(uuid, uuid, text, jsonb, jsonb) to authenticated;

notify pgrst, 'reload schema';
