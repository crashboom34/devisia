-- Add a non-destructive administrative classification to the AI model registry.
-- Historical rows, usage, estimates and routing references remain untouched.
alter table public.ai_models add column if not exists catalog_category text;

update public.ai_models
set catalog_category = case
  when coalesce(is_active, false) then 'operational'
  when coalesce(supports_vision, false) or coalesce(supports_audio, false) then 'specialized'
  when lifecycle_status = 'preview' then 'experimental'
  else 'archived'
end
where catalog_category is null;

alter table public.ai_models alter column catalog_category set default 'experimental';
alter table public.ai_models alter column catalog_category set not null;
alter table public.ai_models drop constraint if exists ai_models_catalog_category_check;
alter table public.ai_models add constraint ai_models_catalog_category_check
  check (catalog_category in ('operational', 'specialized', 'experimental', 'archived'));

-- Existing active rows are not rewritten. A new activation is admitted only after a
-- provider-side discovery and complete administrative preparation.
create or replace function private.guard_ai_model_activation()
returns trigger language plpgsql set search_path = public, private, pg_temp as $$
declare
  v_is_activation boolean := false;
  v_validate_preparation boolean := false;
  v_provider_ready boolean := false;
  v_identity text := lower(coalesce(new.model_id, '') || ' ' || coalesce(new.display_name, ''));
begin
  v_is_activation := coalesce(new.is_active, false)
    and (tg_op = 'INSERT' or not coalesce(old.is_active, false));
  v_validate_preparation := v_is_activation;

  if current_user = 'authenticated' and (
    (tg_op = 'INSERT' and (new.availability <> 'unknown' or new.last_discovered_at is not null))
    or (tg_op = 'UPDATE' and (
      new.availability is distinct from old.availability
      or new.last_discovered_at is distinct from old.last_discovered_at
    ))
  ) then
    raise exception 'Provider discovery fields are server-managed'
      using errcode = '42501';
  end if;

  if new.catalog_category = 'archived' and coalesce(new.is_active, false) then
    raise exception 'Archived AI models cannot be activated'
      using errcode = '23514', constraint = 'ai_models_archived_activation_guard';
  end if;

  if coalesce(new.is_active, false) and new.catalog_category <> 'operational' then
    raise exception 'AI model activation requires the operational category'
      using errcode = '23514', constraint = 'ai_models_activation_category_guard';
  end if;

  if coalesce(new.is_active, false)
    and v_identity like '%astra%'
    and v_identity ~ '(^|[^0-9])6[._/-]?3([^0-9]|$)' then
    raise exception 'GPT-6.3 Astra activation is not authorized'
      using errcode = '23514', constraint = 'ai_models_astra_63_activation_guard';
  end if;

  if tg_op = 'UPDATE' and coalesce(old.is_active, false) and coalesce(new.is_active, false) then
    if new.provider is distinct from old.provider or new.model_id is distinct from old.model_id then
      raise exception 'Active AI model provider and identifier are immutable'
        using errcode = '23514', constraint = 'ai_models_active_identity_guard';
    end if;
    v_validate_preparation :=
      new.input_cost_usd_per_million is distinct from old.input_cost_usd_per_million
      or new.output_cost_usd_per_million is distinct from old.output_cost_usd_per_million
      or new.pricing_verified_at is distinct from old.pricing_verified_at
      or new.metadata_source is distinct from old.metadata_source
      or new.context_window_tokens is distinct from old.context_window_tokens
      or new.max_output_tokens is distinct from old.max_output_tokens
      or new.supports_structured_outputs is distinct from old.supports_structured_outputs
      or new.supports_tools is distinct from old.supports_tools
      or new.supports_vision is distinct from old.supports_vision
      or new.supports_audio is distinct from old.supports_audio
      or new.reasoning_efforts is distinct from old.reasoning_efforts;
  end if;

  if v_is_activation then
    select exists (
      select 1
      from public.ai_providers provider
      where provider.key = new.provider
        and provider.is_active
        and provider.connection_status = 'connected'
        and provider.last_checked_at is not null
    ) into v_provider_ready;

    if new.availability <> 'available' or new.last_discovered_at is null or not v_provider_ready then
      raise exception 'AI model activation requires attested provider availability'
        using errcode = '23514', constraint = 'ai_models_activation_availability_guard';
    end if;
  end if;

  if v_validate_preparation then
    if new.input_cost_usd_per_million is null
      or new.output_cost_usd_per_million is null
      or new.pricing_verified_at is null
      or new.pricing_verified_at > now()
      or coalesce(btrim(new.metadata_source), '') !~* '^https://[^[:space:]]+$'
      or new.context_window_tokens is null
      or new.max_output_tokens is null then
      raise exception 'AI model activation requires sourced metadata, pricing and limits'
        using errcode = '23514', constraint = 'ai_models_activation_metadata_guard';
    end if;

    if not (
      new.supports_structured_outputs
      or new.supports_tools
      or new.supports_vision
      or new.supports_audio
      or cardinality(new.reasoning_efforts) > 0
    ) then
      raise exception 'AI model activation requires an attested capability profile'
        using errcode = '23514', constraint = 'ai_models_activation_capabilities_guard';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.guard_ai_model_activation() from public, anon, authenticated;
