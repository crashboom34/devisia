create schema if not exists auth;
create schema if not exists private;
do $$ begin
  create role anon nologin;
exception when duplicate_object then null; end $$;
do $$ begin
  create role authenticated nologin;
exception when duplicate_object then null; end $$;
do $$ begin
  create role service_role nologin bypassrls;
exception when duplicate_object then null; end $$;

create table auth.users (
  id uuid primary key,
  email text,
  created_at timestamptz not null default now()
);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

create table public.ai_models (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('openai','anthropic','openrouter')),
  model_id text not null,
  display_name text not null,
  description text,
  cost_per_1k_tokens_input numeric(10,6) default 0,
  cost_per_1k_tokens_output numeric(10,6) default 0,
  max_tokens integer default 4096,
  capabilities jsonb default '{"function_calling":false,"vision":false}'::jsonb,
  is_active boolean default true,
  is_default boolean default false,
  api_endpoint text,
  api_key text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique(provider, model_id)
);

create table public.subscription_tiers (
  id uuid primary key default gen_random_uuid(),
  name text unique not null,
  display_name text not null,
  price_monthly numeric(10,2) default 0,
  ai_model_id uuid references public.ai_models(id) on delete set null,
  is_active boolean default true,
  sort_order integer default 0,
  max_projects_per_month integer default 10,
  fair_use_limit integer default 400,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create table public.user_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  tier_id uuid not null references public.subscription_tiers(id),
  status text not null default 'active',
  current_period_end timestamptz default now() + interval '30 days',
  created_at timestamptz default now()
);
create table public.admin_users (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique not null references auth.users(id),
  role text not null default 'admin'
);
create table public.profiles (
  id uuid primary key references auth.users(id),
  email text unique not null
);
alter table public.profiles enable row level security;
create policy "Users can view own profile" on public.profiles for select to authenticated using (auth.uid() = id);
create or replace function public.is_super_admin(user_uuid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists(select 1 from public.admin_users where user_id = user_uuid and role = 'super_admin');
$$;

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_user_id uuid not null references auth.users(id),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create table public.organization_members (
  organization_id uuid not null references public.organizations(id),
  user_id uuid not null references auth.users(id),
  role text not null default 'member',
  primary key(organization_id,user_id)
);
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  user_id uuid references auth.users(id),
  title text,
  description text,
  client_name text,
  created_at timestamptz not null default now()
);
create table public.estimates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  organization_id uuid not null references public.organizations(id),
  user_id uuid references auth.users(id),
  estimate_data jsonb not null default '{}'::jsonb,
  estimate_kind text not null default 'quote',
  scenario_type text,
  total_amount numeric default 0,
  categories jsonb default '[]'::jsonb,
  estimate_number text,
  quote_title text,
  client_name text,
  estimate_date timestamptz default now(),
  validity_days integer default 30,
  payment_terms text,
  execution_delay text,
  deposit_required numeric default 0,
  special_conditions text,
  total_ht numeric default 0,
  total_tva numeric default 0,
  total_ttc numeric default 0,
  discount_amount numeric default 0,
  discount_percent numeric default 0,
  model_used text,
  scenario_justification text,
  quote_status text not null default 'draft',
  revision bigint not null default 0,
  is_active boolean default true,
  content text,
  created_at timestamptz not null default now()
);
grant select on public.projects, public.estimates to authenticated;
create or replace function private.is_org_member(p_organization_id uuid)
returns boolean language sql stable security definer set search_path = public, private, pg_temp as $$
  select exists(select 1 from public.organization_members where organization_id = p_organization_id and user_id = auth.uid());
$$;
create or replace function private.is_org_admin(p_organization_id uuid)
returns boolean language sql stable security definer set search_path = public, private, pg_temp as $$
  select exists(select 1 from public.organization_members where organization_id = p_organization_id and user_id = auth.uid() and role in ('owner','admin'));
$$;
grant usage on schema private to authenticated, service_role;
grant execute on function private.is_org_member(uuid), private.is_org_admin(uuid) to authenticated, service_role;

create table public.feature_entitlements (
  id uuid primary key default gen_random_uuid(),
  tier_id uuid not null references public.subscription_tiers(id),
  feature_key text not null,
  enabled boolean not null default false,
  limits jsonb not null default '{}'::jsonb,
  unique(tier_id,feature_key)
);
alter table public.feature_entitlements enable row level security;
create policy "Admins manage entitlements" on public.feature_entitlements for all to authenticated
  using (true) with check (true);

create table public.plan_ai_policies (
  id uuid primary key default gen_random_uuid(),
  tier_id uuid not null references public.subscription_tiers(id),
  task_type text not null check (task_type in ('classification','quote_generation','quote_review','time_extraction','cost_analysis')),
  complexity_min smallint not null default 1,
  complexity_max smallint not null default 3,
  primary_model_id uuid not null references public.ai_models(id),
  fallback_model_id uuid references public.ai_models(id),
  reasoning_effort text not null default 'low' check (reasoning_effort in ('none','minimal','low','medium','high')),
  max_output_tokens integer not null default 6000,
  priority integer not null default 100,
  enabled boolean not null default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create table public.prompt_templates (
  id uuid primary key default gen_random_uuid(),
  prompt_key text not null,
  version integer not null check (version > 0),
  task_type text not null,
  system_prompt text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique(prompt_key, version)
);
revoke all on public.prompt_templates from anon, authenticated;
grant select, insert, update, delete on public.prompt_templates to service_role;
alter table public.plan_ai_policies enable row level security;
create policy "Admins manage AI policies" on public.plan_ai_policies for all to authenticated
  using (true) with check (true);

insert into public.ai_models(provider,model_id,display_name,is_active)
values ('openrouter','openai/existing-model','Existing model',true);
insert into public.subscription_tiers(name,display_name,ai_model_id)
select tier.name, initcap(tier.name), model.id
from (values ('starter'),('business'),('pro')) tier(name)
cross join lateral (select id from public.ai_models where model_id='openai/existing-model') model;
