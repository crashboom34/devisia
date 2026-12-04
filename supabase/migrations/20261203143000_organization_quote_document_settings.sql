-- Company-owned quote presentation settings. All columns are additive and
-- nullable/defaulted so existing organizations and historical estimates remain
-- byte-for-byte unchanged.

alter table public.organizations
  add column if not exists company_address text,
  add column if not exists company_vat_number text,
  add column if not exists company_website text,
  add column if not exists company_phone text,
  add column if not exists company_logo_url text,
  add column if not exists brand_color text,
  add column if not exists company_legal_details text,
  add column if not exists company_insurance_details text,
  add column if not exists quote_payment_terms text,
  add column if not exists quote_special_conditions text;

alter table public.organizations
  add constraint organizations_brand_color_format
  check (brand_color ~ '^#[0-9A-Fa-f]{6}$') not valid;

alter table public.organizations validate constraint organizations_brand_color_format;

-- RLS already limits reads to members and updates to owner/admin memberships.
-- Column grants preserve that row-level boundary after the AI control-center
-- migration reduced the table-wide grants.
grant select (
  company_address, company_vat_number, company_website, company_phone,
  company_logo_url, brand_color, company_legal_details,
  company_insurance_details, quote_payment_terms, quote_special_conditions
) on public.organizations to authenticated;

grant update (
  name, company_address, company_vat_number, company_website, company_phone,
  company_logo_url, brand_color, company_legal_details,
  company_insurance_details, quote_payment_terms, quote_special_conditions, updated_at
) on public.organizations to authenticated;

alter table public.estimates
  add column if not exists quote_document_settings_snapshot jsonb,
  add column if not exists client_address text,
  add column if not exists options_not_included text;

-- The earlier draft-edit migration revoked table-wide UPDATE and replaced it
-- with a closed column allowlist. Extend only that allowlist; the existing
-- owner/admin + draft RLS policy remains the row boundary.
grant update (client_address, options_not_included) on public.estimates to authenticated;
grant select (client_address, options_not_included, quote_document_settings_snapshot) on public.estimates to authenticated;

create or replace function private.freeze_quote_document_settings()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_organization public.organizations%rowtype;
  v_project_address text;
begin
  if old.quote_status = 'accepted' then
    if new.quote_document_settings_snapshot is distinct from old.quote_document_settings_snapshot then
      raise exception 'Accepted quote document settings are immutable';
    end if;
    return new;
  end if;

  if new.quote_status = 'accepted' then
    select * into v_organization from public.organizations where id = new.organization_id;
    select client_address into v_project_address
      from public.projects
      where id = new.project_id and organization_id = new.organization_id;
    new.quote_document_settings_snapshot := jsonb_strip_nulls(jsonb_build_object(
      'name', v_organization.name,
      'company_address', v_organization.company_address,
      'company_vat_number', v_organization.company_vat_number,
      'company_website', v_organization.company_website,
      'company_phone', v_organization.company_phone,
      'company_logo_url', v_organization.company_logo_url,
      'brand_color', v_organization.brand_color,
      'company_legal_details', v_organization.company_legal_details,
      'company_insurance_details', v_organization.company_insurance_details,
      'quote_payment_terms', v_organization.quote_payment_terms,
      'quote_special_conditions', v_organization.quote_special_conditions,
      'project_address', v_project_address
    ));
  end if;
  return new;
end;
$$;

revoke all on function private.freeze_quote_document_settings() from public, anon, authenticated;

drop trigger if exists freeze_quote_document_settings on public.estimates;
create trigger freeze_quote_document_settings
before update of quote_status, quote_document_settings_snapshot on public.estimates
for each row execute function private.freeze_quote_document_settings();

-- Keep the restricted project read API as the only browser-facing estimate
-- source while exposing the two document fields added above. The function
-- still checks organization membership before returning any quote.
create or replace function public.get_project_estimates_for_client(p_project_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = public, private, pg_temp as $$
declare
  v_organization_id uuid;
  v_show_model_names boolean;
  v_result jsonb;
begin
  select organization_id into v_organization_id from public.projects where id = p_project_id;
  if v_organization_id is null or not private.is_org_member(v_organization_id) then
    raise exception 'Project access denied' using errcode = '42501';
  end if;
  select expose_model_names_to_clients into v_show_model_names
  from public.ai_system_settings where id = true;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', estimate.id,
      'project_id', estimate.project_id,
      'organization_id', estimate.organization_id,
      'estimate_data', estimate.estimate_data,
      'estimate_kind', estimate.estimate_kind,
      'scenario_type', estimate.scenario_type,
      'total_amount', estimate.total_amount,
      'categories', estimate.categories,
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
