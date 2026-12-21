-- Priorité 3 : bibliothèque personnelle d'ouvrages, par entreprise.
-- Fermée à l'installation : aucune entreprise n'y accède avant une décision
-- passée par les RPC commerciales auditées. Les ouvrages contiennent des coûts
-- internes ; ils restent dans le schéma privé, servis aux seuls administrateurs.
-- Un devis reçoit une copie des valeurs : modifier ou archiver un ouvrage ne
-- réécrit jamais un devis existant.

update private.beta_features
set available = true,
    editable = true,
    description = 'Enregistrer ses ouvrages et les réutiliser dans les devis.',
    terms = 'Réservée aux administrateurs. Les coûts internes ne sont jamais publiés au client. Modifier un ouvrage ne change aucun devis existant.'
where feature_key = 'library_assemblies';

create table private.quote_assemblies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 160),
  description text not null default '' check (char_length(description) <= 2000),
  unit text not null check (unit = btrim(unit) and char_length(unit) between 1 and 20),
  -- Selling side, per unit, as shown to the client.
  unit_price_ht numeric(14,4) not null check (unit_price_ht >= 0 and unit_price_ht <= 1000000000),
  tva_percent numeric(4,1) not null check (tva_percent in (0, 2.1, 5.5, 10, 20)),
  -- Internal side, per unit. NULL means unknown, never zero.
  material_cost numeric(14,4) check (material_cost >= 0 and material_cost <= 1000000000),
  labor_minutes numeric(10,2) check (labor_minutes >= 0 and labor_minutes <= 1000000),
  hourly_cost numeric(10,2) check (hourly_cost >= 0 and hourly_cost <= 100000),
  price_source text check (price_source = btrim(price_source) and char_length(price_source) between 1 and 160),
  price_observed_on date,
  version integer not null default 1 check (version >= 1),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index quote_assemblies_active_name
  on private.quote_assemblies (organization_id, lower(name)) where archived_at is null;
create index quote_assemblies_organization on private.quote_assemblies (organization_id, archived_at, name);

alter table private.quote_assemblies enable row level security;
revoke all on private.quote_assemblies from public, anon, authenticated, service_role;

-- Admin of the organization and the commercial right, or nothing at all.
create function private.require_quote_library(p_organization_id uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_organization_id is null
     or not private.is_org_admin(p_organization_id)
     or not private.has_entitlement(p_organization_id, 'library_assemblies') then
    raise exception using errcode = '42501', message = 'Quote library access denied';
  end if;
end;
$$;

create function private.quote_assembly_json(p_row private.quote_assemblies)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'id', p_row.id, 'name', p_row.name, 'description', p_row.description, 'unit', p_row.unit,
    'unit_price_ht', p_row.unit_price_ht, 'tva_percent', p_row.tva_percent,
    'material_cost', p_row.material_cost, 'labor_minutes', p_row.labor_minutes, 'hourly_cost', p_row.hourly_cost,
    'price_source', p_row.price_source, 'price_observed_on', p_row.price_observed_on,
    'version', p_row.version, 'archived', p_row.archived_at is not null, 'updated_at', p_row.updated_at
  );
$$;