drop trigger if exists guard_archived_ai_model_activation on public.ai_models;
drop trigger if exists guard_ai_model_activation on public.ai_models;
create trigger guard_ai_model_activation
  before insert or update of is_active, catalog_category, provider, model_id, display_name,
    availability, last_discovered_at,
    input_cost_usd_per_million, output_cost_usd_per_million, pricing_verified_at,
    metadata_source, context_window_tokens, max_output_tokens, supports_structured_outputs,
    supports_tools, supports_vision, supports_audio, reasoning_efforts
  on public.ai_models
  for each row execute function private.guard_ai_model_activation();

-- The browser may prepare metadata, but only the service-side provider check can attest
-- discovery fields. No authenticated client, including a Super Administrator, may delete.
revoke all on public.ai_models from authenticated;

drop policy if exists "Super admins manage AI models" on public.ai_models;
drop policy if exists "Super admins read AI models" on public.ai_models;
drop policy if exists "Super admins insert AI models" on public.ai_models;
drop policy if exists "Super admins update AI models" on public.ai_models;
create policy "Super admins read AI models" on public.ai_models for select to authenticated
  using (public.is_super_admin());
create policy "Super admins insert AI models" on public.ai_models for insert to authenticated
  with check (public.is_super_admin());
create policy "Super admins update AI models" on public.ai_models for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

grant select (id, provider, model_id, display_name, description, cost_per_1k_tokens_input,
  cost_per_1k_tokens_output, max_tokens, capabilities, is_active, is_default, api_endpoint,
  created_at, updated_at, availability, lifecycle_status, input_cost_usd_per_million,
  cached_input_cost_usd_per_million, output_cost_usd_per_million, supports_structured_outputs,
  supports_tools, supports_vision, supports_audio, reasoning_efforts, context_window_tokens,
  max_output_tokens, pricing_verified_at, metadata_source, last_discovered_at, pricing_metadata,
  catalog_category)
  on public.ai_models to authenticated;
grant insert (provider, model_id, display_name, description, cost_per_1k_tokens_input,
  cost_per_1k_tokens_output, max_tokens, capabilities, is_active, is_default, api_endpoint,
  lifecycle_status, input_cost_usd_per_million, cached_input_cost_usd_per_million,
  output_cost_usd_per_million, supports_structured_outputs, supports_tools, supports_vision,
  supports_audio, reasoning_efforts, context_window_tokens, max_output_tokens,
  pricing_verified_at, metadata_source, pricing_metadata, catalog_category)
  on public.ai_models to authenticated;
grant update (display_name, description, cost_per_1k_tokens_input, cost_per_1k_tokens_output,
  max_tokens, capabilities, is_active, is_default, api_endpoint, lifecycle_status,
  input_cost_usd_per_million, cached_input_cost_usd_per_million, output_cost_usd_per_million,
  supports_structured_outputs, supports_tools, supports_vision, supports_audio,
  reasoning_efforts, context_window_tokens, max_output_tokens, pricing_verified_at,
  metadata_source, pricing_metadata, catalog_category)
  on public.ai_models to authenticated;

grant select (catalog_category) on public.ai_models to service_role;
grant insert (catalog_category) on public.ai_models to service_role;
grant update (catalog_category) on public.ai_models to service_role;
grant select (connection_status, last_checked_at) on public.ai_providers to service_role;
