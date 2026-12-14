-- No entitlement enabled on installation. Decisions go through the audited commercial RPCs.
insert into private.beta_features(feature_key, name, description, category, mode, available, editable, base_access, terms)
values
 ('workspace_search','Recherche globale','Rechercher un dossier, devis, chantier ou client.','Mon activité','closed',true,true,false,'Les droits de chaque ressource restent obligatoires.'),
 ('workspace_favorites','Chantiers favoris','Épingler ses dossiers de chantier.','Mon activité','closed',true,true,false,'40 favoris par personne et par entreprise.'),
 ('workspace_shortcuts','Raccourcis personnalisés','Choisir les actions du tableau de bord.','Mon activité','closed',true,true,false,'Les raccourcis ne donnent aucun droit supplémentaire.');

create table private.workspace_settings (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  favorites uuid[] not null default '{}' check (cardinality(favorites)<=40),
  shortcuts text[] not null default '{}' check (cardinality(shortcuts)<=6),
  primary key (organization_id,user_id)
);
alter table private.workspace_settings enable row level security;
revoke all on private.workspace_settings from public,anon,authenticated,service_role;

-- No input actor. Only the authenticated user's own membership list and visible preferences.
create function public.workspace_context(p_organization_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  org uuid := p_organization_id;
  allowed text[];
  settings private.workspace_settings;
  visible uuid[];
  choices jsonb;
begin
  if actor is null then raise insufficient_privilege; end if;
  select jsonb_agg(jsonb_build_object('id',o.id,'name',o.name)
    order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end,m.created_at,o.id)
    into choices from public.organization_members m join public.organizations o on o.id=m.organization_id
    where m.user_id=actor;
  org:=coalesce(org,(choices->0->>'id')::uuid);
  if org is null or not private.is_org_member(org) then raise insufficient_privilege; end if;
  select array(select k from unnest(array['workspace_search','workspace_favorites','workspace_shortcuts',
    'plans_metres','plans_purchasing','plans_3d','job_management']) k
    where private.has_entitlement(org,k)) into allowed;
  select * into settings from private.workspace_settings where user_id=actor and organization_id=org;
  select array(select p.id from public.projects p where p.organization_id=org and p.user_id=actor
    and 'workspace_favorites'=any(allowed) and p.id=any(settings.favorites)) into visible;
  return jsonb_build_object('organization_id',org,'organizations',choices,'enabled',allowed,'favorites',visible,
    'shortcuts',case when 'workspace_shortcuts'=any(allowed) then coalesce(settings.shortcuts,'{}') else '{}'::text[] end);
end $$;

-- Set a single pin idempotently or replace an ordered, validated action list. No URLs or labels stored.
create function public.save_workspace(p_organization_id uuid,p_project_id uuid,p_pinned boolean,p_shortcuts text[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  org uuid := p_organization_id;
begin
  if actor is null or org is null then raise insufficient_privilege; end if;
  perform 1 from public.organization_members where organization_id=org and user_id=actor for key share;
  if not found then raise insufficient_privilege; end if;
  if p_shortcuts is not null and p_project_id is null and p_pinned is null then
    if not private.has_entitlement(org,'workspace_shortcuts') then raise insufficient_privilege; end if;
    if cardinality(p_shortcuts) not between 1 and 6 or array_ndims(p_shortcuts)<>1 or
       (select count(distinct k) from unnest(p_shortcuts) k)<>cardinality(p_shortcuts) or
       not (p_shortcuts <@ array['import','measures','purchases','volume','jobs','quotes','clients','team','settings']) then
      raise invalid_parameter_value;
    end if;
    insert into private.workspace_settings(organization_id,user_id,shortcuts) values(org,actor,p_shortcuts)
      on conflict (organization_id,user_id) do update set shortcuts=excluded.shortcuts;
  elsif p_shortcuts is null and p_project_id is not null and p_pinned is not null then
    if not private.has_entitlement(org,'workspace_favorites') or not exists(
      select from public.projects where id=p_project_id and organization_id=org and user_id=actor
    ) then raise insufficient_privilege; end if;
    -- Lock the user's single row before pruning orphan pointers or changing one pin.
    -- Commercial expiration alone never touches these preferences.
    insert into private.workspace_settings(organization_id,user_id) values(org,actor)
      on conflict (organization_id,user_id) do nothing;
    perform 1 from private.workspace_settings where organization_id=org and user_id=actor for update;
    update private.workspace_settings s set favorites=
      array(select f.id from unnest(s.favorites) with ordinality f(id,n)
        join public.projects p on p.id=f.id and p.organization_id=org and p.user_id=actor
        where f.id<>p_project_id order by f.n)
      || case when p_pinned then array[p_project_id] else '{}'::uuid[] end
      where s.organization_id=org and s.user_id=actor;
  else
    raise invalid_parameter_value;
  end if;
  return public.workspace_context(org);
end $$;

create function private.workspace_normalize(p_value text)
returns text language sql immutable strict parallel safe set search_path='' as $$
  select lower(translate(p_value,'àâäçéèêëîïôöùûüÿÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ','aaaceeeeiioouuuyaaaceeeeiioouuuy'))
$$;

-- Invoker rights preserve table RLS in addition to org, owner and module predicates.
-- Literal substring matching, per-kind caps, no document bodies, contacts, prices or costs.
create function public.search_workspace(p_organization_id uuid,p_query text)
returns table(kind text,id uuid,project_id uuid,title text,subtitle text)
language plpgsql stable security invoker set search_path='' as $$
declare
  actor uuid := auth.uid();
  org uuid := p_organization_id;
  needle text;
begin
  if actor is null or org is null or not private.is_org_member(org)
     or not private.has_entitlement(org,'workspace_search') then raise insufficient_privilege; end if;
  if p_query is null or length(p_query)>80 or length(btrim(p_query))<2 then raise invalid_parameter_value; end if;
  needle:=private.workspace_normalize(btrim(p_query));
  return query
    (select 'project'::text,p.id,p.id,p.title::text,p.client_name::text from public.projects p
      where p.user_id=actor and p.organization_id=org
        and strpos(private.workspace_normalize(concat_ws(' ',p.title,p.client_name)),needle)>0
      order by p.updated_at desc nulls last,p.id limit 8)
    union all
    (select 'quote'::text,e.id,p.id,coalesce(nullif(e.quote_title,''),e.estimate_number,p.title)::text,
        concat_ws(' · ',e.estimate_number,p.title) from public.estimates e join public.projects p on p.id=e.project_id
      where e.user_id=actor and e.organization_id=org and p.organization_id=org and e.estimate_kind='quote'
        and strpos(private.workspace_normalize(concat_ws(' ',e.quote_title,e.estimate_number,p.title,e.client_name)),needle)>0
      order by e.created_at desc,e.id limit 8)
    union all
    (select 'client'::text,c.id,null::uuid,c.name::text,c.company::text from public.clients c
      where c.user_id=actor and c.organization_id=org
        and strpos(private.workspace_normalize(concat_ws(' ',c.name,c.company)),needle)>0
      order by c.updated_at desc nulls last,c.id limit 8)
    union all
    (select 'job'::text,j.id,null::uuid,j.name::text,j.client_name::text from public.jobs j
      where j.organization_id=org and private.has_entitlement(org,'job_management')
        and strpos(private.workspace_normalize(concat_ws(' ',j.name,j.client_name)),needle)>0
      order by j.updated_at desc nulls last,j.id limit 8);
end $$;

revoke all on function public.workspace_context(uuid),public.save_workspace(uuid,uuid,boolean,text[]),
  public.search_workspace(uuid,text),private.workspace_normalize(text) from public,anon,authenticated,service_role;
grant execute on function public.workspace_context(uuid),public.save_workspace(uuid,uuid,boolean,text[]),
  public.search_workspace(uuid,text),private.workspace_normalize(text) to authenticated;
