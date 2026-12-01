-- Devizia AI Control Center V1.0
-- Additive consolidation of the existing model registry and plan router.
-- Secrets remain in server environment variables. No secret value is stored here.

create schema if not exists private;

create table if not exists private.ai_control_center_seed_versions (
  version text primary key,
  initialized_at timestamptz not null default now()
);

create table if not exists public.ai_providers (
  key text primary key check (key ~ '^[a-z][a-z0-9_-]{1,31}$'),
  display_name text not null check (char_length(display_name) between 1 and 80),
  is_active boolean not null default false,
  base_url text,
  credential_env_key text not null check (credential_env_key ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  project_env_key text check (project_env_key is null or project_env_key ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  organization_env_key text check (organization_env_key is null or organization_env_key ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  connection_status text not null default 'unknown'
    check (connection_status in ('unknown', 'connected', 'error', 'disabled')),
  last_checked_at timestamptz,
  last_latency_ms integer check (last_latency_ms is null or last_latency_ms >= 0),
  last_error_code text check (last_error_code is null or char_length(last_error_code) <= 100),
  last_error_message text check (last_error_message is null or char_length(last_error_message) <= 500),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.ai_providers
  (key, display_name, is_active, base_url, credential_env_key, project_env_key, organization_env_key, connection_status)
values
  ('openai', 'OpenAI', true, 'https://api.openai.com/v1', 'OPENAI_API_KEY', 'OPENAI_PROJECT_ID', 'OPENAI_ORG_ID', 'unknown'),
  ('openrouter', 'OpenRouter', true, 'https://openrouter.ai/api/v1', 'OPENROUTER_API_KEY', null, null, 'unknown'),
  ('anthropic', 'Anthropic', false, 'https://api.anthropic.com', 'ANTHROPIC_API_KEY', null, null, 'disabled')
on conflict (key) do nothing;

alter table public.ai_models drop constraint if exists ai_models_provider_check;
alter table public.ai_models drop constraint if exists ai_models_provider_fkey;
alter table public.ai_models add constraint ai_models_provider_fkey
  foreign key (provider) references public.ai_providers(key) on update cascade on delete restrict;
alter table public.ai_models add column if not exists availability text not null default 'unknown'
  check (availability in ('unknown', 'available', 'unavailable', 'restricted'));
alter table public.ai_models add column if not exists lifecycle_status text not null default 'stable'
  check (lifecycle_status in ('stable', 'preview', 'deprecated'));
alter table public.ai_models add column if not exists input_cost_usd_per_million numeric(14,6)
  check (input_cost_usd_per_million is null or input_cost_usd_per_million >= 0);
alter table public.ai_models add column if not exists cached_input_cost_usd_per_million numeric(14,6)
  check (cached_input_cost_usd_per_million is null or cached_input_cost_usd_per_million >= 0);
alter table public.ai_models add column if not exists output_cost_usd_per_million numeric(14,6)
  check (output_cost_usd_per_million is null or output_cost_usd_per_million >= 0);
alter table public.ai_models add column if not exists supports_structured_outputs boolean not null default false;
alter table public.ai_models add column if not exists supports_tools boolean not null default false;
alter table public.ai_models add column if not exists supports_vision boolean not null default false;
alter table public.ai_models add column if not exists supports_audio boolean not null default false;
alter table public.ai_models add column if not exists reasoning_efforts text[] not null default '{}'::text[];
alter table public.ai_models add column if not exists context_window_tokens integer
  check (context_window_tokens is null or context_window_tokens > 0);
alter table public.ai_models add column if not exists max_output_tokens integer
  check (max_output_tokens is null or max_output_tokens > 0);
alter table public.ai_models add column if not exists pricing_verified_at timestamptz;
alter table public.ai_models add column if not exists metadata_source text;
alter table public.ai_models add column if not exists last_discovered_at timestamptz;
alter table public.ai_models add column if not exists pricing_metadata jsonb not null default '{}'::jsonb
  check (jsonb_typeof(pricing_metadata) = 'object');
update public.ai_models set availability = 'available'
where is_active and availability = 'unknown'
  and not exists (
    select 1 from private.ai_control_center_seed_versions where version = '20261201120000'
  );
alter table public.ai_models alter column is_active set default false;
alter table public.ai_models drop constraint if exists ai_models_active_requires_availability;
alter table public.ai_models add constraint ai_models_active_requires_availability
  check (not coalesce(is_active, false) or availability = 'available');

insert into public.ai_models (
  provider, model_id, display_name, description, is_active, availability, lifecycle_status,
  input_cost_usd_per_million, cached_input_cost_usd_per_million, output_cost_usd_per_million,
  supports_structured_outputs, supports_tools, supports_vision, reasoning_efforts,
  context_window_tokens, max_output_tokens, pricing_verified_at, metadata_source, pricing_metadata
)
values
  ('openai', 'gpt-6-luna', 'GPT-6 Luna', 'Modèle OpenAI rapide et économique', false, 'unknown', 'stable',
    0.10, 0.01, 0.50, true, true, true, array['none','low','medium','high','xhigh','max'],
    1050000, 128000, '2026-12-01T00:00:00Z', 'https://developers.openai.com/api/docs/models/gpt-6-luna',
    '{"cache_write_30m_multiplier":1.25,"cache_write_12h_max_multiplier":2.5}'::jsonb),
  ('openai', 'gpt-6.1-terra', 'GPT-6.1 Terra', 'Modèle OpenAI équilibré', false, 'unknown', 'stable',
    1.00, 0.05, 5.00, true, true, true, array['none','low','medium','high','xhigh','max'],
    1050000, 128000, '2026-12-01T00:00:00Z', 'https://developers.openai.com/api/docs/models/gpt-6.1-terra',
    '{"cache_write_30m_multiplier":1.25,"cache_write_12h_max_multiplier":2.5}'::jsonb),
  ('openai', 'gpt-6.2-sol', 'GPT-6.2 Sol', 'Modèle OpenAI avancé', false, 'unknown', 'stable',
    2.00, 0.10, 10.00, true, true, true, array['low','medium','high','xhigh','max'],
    1050000, 128000, '2026-12-01T00:00:00Z', 'https://developers.openai.com/api/docs/models/gpt-6.2-sol',
    '{"cache_write_30m_multiplier":1.25,"cache_write_12h_max_multiplier":2.5}'::jsonb),
  ('openai', 'gpt-6.2-astra', 'GPT-6.2 Astra', 'Modèle OpenAI premium pour les tâches complexes', false, 'unknown', 'stable',
    8.00, 0.40, 40.00, true, true, true, array['low','medium','high','xhigh','max'],
    1050000, 128000, '2026-12-01T00:00:00Z', 'https://developers.openai.com/api/docs/models/gpt-6.2-astra',
    '{"cache_write_30m_multiplier":1.25,"cache_write_12h_max_multiplier":2.5}'::jsonb)
on conflict (provider, model_id) do nothing;

alter table public.plan_ai_policies drop constraint if exists plan_ai_policies_task_type_check;
alter table public.plan_ai_policies add constraint plan_ai_policies_task_type_check
  check (task_type ~ '^[a-z][a-z0-9_]{2,63}$');
alter table public.plan_ai_policies drop constraint if exists plan_ai_policies_reasoning_effort_check;
alter table public.plan_ai_policies add constraint plan_ai_policies_reasoning_effort_check
  check (reasoning_effort in ('none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'));
alter table public.plan_ai_policies add column if not exists routing_mode text not null default 'automatic'
  check (routing_mode in ('manual', 'automatic', 'economic', 'performance'));
alter table public.plan_ai_policies add column if not exists max_cost_usd_micros bigint
  check (max_cost_usd_micros is null or max_cost_usd_micros > 0);
alter table public.plan_ai_policies add column if not exists required_capabilities jsonb not null default '{}'::jsonb
  check (jsonb_typeof(required_capabilities) = 'object');

with ai_features(feature_key) as (values
  ('quote_generation'), ('document_extraction'), ('plan_analysis'),
  ('quantity_takeoff'), ('cctp_analysis'), ('material_research'), ('supplier_quote_analysis'),
  ('commercial_writing'), ('quote_review'), ('profitability_analysis'), ('risk_analysis'),
  ('assistant'), ('classification'), ('time_extraction'), ('cost_analysis')
)
insert into public.feature_entitlements(tier_id, feature_key, enabled)
select tier.id, feature.feature_key, true
from public.subscription_tiers tier cross join ai_features feature
where tier.name in ('starter', 'business', 'pro')
  and not exists (
    select 1 from private.ai_control_center_seed_versions where version = '20261201120000'
  )
on conflict (tier_id, feature_key) do nothing;

insert into public.prompt_templates(prompt_key, version, task_type, system_prompt)
values (
  'quote-review', 1, 'quote_review',
  'Identifier les ambiguïtés et les informations manquantes nécessaires à un devis BTP fiable. Poser des questions courtes sur le périmètre, les quantités, les unités, les matériaux, les accès, les contraintes, les délais, la TVA et la localisation. Ne proposer aucun prix et ne modifier aucun montant. Retourner uniquement la structure demandée.'
)
on conflict (prompt_key, version) do nothing;

alter table public.subscription_tiers add column if not exists ai_premium_model_id uuid
  references public.ai_models(id) on delete set null;
alter table public.subscription_tiers add column if not exists ai_max_reasoning_effort text not null default 'low'
  check (ai_max_reasoning_effort in ('none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'));
alter table public.subscription_tiers add column if not exists ai_monthly_request_limit bigint
  check (ai_monthly_request_limit is null or ai_monthly_request_limit >= 0);
alter table public.subscription_tiers add column if not exists ai_monthly_token_limit bigint
  check (ai_monthly_token_limit is null or ai_monthly_token_limit >= 0);
alter table public.subscription_tiers add column if not exists ai_monthly_budget_usd_micros bigint
  check (ai_monthly_budget_usd_micros is null or ai_monthly_budget_usd_micros >= 0);
alter table public.subscription_tiers add column if not exists ai_allow_manual_model boolean not null default false;

create table if not exists public.subscription_tier_ai_models (
  id uuid primary key default gen_random_uuid(),
  tier_id uuid not null references public.subscription_tiers(id) on delete cascade,
  model_id uuid not null references public.ai_models(id) on delete cascade,
  is_premium boolean not null default false,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tier_id, model_id)
);

insert into public.subscription_tier_ai_models (tier_id, model_id, is_premium)
select tier.id, model.id, (tier.name = 'pro' and model.model_id = 'gpt-6.2-astra')
from public.subscription_tiers tier
join public.ai_models model on model.provider = 'openai' and (
  (tier.name = 'starter' and model.model_id = 'gpt-6-luna') or
  (tier.name = 'business' and model.model_id = 'gpt-6.1-terra') or
  (tier.name = 'pro' and model.model_id in ('gpt-6.2-sol', 'gpt-6.2-astra'))
)
where not exists (
  select 1 from private.ai_control_center_seed_versions where version = '20261201120000'
)
on conflict (tier_id, model_id) do nothing;

-- Preserve every currently configured plan model during the provider transition.
insert into public.subscription_tier_ai_models (tier_id, model_id, is_premium)
select id, ai_model_id, false from public.subscription_tiers where ai_model_id is not null
  and not exists (
    select 1 from private.ai_control_center_seed_versions where version = '20261201120000'
  )
on conflict (tier_id, model_id) do nothing;

insert into public.subscription_tier_ai_models (tier_id, model_id, is_premium)
select policy.tier_id, policy.model_id, false
from (
  select tier_id, primary_model_id as model_id from public.plan_ai_policies
  union
  select tier_id, fallback_model_id as model_id from public.plan_ai_policies where fallback_model_id is not null
) policy
where not exists (
  select 1 from private.ai_control_center_seed_versions where version = '20261201120000'
)
on conflict (tier_id, model_id) do nothing;

update public.subscription_tiers set
  ai_max_reasoning_effort = case name when 'starter' then 'low' when 'business' then 'high' when 'pro' then 'max' else ai_max_reasoning_effort end,
  ai_allow_manual_model = case when name = 'pro' then true else ai_allow_manual_model end
where name in ('starter', 'business', 'pro')
  and not exists (
    select 1 from private.ai_control_center_seed_versions where version = '20261201120000'
  );

insert into private.ai_control_center_seed_versions(version)
values ('20261201120000')
on conflict (version) do nothing;

create table if not exists public.ai_system_settings (
  id boolean primary key default true check (id),
  emergency_stop boolean not null default false,
  global_requests_per_minute integer not null default 120 check (global_requests_per_minute between 1 and 100000),
  global_max_concurrent_requests integer not null default 50 check (global_max_concurrent_requests between 1 and 10000),
  default_routing_mode text not null default 'automatic'
    check (default_routing_mode in ('manual', 'automatic', 'economic', 'performance')),
  expose_model_names_to_clients boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into public.ai_system_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.ai_budget_limits (
  id uuid primary key default gen_random_uuid(),
  scope_type text not null check (scope_type in ('global', 'organization', 'tier', 'user')),
  organization_id uuid references public.organizations(id) on delete cascade,
  tier_id uuid references public.subscription_tiers(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  monthly_limit_usd_micros bigint not null check (monthly_limit_usd_micros > 0),
  per_request_limit_usd_micros bigint check (per_request_limit_usd_micros is null or per_request_limit_usd_micros > 0),
  alert_thresholds smallint[] not null default array[50,75,90,100]::smallint[],
  hard_stop boolean not null default true,
  enabled boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (alert_thresholds = array[50,75,90,100]::smallint[]),
  check (
    (scope_type = 'global' and organization_id is null and tier_id is null and user_id is null) or
    (scope_type = 'organization' and organization_id is not null and tier_id is null and user_id is null) or
    (scope_type = 'tier' and organization_id is null and tier_id is not null and user_id is null) or
    (scope_type = 'user' and organization_id is null and tier_id is null and user_id is not null)
  )
);
create unique index if not exists ai_budget_limits_global_unique on public.ai_budget_limits (scope_type) where scope_type = 'global';
create unique index if not exists ai_budget_limits_org_unique on public.ai_budget_limits (organization_id) where scope_type = 'organization';
create unique index if not exists ai_budget_limits_tier_unique on public.ai_budget_limits (tier_id) where scope_type = 'tier';
create unique index if not exists ai_budget_limits_user_unique on public.ai_budget_limits (user_id) where scope_type = 'user';
insert into public.ai_budget_limits (scope_type, monthly_limit_usd_micros, per_request_limit_usd_micros)
values ('global', 30000000, null) on conflict do nothing;

create table if not exists public.ai_budget_reservations (
  id uuid primary key default gen_random_uuid(),
  request_id text not null unique check (char_length(request_id) between 8 and 200),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  tier_id uuid not null references public.subscription_tiers(id) on delete restrict,
  feature_key text not null check (feature_key ~ '^[a-z][a-z0-9_]{2,63}$'),
  model_id uuid not null references public.ai_models(id) on delete restrict,
  policy_id uuid references public.plan_ai_policies(id) on delete set null,
  estimated_cost_usd_micros bigint not null check (estimated_cost_usd_micros >= 0),
  estimated_tokens bigint not null check (estimated_tokens >= 0),
  actual_tokens bigint check (actual_tokens is null or actual_tokens >= 0),
  actual_cost_usd_micros bigint check (actual_cost_usd_micros is null or actual_cost_usd_micros >= 0),
  status text not null default 'reserved' check (status in ('reserved', 'finalized', 'released', 'expired')),
  period_start date not null,
  expires_at timestamptz not null,
  finalized_at timestamptz,
  release_reason text check (release_reason is null or char_length(release_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.ai_budget_reservations
  add column if not exists logical_request_id text
  generated always as (split_part(request_id, ':', 1)) stored;
create index if not exists ai_budget_reservations_period_idx
  on public.ai_budget_reservations (period_start, organization_id, user_id, tier_id, status);
create index if not exists ai_budget_reservations_logical_request_idx
  on public.ai_budget_reservations (logical_request_id, user_id, status);

create table if not exists public.ai_usage_events (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid unique references public.ai_budget_reservations(id) on delete set null,
  request_id text not null unique check (char_length(request_id) between 8 and 200),
  organization_id uuid references public.organizations(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  tier_id uuid references public.subscription_tiers(id) on delete set null,
  feature_key text not null check (feature_key ~ '^[a-z][a-z0-9_]{2,63}$'),
  routing_mode text not null default 'automatic' check (routing_mode in ('manual', 'automatic', 'economic', 'performance')),
  provider_key text not null references public.ai_providers(key) on update cascade on delete restrict,
  model_id uuid references public.ai_models(id) on delete set null,
  provider_request_id text check (provider_request_id is null or char_length(provider_request_id) <= 200),
  status text not null check (status in ('success', 'error', 'timeout', 'rate_limited', 'cancelled')),
  input_tokens bigint not null default 0 check (input_tokens >= 0),
  output_tokens bigint not null default 0 check (output_tokens >= 0),
  cached_input_tokens bigint not null default 0 check (cached_input_tokens >= 0),
  reasoning_tokens bigint not null default 0 check (reasoning_tokens >= 0),
  total_tokens bigint not null default 0 check (total_tokens >= 0),
  estimated_cost_usd_micros bigint not null default 0 check (estimated_cost_usd_micros >= 0),
  actual_cost_usd_micros bigint check (actual_cost_usd_micros is null or actual_cost_usd_micros >= 0),
  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  error_code text check (error_code is null or char_length(error_code) <= 100),
  error_message text check (error_message is null or char_length(error_message) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_events_created_idx on public.ai_usage_events (created_at desc);
create index if not exists ai_usage_events_org_created_idx on public.ai_usage_events (organization_id, created_at desc);
create index if not exists ai_usage_events_model_created_idx on public.ai_usage_events (model_id, created_at desc);
create index if not exists ai_usage_events_feature_created_idx on public.ai_usage_events (feature_key, created_at desc);
create unique index if not exists ai_usage_events_provider_request_unique
  on public.ai_usage_events (provider_key, provider_request_id) where provider_request_id is not null;

create table if not exists public.ai_budget_reconciliations (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null unique references public.ai_budget_reservations(id) on delete restrict,
  resolution text not null check (resolution in ('confirmed_not_dispatched', 'confirmed_observed')),
  terminal_status text not null check (terminal_status in ('released', 'finalized')),
  evidence_reference text not null
    check (char_length(evidence_reference) between 3 and 200
      and evidence_reference ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]+$'),
  usage_status text check (usage_status is null or usage_status in ('success', 'error', 'timeout', 'rate_limited', 'cancelled')),
  routing_mode text check (routing_mode is null or routing_mode in ('manual', 'automatic', 'economic', 'performance')),
  input_tokens bigint not null default 0 check (input_tokens >= 0),
  output_tokens bigint not null default 0 check (output_tokens >= 0),
  cached_input_tokens bigint not null default 0 check (cached_input_tokens >= 0),
  reasoning_tokens bigint not null default 0 check (reasoning_tokens >= 0),
  actual_cost_usd_micros bigint not null default 0 check (actual_cost_usd_micros >= 0),
  usage_event_id uuid unique references public.ai_usage_events(id) on delete restrict,
  operator_user_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (
    (resolution = 'confirmed_not_dispatched' and terminal_status = 'released'
      and usage_status is null and routing_mode is null and input_tokens = 0 and output_tokens = 0
      and cached_input_tokens = 0 and reasoning_tokens = 0 and actual_cost_usd_micros = 0
      and usage_event_id is null)
    or
    (resolution = 'confirmed_observed' and terminal_status = 'finalized'
      and usage_status is not null and routing_mode is not null and usage_event_id is not null)
  )
);
create index if not exists ai_budget_reconciliations_created_idx
  on public.ai_budget_reconciliations (created_at desc);

create table if not exists public.ai_user_preferences (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  preferred_mode text not null default 'automatic' check (preferred_mode in ('manual', 'automatic', 'economic', 'performance')),
  preferred_profile text not null default 'automatic' check (preferred_profile in ('automatic', 'fast', 'balanced', 'advanced')),
  preferred_model_id uuid references public.ai_models(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create table if not exists public.ai_config_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  entity_type text not null,
  entity_id text,
  action text not null check (action in ('insert', 'update', 'delete')),
  old_values jsonb,
  new_values jsonb,
  created_at timestamptz not null default now()
);
create index if not exists ai_config_audit_log_created_idx on public.ai_config_audit_log (created_at desc);

create or replace function private.set_ai_updated_at()
returns trigger language plpgsql set search_path = public, private, pg_temp as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.audit_ai_config_change()
returns trigger language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_id text;
begin
  if tg_op <> 'INSERT' then v_old := to_jsonb(old) - 'api_key'; end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new) - 'api_key'; end if;
  v_id := coalesce(v_new->>'id', v_new->>'key', v_old->>'id', v_old->>'key');
  insert into public.ai_config_audit_log(actor_user_id, entity_type, entity_id, action, old_values, new_values)
  values ((select auth.uid()), tg_table_name, v_id, lower(tg_op), v_old, v_new);
  return coalesce(new, old);
end;
$$;

create or replace function private.protect_tier_ai_fields()
returns trigger language plpgsql set search_path = public, private, pg_temp as $$
begin
  if (new.ai_model_id, new.ai_premium_model_id, new.ai_max_reasoning_effort,
      new.ai_monthly_request_limit, new.ai_monthly_token_limit,
      new.ai_monthly_budget_usd_micros, new.ai_allow_manual_model)
     is distinct from
     (old.ai_model_id, old.ai_premium_model_id, old.ai_max_reasoning_effort,
      old.ai_monthly_request_limit, old.ai_monthly_token_limit,
      old.ai_monthly_budget_usd_micros, old.ai_allow_manual_model)
     and not public.is_super_admin() then
    raise exception 'Super administrator access required' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function private.protect_ai_system_singleton()
returns trigger language plpgsql set search_path = public, private, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'AI system settings cannot be deleted' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function private.protect_global_ai_budget()
returns trigger language plpgsql set search_path = public, private, pg_temp as $$
begin
  if old.scope_type = 'global' and tg_op = 'DELETE' then
    raise exception 'Global AI budget cannot be deleted' using errcode = '42501';
  end if;
  if old.scope_type = 'global' and
     (new.scope_type <> 'global' or not new.enabled or not new.hard_stop) then
    raise exception 'Global AI budget must remain enabled and blocking' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists set_ai_providers_updated_at on public.ai_providers;
create trigger set_ai_providers_updated_at before update on public.ai_providers for each row execute function private.set_ai_updated_at();
drop trigger if exists set_ai_models_updated_at_control_center on public.ai_models;
create trigger set_ai_models_updated_at_control_center before update on public.ai_models for each row execute function private.set_ai_updated_at();
drop trigger if exists set_plan_ai_policies_updated_at_control_center on public.plan_ai_policies;
create trigger set_plan_ai_policies_updated_at_control_center before update on public.plan_ai_policies for each row execute function private.set_ai_updated_at();
drop trigger if exists set_subscription_tier_ai_models_updated_at on public.subscription_tier_ai_models;
create trigger set_subscription_tier_ai_models_updated_at before update on public.subscription_tier_ai_models for each row execute function private.set_ai_updated_at();
drop trigger if exists set_ai_system_settings_updated_at on public.ai_system_settings;
create trigger set_ai_system_settings_updated_at before update on public.ai_system_settings for each row execute function private.set_ai_updated_at();
drop trigger if exists set_ai_budget_limits_updated_at on public.ai_budget_limits;
create trigger set_ai_budget_limits_updated_at before update on public.ai_budget_limits for each row execute function private.set_ai_updated_at();
drop trigger if exists set_ai_budget_reservations_updated_at on public.ai_budget_reservations;
create trigger set_ai_budget_reservations_updated_at before update on public.ai_budget_reservations for each row execute function private.set_ai_updated_at();
drop trigger if exists set_ai_user_preferences_updated_at on public.ai_user_preferences;
create trigger set_ai_user_preferences_updated_at before update on public.ai_user_preferences for each row execute function private.set_ai_updated_at();
drop trigger if exists protect_subscription_tier_ai_fields on public.subscription_tiers;
create trigger protect_subscription_tier_ai_fields before update on public.subscription_tiers for each row execute function private.protect_tier_ai_fields();
drop trigger if exists protect_ai_system_singleton on public.ai_system_settings;
create trigger protect_ai_system_singleton before delete on public.ai_system_settings for each row execute function private.protect_ai_system_singleton();
drop trigger if exists protect_global_ai_budget on public.ai_budget_limits;
create trigger protect_global_ai_budget before update or delete on public.ai_budget_limits for each row execute function private.protect_global_ai_budget();

do $$
declare v_table text;
begin
  foreach v_table in array array['ai_providers','ai_models','plan_ai_policies','feature_entitlements','subscription_tiers','subscription_tier_ai_models','ai_system_settings','ai_budget_limits']
  loop
    execute format('drop trigger if exists audit_%I on public.%I', v_table, v_table);
    execute format('create trigger audit_%I after insert or update or delete on public.%I for each row execute function private.audit_ai_config_change()', v_table, v_table);
  end loop;
end $$;

create or replace function private.organization_tier_id(p_organization_id uuid)
returns uuid language sql stable security definer set search_path = public, private, pg_temp as $$
  select coalesce(
    (select us.tier_id
     from public.organizations o
     join public.user_subscriptions us on us.user_id = o.owner_user_id and us.status = 'active'
     where o.id = p_organization_id
     order by us.current_period_end desc nulls last, us.created_at desc
     limit 1),
    (select id from public.subscription_tiers where name = 'starter' and is_active limit 1)
  );
$$;

create or replace function public.reserve_ai_budget(
  p_request_id text,
  p_organization_id uuid,
  p_user_id uuid,
  p_tier_id uuid,
  p_feature_key text,
  p_model_id uuid,
  p_estimated_cost_usd_micros bigint,
  p_estimated_tokens bigint,
  p_policy_id uuid default null,
  p_ttl_seconds integer default 300
)
returns jsonb language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_existing public.ai_budget_reservations%rowtype;
  v_limit public.ai_budget_limits%rowtype;
  v_spent bigint;
  v_period date := date_trunc('month', now() at time zone 'UTC')::date;
  v_reservation public.ai_budget_reservations%rowtype;
  v_emergency boolean;
  v_policy_cap bigint;
  v_tier public.subscription_tiers%rowtype;
  v_requests_used bigint;
  v_tokens_used bigint;
  v_global_seen boolean := false;
  v_global_requests_per_minute integer;
  v_global_max_concurrent integer;
  v_recent_requests bigint;
  v_concurrent_requests bigint;
  v_provider_key text;
  v_logical_request_id text := split_part(p_request_id, ':', 1);
  v_logical_request_liability bigint;
begin
  if p_request_id is null or char_length(p_request_id) not between 8 and 200
     or p_estimated_cost_usd_micros < 0 or p_estimated_tokens < 0
     or p_ttl_seconds not between 30 and 3600 then
    raise exception 'Invalid AI budget reservation' using errcode = '22023';
  end if;

  select emergency_stop, global_requests_per_minute, global_max_concurrent_requests
    into v_emergency, v_global_requests_per_minute, v_global_max_concurrent
  from public.ai_system_settings where id = true for update;
  if not found then
    return jsonb_build_object('allowed', false, 'code', 'AI_SETTINGS_NOT_CONFIGURED', 'idempotent', false);
  end if;
  select * into v_existing from public.ai_budget_reservations where request_id = p_request_id;
  if found then
    if (v_existing.organization_id, v_existing.user_id, v_existing.tier_id, v_existing.feature_key, v_existing.model_id)
       is distinct from (p_organization_id, p_user_id, p_tier_id, p_feature_key, p_model_id) then
      raise exception 'AI request idempotency conflict' using errcode = '23505';
    end if;
    return jsonb_build_object('allowed', v_existing.status in ('reserved','finalized'), 'reservation_id', v_existing.id,
      'status', v_existing.status, 'request_id', v_existing.request_id,
      'reserved_cost_usd_micros', v_existing.estimated_cost_usd_micros,
      'expires_at', v_existing.expires_at, 'idempotent', true);
  end if;

  if v_emergency then
    return jsonb_build_object('allowed', false, 'code', 'AI_EMERGENCY_STOP', 'idempotent', false);
  end if;
  if not exists (select 1 from public.organization_members where organization_id = p_organization_id and user_id = p_user_id) then
    raise exception 'Organization membership required' using errcode = '42501';
  end if;
  if private.organization_tier_id(p_organization_id) is distinct from p_tier_id then
    raise exception 'Organization tier mismatch' using errcode = '42501';
  end if;
  select * into v_tier from public.subscription_tiers where id = p_tier_id and is_active;
  if not found then raise exception 'Active organization tier not found' using errcode = 'P0002'; end if;
  select model.provider into v_provider_key
  from public.ai_models model
  join public.ai_providers provider on provider.key = model.provider
  where model.id = p_model_id and model.is_active and model.availability = 'available' and provider.is_active
  for share of model, provider;
  if not found then
    return jsonb_build_object('allowed', false, 'code', 'AI_MODEL_UNAVAILABLE', 'idempotent', false);
  end if;
  perform 1 from public.subscription_tier_ai_models allowed
  where allowed.tier_id = p_tier_id and allowed.model_id = p_model_id and allowed.enabled
  for share;
  if not found then
    return jsonb_build_object('allowed', false, 'code', 'AI_MODEL_NOT_ENTITLED', 'idempotent', false);
  end if;
  perform 1 from public.feature_entitlements entitlement
  where entitlement.tier_id = p_tier_id and entitlement.feature_key = p_feature_key and entitlement.enabled
  for share;
  if not found then
    return jsonb_build_object('allowed', false, 'code', 'AI_FEATURE_NOT_ENTITLED', 'idempotent', false);
  end if;

  if p_policy_id is not null then
    select max_cost_usd_micros into v_policy_cap from public.plan_ai_policies
    where id = p_policy_id and tier_id = p_tier_id and task_type = p_feature_key and enabled
      and p_model_id in (primary_model_id, fallback_model_id)
    for share;
    if not found then raise exception 'AI policy mismatch' using errcode = '42501'; end if;
  else
    select min(max_cost_usd_micros) into v_policy_cap from public.plan_ai_policies
    where tier_id = p_tier_id and task_type = p_feature_key and enabled and max_cost_usd_micros is not null;
  end if;
  if v_policy_cap is not null and p_estimated_cost_usd_micros > v_policy_cap then
    return jsonb_build_object('allowed', false, 'code', 'AI_FEATURE_CALL_CAP', 'limit_usd_micros', v_policy_cap, 'idempotent', false);
  end if;

  select count(*) into v_recent_requests from public.ai_budget_reservations
  where created_at >= now() - interval '1 minute';
  if v_recent_requests >= v_global_requests_per_minute then
    return jsonb_build_object('allowed', false, 'code', 'AI_RATE_LIMIT',
      'limit', v_global_requests_per_minute, 'idempotent', false);
  end if;
  select count(*) into v_concurrent_requests from public.ai_budget_reservations where status = 'reserved';
  if v_concurrent_requests >= v_global_max_concurrent then
    return jsonb_build_object('allowed', false, 'code', 'AI_CONCURRENCY_LIMIT',
      'limit', v_global_max_concurrent, 'idempotent', false);
  end if;

  select count(*),
    coalesce(sum(case when status = 'finalized' then coalesce(actual_tokens, estimated_tokens)
                      else estimated_tokens end), 0)::bigint,
    coalesce(sum(case when status = 'finalized' then coalesce(actual_cost_usd_micros, estimated_cost_usd_micros)
                      else estimated_cost_usd_micros end), 0)::bigint
    into v_requests_used, v_tokens_used, v_spent
  from public.ai_budget_reservations
  where organization_id = p_organization_id and period_start = v_period
    and status in ('reserved', 'finalized');
  if v_tier.ai_monthly_request_limit is not null and v_requests_used >= v_tier.ai_monthly_request_limit then
    return jsonb_build_object('allowed', false, 'code', 'AI_PLAN_REQUEST_QUOTA',
      'limit', v_tier.ai_monthly_request_limit, 'used', v_requests_used, 'idempotent', false);
  end if;
  if v_tier.ai_monthly_token_limit is not null and v_tokens_used + p_estimated_tokens > v_tier.ai_monthly_token_limit then
    return jsonb_build_object('allowed', false, 'code', 'AI_PLAN_TOKEN_QUOTA',
      'limit', v_tier.ai_monthly_token_limit, 'used', v_tokens_used, 'idempotent', false);
  end if;
  if v_tier.ai_monthly_budget_usd_micros is not null
     and v_spent + p_estimated_cost_usd_micros > v_tier.ai_monthly_budget_usd_micros then
    return jsonb_build_object('allowed', false, 'code', 'AI_PLAN_BUDGET',
      'limit_usd_micros', v_tier.ai_monthly_budget_usd_micros, 'spent_usd_micros', v_spent, 'idempotent', false);
  end if;

  for v_limit in
    select * from public.ai_budget_limits where enabled and (
      scope_type = 'global' or
      (scope_type = 'organization' and organization_id = p_organization_id) or
      (scope_type = 'tier' and tier_id = p_tier_id) or
      (scope_type = 'user' and user_id = p_user_id)
    ) order by scope_type for update
  loop
    if v_limit.scope_type = 'global' then v_global_seen := true; end if;
    if v_limit.per_request_limit_usd_micros is not null then
      select coalesce(sum(case when r.status = 'finalized'
                                 then coalesce(r.actual_cost_usd_micros, r.estimated_cost_usd_micros)
                               else r.estimated_cost_usd_micros end), 0)::bigint
        into v_logical_request_liability
      from public.ai_budget_reservations r
      where r.logical_request_id = v_logical_request_id
        and r.user_id = p_user_id
        and r.status in ('reserved', 'finalized')
        and (v_limit.scope_type = 'global'
          or (v_limit.scope_type = 'organization' and r.organization_id = v_limit.organization_id)
          or (v_limit.scope_type = 'tier' and r.tier_id = v_limit.tier_id)
          or (v_limit.scope_type = 'user' and r.user_id = v_limit.user_id));
      if v_logical_request_liability + p_estimated_cost_usd_micros > v_limit.per_request_limit_usd_micros then
        return jsonb_build_object('allowed', false, 'code', 'AI_REQUEST_CAP', 'scope', v_limit.scope_type,
          'limit_usd_micros', v_limit.per_request_limit_usd_micros,
          'logical_request_liability_usd_micros', v_logical_request_liability,
          'idempotent', false);
      end if;
    end if;
    select coalesce(sum(case when status = 'finalized' then coalesce(actual_cost_usd_micros, estimated_cost_usd_micros)
                             else estimated_cost_usd_micros end), 0)::bigint
      into v_spent
    from public.ai_budget_reservations r
    where r.period_start = v_period
      and r.status in ('reserved', 'finalized')
      and (v_limit.scope_type = 'global'
        or (v_limit.scope_type = 'organization' and r.organization_id = v_limit.organization_id)
        or (v_limit.scope_type = 'tier' and r.tier_id = v_limit.tier_id)
        or (v_limit.scope_type = 'user' and r.user_id = v_limit.user_id));
    if v_limit.hard_stop and v_spent + p_estimated_cost_usd_micros > v_limit.monthly_limit_usd_micros then
      return jsonb_build_object('allowed', false, 'code', 'AI_MONTHLY_BUDGET', 'scope', v_limit.scope_type,
        'limit_usd_micros', v_limit.monthly_limit_usd_micros, 'spent_usd_micros', v_spent, 'idempotent', false);
    end if;
  end loop;
  if not v_global_seen then
    return jsonb_build_object('allowed', false, 'code', 'AI_GLOBAL_BUDGET_NOT_CONFIGURED', 'idempotent', false);
  end if;

  insert into public.ai_budget_reservations (
    request_id, organization_id, user_id, tier_id, feature_key, model_id, policy_id,
    estimated_cost_usd_micros, estimated_tokens, period_start, expires_at
  ) values (
    p_request_id, p_organization_id, p_user_id, p_tier_id, p_feature_key, p_model_id, p_policy_id,
    p_estimated_cost_usd_micros, p_estimated_tokens, v_period, now() + make_interval(secs => p_ttl_seconds)
  ) returning * into v_reservation;
  return jsonb_build_object('allowed', true, 'reservation_id', v_reservation.id, 'status', v_reservation.status,
    'request_id', v_reservation.request_id, 'reserved_cost_usd_micros', v_reservation.estimated_cost_usd_micros,
    'expires_at', v_reservation.expires_at, 'idempotent', false);
end;
$$;

create or replace function public.finalize_ai_usage(
  p_reservation_id uuid,
  p_status text,
  p_provider_key text,
  p_provider_request_id text,
  p_input_tokens bigint,
  p_output_tokens bigint,
  p_cached_input_tokens bigint,
  p_reasoning_tokens bigint,
  p_actual_cost_usd_micros bigint,
  p_latency_ms integer,
  p_error_code text default null,
  p_error_message text default null,
  p_routing_mode text default 'automatic'
)
returns uuid language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_reservation public.ai_budget_reservations%rowtype;
  v_event_id uuid;
begin
  if p_status not in ('success', 'error', 'timeout', 'rate_limited', 'cancelled')
     or p_routing_mode not in ('manual', 'automatic', 'economic', 'performance')
     or least(p_input_tokens, p_output_tokens, p_cached_input_tokens, p_reasoning_tokens, p_actual_cost_usd_micros, p_latency_ms) < 0 then
    raise exception 'Invalid AI usage event' using errcode = '22023';
  end if;
  perform 1 from public.ai_system_settings where id = true for update;
  if not found then raise exception 'AI settings not configured' using errcode = '55000'; end if;
  select * into v_reservation from public.ai_budget_reservations where id = p_reservation_id for update;
  if not found then raise exception 'AI reservation not found' using errcode = 'P0002'; end if;
  if v_reservation.status = 'finalized' then
    select id into v_event_id from public.ai_usage_events where reservation_id = p_reservation_id;
    return v_event_id;
  end if;
  if v_reservation.status <> 'reserved' then
    raise exception 'AI reservation cannot be finalized from status %', v_reservation.status using errcode = '55000';
  end if;
  insert into public.ai_usage_events (
    reservation_id, request_id, organization_id, user_id, tier_id, feature_key, routing_mode,
    provider_key, model_id, provider_request_id, status, input_tokens, output_tokens,
    cached_input_tokens, reasoning_tokens, total_tokens, estimated_cost_usd_micros,
    actual_cost_usd_micros, latency_ms, error_code, error_message
  ) values (
    v_reservation.id, v_reservation.request_id, v_reservation.organization_id, v_reservation.user_id,
    v_reservation.tier_id, v_reservation.feature_key, p_routing_mode, p_provider_key, v_reservation.model_id,
    left(p_provider_request_id, 200), p_status, p_input_tokens, p_output_tokens, p_cached_input_tokens,
    p_reasoning_tokens, p_input_tokens + p_output_tokens,
    v_reservation.estimated_cost_usd_micros, p_actual_cost_usd_micros, p_latency_ms,
    left(p_error_code, 100), left(p_error_message, 500)
  ) returning id into v_event_id;
  update public.ai_budget_reservations set status = 'finalized', actual_cost_usd_micros = p_actual_cost_usd_micros,
    actual_tokens = p_input_tokens + p_output_tokens,
    finalized_at = now() where id = p_reservation_id;
  return v_event_id;
end;
$$;

create or replace function public.release_ai_budget(p_reservation_id uuid, p_reason text default null)
returns boolean language plpgsql security definer set search_path = public, private, pg_temp as $$
declare v_updated integer;
begin
  perform 1 from public.ai_system_settings where id = true for update;
  if not found then return false; end if;
  update public.ai_budget_reservations set status = 'released', release_reason = left(p_reason, 500), finalized_at = now()
  where id = p_reservation_id and status = 'reserved';
  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;

create or replace function public.admin_reconcile_stale_ai_reservation(
  p_reservation_id uuid,
  p_resolution text,
  p_evidence_reference text,
  p_usage_status text default null,
  p_routing_mode text default 'automatic',
  p_input_tokens bigint default 0,
  p_output_tokens bigint default 0,
  p_cached_input_tokens bigint default 0,
  p_reasoning_tokens bigint default 0,
  p_actual_cost_usd_micros bigint default null
)
returns jsonb language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_actor uuid := (select auth.uid());
  v_existing public.ai_budget_reconciliations%rowtype;
  v_reservation public.ai_budget_reservations%rowtype;
  v_reconciliation public.ai_budget_reconciliations%rowtype;
  v_usage_event_id uuid;
  v_provider_key text;
  v_terminal_status text;
  v_normalized_cost bigint := coalesce(p_actual_cost_usd_micros, 0);
begin
  if v_actor is null or not public.is_super_admin(v_actor) then
    raise exception 'Super administrator access required' using errcode = '42501';
  end if;
  if p_resolution not in ('confirmed_not_dispatched', 'confirmed_observed')
     or p_evidence_reference is null
     or char_length(p_evidence_reference) not between 3 and 200
     or p_evidence_reference !~ '^[A-Za-z0-9][A-Za-z0-9._:/-]+$'
     or least(p_input_tokens, p_output_tokens, p_cached_input_tokens, p_reasoning_tokens, v_normalized_cost) < 0
     or p_cached_input_tokens > p_input_tokens
     or p_reasoning_tokens > p_output_tokens then
    raise exception 'Invalid AI reservation reconciliation' using errcode = '22023';
  end if;

  perform 1 from public.ai_system_settings where id = true for update;
  if not found then raise exception 'AI settings not configured' using errcode = '55000'; end if;

  select * into v_existing from public.ai_budget_reconciliations
  where reservation_id = p_reservation_id;
  if found then
    if (v_existing.resolution, v_existing.evidence_reference, v_existing.usage_status,
        v_existing.routing_mode, v_existing.input_tokens, v_existing.output_tokens,
        v_existing.cached_input_tokens, v_existing.reasoning_tokens, v_existing.actual_cost_usd_micros)
       is distinct from
       (p_resolution, p_evidence_reference, p_usage_status,
        case when p_resolution = 'confirmed_observed' then p_routing_mode else null end,
        p_input_tokens, p_output_tokens, p_cached_input_tokens, p_reasoning_tokens, v_normalized_cost) then
      raise exception 'AI reconciliation idempotency conflict' using errcode = '23505';
    end if;
    return jsonb_build_object(
      'reconciliation_id', v_existing.id,
      'reservation_id', v_existing.reservation_id,
      'resolution', v_existing.resolution,
      'terminal_status', v_existing.terminal_status,
      'evidence_reference', v_existing.evidence_reference,
      'usage_event_id', v_existing.usage_event_id,
      'idempotent', true
    );
  end if;

  select * into v_reservation from public.ai_budget_reservations
  where id = p_reservation_id for update;
  if not found then raise exception 'AI reservation not found' using errcode = 'P0002'; end if;
  if v_reservation.status <> 'reserved' then
    raise exception 'AI reservation is already terminal' using errcode = '55000';
  end if;
  if v_reservation.expires_at > now() then
    raise exception 'AI reservation is not stale' using errcode = '55000';
  end if;

  if p_resolution = 'confirmed_not_dispatched' then
    if p_usage_status is not null or p_actual_cost_usd_micros is not null
       or p_input_tokens <> 0 or p_output_tokens <> 0 or p_cached_input_tokens <> 0 or p_reasoning_tokens <> 0 then
      raise exception 'A non-dispatched reservation cannot contain usage' using errcode = '22023';
    end if;
    v_terminal_status := 'released';
    update public.ai_budget_reservations set
      status = 'released',
      actual_tokens = 0,
      actual_cost_usd_micros = 0,
      release_reason = 'operator_reconciled:' || p_evidence_reference,
      finalized_at = now()
    where id = p_reservation_id;
  else
    if p_usage_status not in ('success', 'error', 'timeout', 'rate_limited', 'cancelled')
       or p_routing_mode not in ('manual', 'automatic', 'economic', 'performance')
       or p_actual_cost_usd_micros is null then
      raise exception 'Observed usage requires status, routing and cost' using errcode = '22023';
    end if;
    select provider into v_provider_key from public.ai_models where id = v_reservation.model_id;
    if v_provider_key is null then raise exception 'AI reservation model not found' using errcode = 'P0002'; end if;
    insert into public.ai_usage_events (
      reservation_id, request_id, organization_id, user_id, tier_id, feature_key, routing_mode,
      provider_key, model_id, status, input_tokens, output_tokens, cached_input_tokens,
      reasoning_tokens, total_tokens, estimated_cost_usd_micros, actual_cost_usd_micros,
      latency_ms, error_code, error_message
    ) values (
      v_reservation.id, v_reservation.request_id, v_reservation.organization_id, v_reservation.user_id,
      v_reservation.tier_id, v_reservation.feature_key, p_routing_mode, v_provider_key,
      v_reservation.model_id, p_usage_status, p_input_tokens, p_output_tokens, p_cached_input_tokens,
      p_reasoning_tokens, p_input_tokens + p_output_tokens, v_reservation.estimated_cost_usd_micros,
      p_actual_cost_usd_micros, null, 'operator_reconciled', null
    ) returning id into v_usage_event_id;
    v_terminal_status := 'finalized';
    update public.ai_budget_reservations set
      status = 'finalized',
      actual_tokens = p_input_tokens + p_output_tokens,
      actual_cost_usd_micros = p_actual_cost_usd_micros,
      finalized_at = now()
    where id = p_reservation_id;
  end if;

  insert into public.ai_budget_reconciliations (
    reservation_id, resolution, terminal_status, evidence_reference, usage_status, routing_mode,
    input_tokens, output_tokens, cached_input_tokens, reasoning_tokens, actual_cost_usd_micros,
    usage_event_id, operator_user_id
  ) values (
    p_reservation_id, p_resolution, v_terminal_status, p_evidence_reference,
    case when p_resolution = 'confirmed_observed' then p_usage_status else null end,
    case when p_resolution = 'confirmed_observed' then p_routing_mode else null end,
    p_input_tokens, p_output_tokens, p_cached_input_tokens, p_reasoning_tokens, v_normalized_cost,
    v_usage_event_id, v_actor
  ) returning * into v_reconciliation;

  return jsonb_build_object(
    'reconciliation_id', v_reconciliation.id,
    'reservation_id', v_reconciliation.reservation_id,
    'resolution', v_reconciliation.resolution,
    'terminal_status', v_reconciliation.terminal_status,
    'evidence_reference', v_reconciliation.evidence_reference,
    'usage_event_id', v_reconciliation.usage_event_id,
    'idempotent', false
  );
end;
$$;

create or replace function public.admin_update_tier_ai_entitlements(
  p_tier_id uuid,
  p_default_model_id uuid,
  p_premium_model_id uuid,
  p_allowed_model_ids uuid[],
  p_max_reasoning text,
  p_request_limit bigint,
  p_token_limit bigint,
  p_budget_usd_micros bigint,
  p_allow_manual boolean
)
returns jsonb language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_allowed uuid[];
  v_valid_count integer;
begin
  if not public.is_super_admin() then
    raise exception 'Super administrator access required' using errcode = '42501';
  end if;
  if p_max_reasoning not in ('none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max')
     or p_request_limit is not null and p_request_limit < 0
     or p_token_limit is not null and p_token_limit < 0
     or p_budget_usd_micros is not null and p_budget_usd_micros < 0 then
    raise exception 'Invalid AI tier limits' using errcode = '22023';
  end if;
  select array_agg(distinct model_id order by model_id) into v_allowed
  from unnest(p_allowed_model_ids) model_id where model_id is not null;
  if v_allowed is null or not p_default_model_id = any(v_allowed)
     or (p_premium_model_id is not null and not p_premium_model_id = any(v_allowed)) then
    raise exception 'Default and premium models must belong to the allowed list' using errcode = '22023';
  end if;
  perform 1 from public.subscription_tiers where id = p_tier_id for update;
  if not found then raise exception 'Subscription tier not found' using errcode = 'P0002'; end if;
  perform 1
  from public.ai_models model
  join public.ai_providers provider on provider.key = model.provider
  where model.id = any(v_allowed) and model.is_active and model.availability = 'available' and provider.is_active
  for share of model, provider;
  select count(*) into v_valid_count
  from public.ai_models model
  join public.ai_providers provider on provider.key = model.provider
  where model.id = any(v_allowed) and model.is_active and model.availability = 'available' and provider.is_active;
  if v_valid_count <> cardinality(v_allowed) then
    raise exception 'Every allowed model must be active and available through an active provider' using errcode = '22023';
  end if;
  update public.subscription_tiers set
    ai_model_id = p_default_model_id,
    ai_premium_model_id = p_premium_model_id,
    ai_max_reasoning_effort = p_max_reasoning,
    ai_monthly_request_limit = p_request_limit,
    ai_monthly_token_limit = p_token_limit,
    ai_monthly_budget_usd_micros = p_budget_usd_micros,
    ai_allow_manual_model = p_allow_manual,
    updated_at = now()
  where id = p_tier_id;
  update public.subscription_tier_ai_models set enabled = false where tier_id = p_tier_id;
  insert into public.subscription_tier_ai_models(tier_id, model_id, is_premium, enabled)
  select p_tier_id, model_id, model_id = p_premium_model_id, true from unnest(v_allowed) model_id
  on conflict (tier_id, model_id) do update set
    is_premium = excluded.is_premium, enabled = true, updated_at = now();
  return jsonb_build_object(
    'tier_id', p_tier_id,
    'default_model_id', p_default_model_id,
    'premium_model_id', p_premium_model_id,
    'allowed_model_ids', to_jsonb(v_allowed),
    'max_reasoning_effort', p_max_reasoning,
    'monthly_request_limit', p_request_limit,
    'monthly_token_limit', p_token_limit,
    'monthly_budget_usd_micros', p_budget_usd_micros,
    'allow_manual_model', p_allow_manual
  );
end;
$$;

create or replace function public.admin_list_ai_tier_entitlements()
returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
declare v_result jsonb;
begin
  if not public.is_super_admin() then
    raise exception 'Super administrator access required' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', tier.id,
      'name', tier.name,
      'display_name', tier.display_name,
      'price_monthly', tier.price_monthly,
      'ai_default_model_id', tier.ai_model_id,
      'ai_premium_model_id', tier.ai_premium_model_id,
      'ai_max_reasoning_effort', tier.ai_max_reasoning_effort,
      'ai_monthly_request_limit', tier.ai_monthly_request_limit,
      'ai_monthly_token_limit', tier.ai_monthly_token_limit,
      'ai_monthly_budget_usd_micros', tier.ai_monthly_budget_usd_micros,
      'ai_allow_manual_model', tier.ai_allow_manual_model,
      'allowed_model_ids', coalesce((
        select jsonb_agg(allowed.model_id order by allowed.model_id)
        from public.subscription_tier_ai_models allowed
        where allowed.tier_id = tier.id and allowed.enabled
      ), '[]'::jsonb)
    ) order by tier.sort_order, tier.name), '[]'::jsonb)
    into v_result
  from public.subscription_tiers tier;
  return v_result;
end;
$$;

create or replace function public.get_ai_client_settings(p_organization_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
declare
  v_user_id uuid := (select auth.uid());
  v_tier public.subscription_tiers%rowtype;
  v_settings public.ai_system_settings%rowtype;
  v_preference public.ai_user_preferences%rowtype;
  v_models jsonb;
  v_requests_used bigint;
  v_tokens_used bigint;
  v_requests_held bigint;
  v_requests_finalized bigint;
  v_tokens_held bigint;
  v_tokens_actual bigint;
  v_cost_held bigint;
  v_cost_actual bigint;
  v_cost_reconciled bigint;
  v_period_start date := date_trunc('month', now() at time zone 'UTC')::date;
  v_period_end date := (date_trunc('month', now() at time zone 'UTC') + interval '1 month')::date;
  v_allowed_modes text[];
begin
  if not exists (select 1 from public.organization_members where organization_id = p_organization_id and user_id = v_user_id) then
    raise exception 'Organization membership required' using errcode = '42501';
  end if;
  select * into v_tier from public.subscription_tiers where id = private.organization_tier_id(p_organization_id) and is_active;
  if not found then raise exception 'Active organization tier not found' using errcode = 'P0002'; end if;
  select * into v_settings from public.ai_system_settings where id = true;
  select * into v_preference from public.ai_user_preferences where organization_id = p_organization_id and user_id = v_user_id;
  v_allowed_modes := case when v_tier.ai_allow_manual_model
    then array['automatic','economic','performance','manual']::text[]
    else array['automatic','economic','performance']::text[] end;
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', m.id, 'display_name', m.display_name,
      'model_id', case when v_settings.expose_model_names_to_clients then m.model_id else null end,
      'is_premium', allowed.is_premium
    )) order by allowed.is_premium, m.display_name), '[]'::jsonb)
    into v_models
  from public.subscription_tier_ai_models allowed
  join public.ai_models m on m.id = allowed.model_id
  where allowed.tier_id = v_tier.id and allowed.enabled and m.is_active and m.availability = 'available';
  select
    count(*)::bigint,
    count(*) filter (where status = 'reserved')::bigint,
    count(*) filter (where status = 'finalized')::bigint,
    coalesce(sum(estimated_tokens) filter (where status = 'reserved'), 0)::bigint,
    coalesce(sum(coalesce(actual_tokens, 0)) filter (where status = 'finalized'), 0)::bigint,
    coalesce(sum(estimated_cost_usd_micros) filter (where status = 'reserved'), 0)::bigint,
    coalesce(sum(coalesce(actual_cost_usd_micros, 0)) filter (where status = 'finalized'), 0)::bigint
  into v_requests_used, v_requests_held, v_requests_finalized, v_tokens_held, v_tokens_actual,
    v_cost_held, v_cost_actual
  from public.ai_budget_reservations
  where organization_id = p_organization_id and period_start = v_period_start
    and status in ('reserved', 'finalized');
  v_tokens_used := v_tokens_held + v_tokens_actual;
  select coalesce(sum(reconciliation.actual_cost_usd_micros), 0)::bigint into v_cost_reconciled
  from public.ai_budget_reconciliations reconciliation
  join public.ai_budget_reservations reservation on reservation.id = reconciliation.reservation_id
  where reservation.organization_id = p_organization_id and reservation.period_start = v_period_start
    and reconciliation.resolution = 'confirmed_observed';
  return jsonb_build_object(
    'default_mode', v_settings.default_routing_mode,
    'default_model_id', v_tier.ai_model_id,
    'allowed_modes', to_jsonb(v_allowed_modes),
    'allow_manual_model', v_tier.ai_allow_manual_model,
    'show_model_names', v_settings.expose_model_names_to_clients,
    'allowed_models', v_models,
    'preferred_mode', coalesce(v_preference.preferred_mode, v_settings.default_routing_mode),
    'preferred_profile', coalesce(v_preference.preferred_profile, 'automatic'),
    'preferred_model_id', v_preference.preferred_model_id,
    'quota_period_start', v_period_start,
    'quota_period_end', v_period_end,
    'monthly_request_limit', v_tier.ai_monthly_request_limit,
    'monthly_request_used', v_requests_used,
    'monthly_request_held', v_requests_held,
    'monthly_request_finalized', v_requests_finalized,
    'monthly_request_remaining', case when v_tier.ai_monthly_request_limit is null then null else greatest(v_tier.ai_monthly_request_limit - v_requests_used, 0) end,
    'monthly_token_limit', v_tier.ai_monthly_token_limit,
    'monthly_token_used', v_tokens_used,
    'monthly_token_estimated_held', v_tokens_held,
    'monthly_token_actual_used', v_tokens_actual,
    'monthly_token_remaining', case when v_tier.ai_monthly_token_limit is null then null else greatest(v_tier.ai_monthly_token_limit - v_tokens_used, 0) end,
    'monthly_budget_limit_usd_micros', v_tier.ai_monthly_budget_usd_micros,
    'monthly_estimated_hold_cost_usd_micros', v_cost_held,
    'monthly_actual_cost_usd_micros', v_cost_actual,
    'monthly_operator_reconciled_cost_usd_micros', v_cost_reconciled,
    'monthly_budget_remaining_usd_micros', case when v_tier.ai_monthly_budget_usd_micros is null then null
      else greatest(v_tier.ai_monthly_budget_usd_micros - v_cost_held - v_cost_actual, 0) end
  );
end;
$$;

create or replace function public.set_ai_client_preferences(
  p_organization_id uuid, p_mode text, p_model_id uuid default null, p_profile text default null
)
returns jsonb language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_user_id uuid := (select auth.uid());
  v_tier public.subscription_tiers%rowtype;
  v_mode text := case when p_mode = 'economy' then 'economic' else p_mode end;
begin
  if not exists (select 1 from public.organization_members where organization_id = p_organization_id and user_id = v_user_id) then
    raise exception 'Organization membership required' using errcode = '42501';
  end if;
  if v_mode not in ('automatic', 'economic', 'performance', 'manual') then
    raise exception 'Invalid AI routing mode' using errcode = '22023';
  end if;
  if p_profile is not null and p_profile not in ('automatic', 'fast', 'balanced', 'advanced') then
    raise exception 'Invalid AI routing profile' using errcode = '22023';
  end if;
  select * into v_tier from public.subscription_tiers where id = private.organization_tier_id(p_organization_id) and is_active;
  if v_mode = 'manual' and not v_tier.ai_allow_manual_model then
    raise exception 'Manual model selection is not allowed' using errcode = '42501';
  end if;
  if v_mode = 'manual' and (p_model_id is null or not exists (
    select 1 from public.subscription_tier_ai_models allowed
    join public.ai_models model on model.id = allowed.model_id and model.is_active and model.availability = 'available'
    where allowed.tier_id = v_tier.id and allowed.model_id = p_model_id and allowed.enabled
  )) then
    raise exception 'AI model is not allowed for this plan' using errcode = '42501';
  end if;
  insert into public.ai_user_preferences(organization_id, user_id, preferred_mode, preferred_profile, preferred_model_id)
  values (p_organization_id, v_user_id, v_mode, coalesce(p_profile, 'automatic'), case when v_mode = 'manual' then p_model_id else null end)
  on conflict (organization_id, user_id) do update set
    preferred_mode = excluded.preferred_mode,
    preferred_profile = excluded.preferred_profile,
    preferred_model_id = excluded.preferred_model_id,
    updated_at = now();
  return public.get_ai_client_settings(p_organization_id);
end;
$$;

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
      'estimate_date', estimate.estimate_date,
      'validity_days', estimate.validity_days,
      'payment_terms', estimate.payment_terms,
      'execution_delay', estimate.execution_delay,
      'deposit_required', estimate.deposit_required,
      'special_conditions', estimate.special_conditions,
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

alter table public.ai_providers enable row level security;
alter table public.subscription_tier_ai_models enable row level security;
alter table public.ai_system_settings enable row level security;
alter table public.ai_budget_limits enable row level security;
alter table public.ai_budget_reservations enable row level security;
alter table public.ai_usage_events enable row level security;
alter table public.ai_budget_reconciliations enable row level security;
alter table public.ai_user_preferences enable row level security;
alter table public.ai_config_audit_log enable row level security;

drop policy if exists "Admins manage AI policies" on public.plan_ai_policies;
drop policy if exists "Super admins manage AI policies" on public.plan_ai_policies;
create policy "Super admins manage AI policies" on public.plan_ai_policies for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
drop policy if exists "Admins manage entitlements" on public.feature_entitlements;
drop policy if exists "Super admins manage entitlements" on public.feature_entitlements;
create policy "Super admins manage entitlements" on public.feature_entitlements for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
drop policy if exists "Admins can view all subscription tiers" on public.subscription_tiers;
drop policy if exists "Super admins view all subscription tiers" on public.subscription_tiers;
create policy "Super admins view all subscription tiers" on public.subscription_tiers for select to authenticated
  using (public.is_super_admin());
drop policy if exists "Admins can insert subscriptions" on public.user_subscriptions;
drop policy if exists "Admins can update subscriptions" on public.user_subscriptions;
drop policy if exists "Admins can delete subscriptions" on public.user_subscriptions;
drop policy if exists "Super admins insert subscriptions" on public.user_subscriptions;
drop policy if exists "Super admins update subscriptions" on public.user_subscriptions;
drop policy if exists "Super admins delete subscriptions" on public.user_subscriptions;
create policy "Super admins insert subscriptions" on public.user_subscriptions for insert to authenticated
  with check (public.is_super_admin());
create policy "Super admins update subscriptions" on public.user_subscriptions for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
create policy "Super admins delete subscriptions" on public.user_subscriptions for delete to authenticated
  using (public.is_super_admin());
drop policy if exists "Super admins read subscriptions" on public.user_subscriptions;
create policy "Super admins read subscriptions" on public.user_subscriptions for select to authenticated
  using (public.is_super_admin());
drop policy if exists "Super admins read organizations" on public.organizations;
create policy "Super admins read organizations" on public.organizations for select to authenticated
  using (public.is_super_admin());
drop policy if exists "Super admins read profiles" on public.profiles;
create policy "Super admins read profiles" on public.profiles for select to authenticated
  using (public.is_super_admin());
drop policy if exists "Super admins manage AI models" on public.ai_models;
create policy "Super admins manage AI models" on public.ai_models for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
drop policy if exists "Super admins manage AI providers" on public.ai_providers;
create policy "Super admins manage AI providers" on public.ai_providers for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
drop policy if exists "Authenticated users read active AI providers" on public.ai_providers;
create policy "Authenticated users read active AI providers" on public.ai_providers for select to authenticated
  using (is_active);
drop policy if exists "Users read allowed tier AI models" on public.subscription_tier_ai_models;
create policy "Users read allowed tier AI models" on public.subscription_tier_ai_models for select to authenticated using (true);
drop policy if exists "Super admins manage allowed tier AI models" on public.subscription_tier_ai_models;
create policy "Super admins manage allowed tier AI models" on public.subscription_tier_ai_models for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
drop policy if exists "Authenticated users read AI system settings" on public.ai_system_settings;
create policy "Authenticated users read AI system settings" on public.ai_system_settings for select to authenticated using (true);
drop policy if exists "Super admins manage AI system settings" on public.ai_system_settings;
create policy "Super admins manage AI system settings" on public.ai_system_settings for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
drop policy if exists "Super admins manage AI budgets" on public.ai_budget_limits;
create policy "Super admins manage AI budgets" on public.ai_budget_limits for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
drop policy if exists "Users read their AI reservations" on public.ai_budget_reservations;
create policy "Users read their AI reservations" on public.ai_budget_reservations for select to authenticated
  using (user_id = (select auth.uid()) or public.is_super_admin() or private.is_org_admin(organization_id));
drop policy if exists "Users read permitted AI usage" on public.ai_usage_events;
create policy "Users read permitted AI usage" on public.ai_usage_events for select to authenticated
  using (user_id = (select auth.uid()) or public.is_super_admin() or private.is_org_admin(organization_id));
drop policy if exists "Super admins read AI budget reconciliations" on public.ai_budget_reconciliations;
create policy "Super admins read AI budget reconciliations" on public.ai_budget_reconciliations for select to authenticated
  using (public.is_super_admin());
drop policy if exists "Users read own AI preferences" on public.ai_user_preferences;
create policy "Users read own AI preferences" on public.ai_user_preferences for select to authenticated
  using (user_id = (select auth.uid()) and private.is_org_member(organization_id));
drop policy if exists "Super admins read AI audit log" on public.ai_config_audit_log;
create policy "Super admins read AI audit log" on public.ai_config_audit_log for select to authenticated
  using (public.is_super_admin());

revoke all on public.ai_providers, public.subscription_tier_ai_models, public.ai_system_settings,
  public.ai_budget_limits, public.ai_budget_reservations, public.ai_usage_events,
  public.ai_budget_reconciliations, public.ai_user_preferences, public.ai_config_audit_log from anon;
grant select, insert, update, delete on public.ai_providers, public.subscription_tier_ai_models,
  public.ai_system_settings, public.ai_budget_limits to authenticated;
grant select on public.ai_budget_reservations, public.ai_usage_events, public.ai_config_audit_log to authenticated;
grant select on public.ai_budget_reconciliations to authenticated;
grant select on public.ai_user_preferences to authenticated;
grant select (id, name, display_name, price_monthly, ai_model_id, ai_premium_model_id,
  ai_max_reasoning_effort, ai_monthly_request_limit, ai_monthly_token_limit,
  ai_monthly_budget_usd_micros, ai_allow_manual_model, is_active)
  on public.subscription_tiers to authenticated;
grant select (tier_id, status) on public.user_subscriptions to authenticated;
grant select (id, name) on public.organizations to authenticated;
grant select (id, email) on public.profiles to authenticated;
grant select (id, user_id, role) on public.admin_users to authenticated;

-- Edge workers use the service role to route and account calls. BYPASSRLS does not
-- bypass SQL privileges, so expose only the columns required by the router.
grant select (id, user_id, role) on public.admin_users to service_role;
grant select (organization_id, user_id, role) on public.organization_members to service_role;
grant select (id, owner_user_id) on public.organizations to service_role;
grant select (user_id, tier_id, status) on public.user_subscriptions to service_role;
grant select (id, name, ai_model_id, ai_premium_model_id, ai_allow_manual_model,
  ai_max_reasoning_effort, max_projects_per_month, fair_use_limit, is_active)
  on public.subscription_tiers to service_role;
grant select (id, user_id, organization_id, description, title, client_name)
  on public.projects to service_role;
grant select (id, user_id, project_id, organization_id, estimate_kind, scenario_type, total_ttc, created_at)
  on public.estimates to service_role;
grant select (id, emergency_stop, default_routing_mode) on public.ai_system_settings to service_role;
grant select (key, is_active) on public.ai_providers to service_role;
grant update (connection_status, last_checked_at, last_latency_ms, last_error_code, last_error_message)
  on public.ai_providers to service_role;
grant select (tier_id, model_id, is_premium, enabled)
  on public.subscription_tier_ai_models to service_role;
grant select (id, tier_id, feature_key, enabled, limits)
  on public.feature_entitlements to service_role;
grant select on public.plan_ai_policies to service_role;
grant select (organization_id, user_id, preferred_mode, preferred_profile, preferred_model_id)
  on public.ai_user_preferences to service_role;
grant select (model_id, status, latency_ms, created_at) on public.ai_usage_events to service_role;
revoke all on public.ai_config_audit_log from service_role;

-- Historical Edge dependencies are optional in reduced fixtures, but present in
-- the supported application schema. Grant only the operations used by handlers.
do $$ begin
  if to_regclass('public.prompt_templates') is not null then
    execute 'grant select (prompt_key, version, system_prompt, enabled) on public.prompt_templates to service_role';
  end if;
  if to_regclass('public.quote_classifications') is not null then
    execute 'grant select, insert, update on public.quote_classifications to service_role';
  end if;
  if to_regclass('public.project_refinements') is not null then
    execute 'grant select on public.project_refinements to service_role';
  end if;
  if to_regclass('public.estimate_templates') is not null then
    execute 'grant select on public.estimate_templates to service_role';
  end if;
  if to_regclass('public.api_usage_logs') is not null then
    execute 'grant insert on public.api_usage_logs to service_role';
  end if;
end $$;

-- The legacy api_key column is retained for data compatibility but is never exposed to clients.
revoke all on public.ai_models from anon, authenticated, service_role;
grant select (id, provider, model_id, display_name, description, cost_per_1k_tokens_input,
  cost_per_1k_tokens_output, max_tokens, capabilities, is_active, is_default, api_endpoint,
  created_at, updated_at, availability, lifecycle_status, input_cost_usd_per_million,
  cached_input_cost_usd_per_million, output_cost_usd_per_million, supports_structured_outputs,
  supports_tools, supports_vision, supports_audio, reasoning_efforts, context_window_tokens,
  max_output_tokens, pricing_verified_at, metadata_source, last_discovered_at, pricing_metadata)
  on public.ai_models to authenticated, service_role;
grant insert (provider, model_id, display_name, description, cost_per_1k_tokens_input,
  cost_per_1k_tokens_output, max_tokens, capabilities, is_active, is_default, api_endpoint,
  availability, lifecycle_status, input_cost_usd_per_million, cached_input_cost_usd_per_million,
  output_cost_usd_per_million, supports_structured_outputs, supports_tools, supports_vision,
  supports_audio, reasoning_efforts, context_window_tokens, max_output_tokens,
  pricing_verified_at, metadata_source, last_discovered_at, pricing_metadata)
  on public.ai_models to authenticated, service_role;
grant update (provider, model_id, display_name, description, cost_per_1k_tokens_input,
  cost_per_1k_tokens_output, max_tokens, capabilities, is_active, is_default, api_endpoint,
  availability, lifecycle_status, input_cost_usd_per_million, cached_input_cost_usd_per_million,
  output_cost_usd_per_million, supports_structured_outputs, supports_tools, supports_vision,
  supports_audio, reasoning_efforts, context_window_tokens, max_output_tokens,
  pricing_verified_at, metadata_source, last_discovered_at, pricing_metadata)
  on public.ai_models to authenticated, service_role;
grant delete on public.ai_models to authenticated;

revoke all on function public.reserve_ai_budget(text,uuid,uuid,uuid,text,uuid,bigint,bigint,uuid,integer) from public, anon, authenticated;
revoke all on function public.finalize_ai_usage(uuid,text,text,text,bigint,bigint,bigint,bigint,bigint,integer,text,text,text) from public, anon, authenticated;
revoke all on function public.release_ai_budget(uuid,text) from public, anon, authenticated;
grant execute on function public.reserve_ai_budget(text,uuid,uuid,uuid,text,uuid,bigint,bigint,uuid,integer) to service_role;
grant execute on function public.finalize_ai_usage(uuid,text,text,text,bigint,bigint,bigint,bigint,bigint,integer,text,text,text) to service_role;
grant execute on function public.release_ai_budget(uuid,text) to service_role;
revoke all on function public.admin_reconcile_stale_ai_reservation(uuid,text,text,text,text,bigint,bigint,bigint,bigint,bigint)
  from public, anon;
grant execute on function public.admin_reconcile_stale_ai_reservation(uuid,text,text,text,text,bigint,bigint,bigint,bigint,bigint)
  to authenticated;
revoke all on function public.admin_update_tier_ai_entitlements(uuid,uuid,uuid,uuid[],text,bigint,bigint,bigint,boolean)
  from public, anon;
grant execute on function public.admin_update_tier_ai_entitlements(uuid,uuid,uuid,uuid[],text,bigint,bigint,bigint,boolean)
  to authenticated;
revoke all on function public.admin_list_ai_tier_entitlements() from public, anon;
grant execute on function public.admin_list_ai_tier_entitlements() to authenticated;
revoke all on function public.get_ai_client_settings(uuid), public.set_ai_client_preferences(uuid,text,uuid,text),
  public.get_project_estimates_for_client(uuid) from public, anon;
grant execute on function public.get_ai_client_settings(uuid), public.set_ai_client_preferences(uuid,text,uuid,text),
  public.get_project_estimates_for_client(uuid) to authenticated;