create function public.list_quote_assemblies(
  p_organization_id uuid, p_query text default null, p_include_archived boolean default false
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  needle text;
begin
  perform private.require_quote_library(p_organization_id);
  if p_query is not null and char_length(p_query) > 80 then
    raise exception using errcode = '22023', message = 'Invalid quote library search';
  end if;
  needle := nullif(lower(btrim(coalesce(p_query, ''))), '');
  return coalesce((
    select jsonb_agg(private.quote_assembly_json(a) order by a.archived_at nulls first, lower(a.name), a.id)
    from (
      select * from private.quote_assemblies a
      where a.organization_id = p_organization_id
        and (p_include_archived or a.archived_at is null)
        and (needle is null or strpos(lower(a.name || ' ' || a.description), needle) > 0)
      order by a.archived_at nulls first, lower(a.name), a.id
      limit 500
    ) a
  ), '[]'::jsonb);
end;
$$;

-- Create (p_assembly_id null) or update with optimistic concurrency.
create function public.save_quote_assembly(
  p_organization_id uuid, p_assembly_id uuid, p_expected_version integer,
  p_name text, p_description text, p_unit text, p_unit_price_ht numeric, p_tva_percent numeric,
  p_material_cost numeric, p_labor_minutes numeric, p_hourly_cost numeric,
  p_price_source text, p_price_observed_on date
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_unit text := btrim(coalesce(p_unit, ''));
  v_source text := nullif(btrim(coalesce(p_price_source, '')), '');
  saved private.quote_assemblies;
begin
  perform private.require_quote_library(p_organization_id);
  if char_length(v_name) not between 1 and 160 or char_length(v_unit) not between 1 and 20
     or char_length(coalesce(p_description, '')) > 2000 or char_length(coalesce(v_source, '')) > 160
     or p_unit_price_ht is null or p_unit_price_ht < 0 or p_unit_price_ht > 1000000000
     or p_tva_percent is null or p_tva_percent not in (0, 2.1, 5.5, 10, 20)
     or p_material_cost < 0 or p_material_cost > 1000000000
     or p_labor_minutes < 0 or p_labor_minutes > 1000000
     or p_hourly_cost < 0 or p_hourly_cost > 100000
     or p_price_observed_on > current_date
     or (p_assembly_id is null) <> (p_expected_version is null) then
    raise exception using errcode = '22023', message = 'Invalid quote assembly';
  end if;

  -- One writer at a time per organization keeps the cap and names consistent.
  perform pg_advisory_xact_lock(hashtextextended('quote_assemblies:' || p_organization_id::text, 0));

  if p_assembly_id is null then
    if (select count(*) from private.quote_assemblies
        where organization_id = p_organization_id and archived_at is null) >= 1000 then
      raise exception using errcode = '54000', message = 'Quote library is full';
    end if;
    insert into private.quote_assemblies (
      organization_id, created_by, updated_by, name, description, unit, unit_price_ht, tva_percent,
      material_cost, labor_minutes, hourly_cost, price_source, price_observed_on
    ) values (
      p_organization_id, actor, actor, v_name, coalesce(p_description, ''), v_unit, p_unit_price_ht, p_tva_percent,
      p_material_cost, p_labor_minutes, p_hourly_cost, v_source, p_price_observed_on
    ) returning * into saved;
  else
    update private.quote_assemblies a set
      name = v_name, description = coalesce(p_description, ''), unit = v_unit,
      unit_price_ht = p_unit_price_ht, tva_percent = p_tva_percent,
      material_cost = p_material_cost, labor_minutes = p_labor_minutes, hourly_cost = p_hourly_cost,
      price_source = v_source, price_observed_on = p_price_observed_on,
      version = a.version + 1, updated_by = actor, updated_at = now()
    where a.id = p_assembly_id and a.organization_id = p_organization_id
      and a.archived_at is null and a.version = p_expected_version
    returning * into saved;
    if not found then
      if exists (select 1 from private.quote_assemblies
                 where id = p_assembly_id and organization_id = p_organization_id and archived_at is null) then
        raise exception using errcode = '40001', message = 'Quote assembly changed since it was read';
      end if;
      raise exception using errcode = '42501', message = 'Quote assembly not found';
    end if;
  end if;
  return private.quote_assembly_json(saved);
end;
$$;

-- Archive only: quotes already hold their own copy, history stays readable.
create function public.archive_quote_assembly(
  p_organization_id uuid, p_assembly_id uuid, p_expected_version integer
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved private.quote_assemblies;
begin
  perform private.require_quote_library(p_organization_id);
  update private.quote_assemblies a set
    archived_at = now(), version = a.version + 1, updated_by = auth.uid(), updated_at = now()
  where a.id = p_assembly_id and a.organization_id = p_organization_id
    and a.archived_at is null and a.version = p_expected_version
  returning * into saved;
  if not found then
    if exists (select 1 from private.quote_assemblies
               where id = p_assembly_id and organization_id = p_organization_id and archived_at is null) then
      raise exception using errcode = '40001', message = 'Quote assembly changed since it was read';
    end if;
    raise exception using errcode = '42501', message = 'Quote assembly not found';
  end if;
  return private.quote_assembly_json(saved);
end;
$$;

revoke all on function private.require_quote_library(uuid), private.quote_assembly_json(private.quote_assemblies)
  from public, anon, authenticated, service_role;
revoke all on function public.list_quote_assemblies(uuid, text, boolean),
  public.save_quote_assembly(uuid, uuid, integer, text, text, text, numeric, numeric, numeric, numeric, numeric, text, date),
  public.archive_quote_assembly(uuid, uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.list_quote_assemblies(uuid, text, boolean),
  public.save_quote_assembly(uuid, uuid, integer, text, text, text, numeric, numeric, numeric, numeric, numeric, text, date),
  public.archive_quote_assembly(uuid, uuid, integer)
  to authenticated;

notify pgrst, 'reload schema';
