-- Extend the V1.3.6 rollout registry, tenant grants and decision log.
alter table private.beta_features
  add column name text,
  add column description text not null default '',
  add column category text not null default 'Futurs modules ERP',
  add column terms text not null default '',
  add column ai_cost text,
  add column editable boolean not null default false,
  add column base_access boolean not null default false,
  add column secondary_parent_feature_key text references private.beta_features(feature_key),
  add check (secondary_parent_feature_key is null or (secondary_parent_feature_key<>feature_key
    and secondary_parent_feature_key is distinct from parent_feature_key));

alter table private.beta_organization_access
  drop constraint beta_organization_access_check1,
  add column effect text not null default 'allow' check (effect in ('allow','deny')),
  add column legacy_beta_only boolean not null default true,
  add column actor_user_id uuid,
  add column reason text check (length(btrim(reason)) between 1 and 500),
  add column preceding_access jsonb not null default '[]'::jsonb check (jsonb_typeof(preceding_access)='array');

alter table private.beta_access_audit
  alter column feature_key drop not null,
  drop constraint beta_access_audit_action_check,
  add check (action in ('feature_mode_changed','access_granted','access_revoked',
    'access_denied','access_reset','tier_entitlement_changed','campaign_created','campaign_updated','campaign_revoked'));

with grant_metadata as (
  select distinct on (feature_key,organization_id) feature_key,organization_id,actor_user_id,reason
  from private.beta_access_audit where action='access_granted'
  order by feature_key,organization_id,created_at desc,id desc
)
update private.beta_organization_access access set actor_user_id=a.actor_user_id,reason=a.reason
from grant_metadata a where a.feature_key=access.feature_key and a.organization_id=access.organization_id;

update private.beta_features f set name=metadata.name,description=metadata.description,
  category=metadata.category,terms=metadata.terms,ai_cost=metadata.ai_cost,editable=f.available
from (values
  ('plans_metres','Plans & Métrés','Import de plans, calibration et métrés vérifiables.','Plans et métrés','Le scanner antivirus, les limites de stockage et les permissions du chantier restent obligatoires.',null),
  ('plans_refinement','Affinage depuis les plans','Réutiliser les mesures validées dans le dossier du chantier.','Plans et métrés','Un métré doit être vérifié avant d’être repris dans un devis.',null),
  ('plans_purchasing','Achats depuis les plans','Préparer une liste d’approvisionnement à partir des métrés.','Achats','Les prix internes restent soumis aux droits de l’entreprise.',null),
  ('plans_3d','Visualisation 3D','Visualiser les volumes reconstitués à partir des plans.','Visualisation 3D','Le repère et les mesures doivent être validés.',null),
  ('plans_document_ai','Analyse documentaire distante','Analyser une page de plan avec un modèle distant.','Intelligence artificielle','Fermé jusqu’à qualification et autorisation spécifiques.','AI Control Center après qualification'),
  ('plans_architectural','Rendus architecturaux','Produire un rendu architectural assisté.','Visualisation 3D','Fermé jusqu’à qualification et autorisation spécifiques.','AI Control Center après qualification')
) metadata(feature_key,name,description,category,terms,ai_cost) where f.feature_key=metadata.feature_key;

insert into private.beta_features(feature_key,name,description,category,mode,available,editable,base_access,terms,ai_cost)
values
  ('quotes','Devis','Créer, modifier et consulter les devis.','Devis','commercial',true,false,true,'Les permissions sur les devis et les limites existantes s’appliquent.',null),
  ('quote_documents','PDF et documents de devis','Consulter et exporter les documents commerciaux.','Devis','commercial',true,false,true,'Les exports respectent les permissions du devis.',null),
  ('quote_duplication','Duplication de devis','Reprendre un devis existant dans un nouveau brouillon.','Devis','commercial',true,false,true,'Le devis d’origine et ses données sont conservés.',null),
  ('project_workspace','Dossier chantier','Consulter et organiser les informations du dossier.','Gestion de chantier','commercial',true,false,true,'Les permissions du dossier restent obligatoires.',null),
  ('classification','Classification IA','Structurer la demande et les informations du chantier.','Intelligence artificielle','commercial',true,true,false,'Modèle et consommation soumis au contrôle IA existant.','AI Control Center'),
  ('quote_generation','Génération IA de devis','Préparer un brouillon chiffré à partir du dossier.','Intelligence artificielle','commercial',true,true,false,'Modèle, quotas et plafonds soumis au contrôle IA existant.','AI Control Center'),
  ('quote_review','Relecture et affinage IA','Affiner ou relire le brouillon dans le parcours chantier.','Intelligence artificielle','commercial',true,true,false,'Modèle et consommation soumis au contrôle IA existant.','AI Control Center'),
  ('cost_engine_basic','Coûts internes du devis','Consulter les coûts de revient du chiffrage.','Rentabilité','commercial',true,false,false,'Droit de consultation existant. Les permissions sur les coûts et la lisibilité des devis historiques sont conservées.',null),
  ('job_management','Suivi de chantier','Accéder aux chantiers d’exécution et à leur budget.','Gestion de chantier','commercial',true,true,false,'Les opérations financières restent réservées aux rôles autorisés.',null),
  ('team_management','Gestion des équipes','Tenir le registre des employés et des équipes.','Gestion de chantier','commercial',true,true,false,'L’administration de l’entreprise reste obligatoire.',null),
  ('time_tracking','Pointage et saisie des heures','Consulter et saisir les heures travaillées.','Gestion de chantier','commercial',true,true,false,'Requiert Suivi de chantier et Gestion des équipes. Les permissions de pointage restent applicables.',null),
  ('purchase_tracking','Dépenses de chantier','Saisir et suivre les dépenses de chantier.','Achats','commercial',true,true,false,'Requiert Suivi de chantier. Les rôles et restrictions financières restent applicables.',null),
  ('historical_cost_learning','Historique de coûts','Consulter l’apprentissage issu des coûts historiques validés.','Rentabilité','commercial',true,true,false,'L’accès aux données historiques reste soumis aux permissions.',null),
  ('job_profitability','Rentabilité du chantier','Consulter les indicateurs financiers du chantier.','Rentabilité','commercial',true,false,false,'La route financière dépend du suivi de chantier et des rôles autorisés.',null),
  ('auto_classification','Classification automatique','Entrée historique de la classification.','Intelligence artificielle','commercial',true,false,false,'La capacité opérationnelle se règle dans Classification IA.','AI Control Center'),
  ('advanced_ai','IA avancée','Droit historique du catalogue Pro.','Intelligence artificielle','commercial',true,false,false,'Les modèles se règlent dans le contrôle IA.','AI Control Center'),
  ('plan_local_ocr','OCR local','Extraire localement le texte des plans pris en charge.','Plans et métrés','commercial',true,false,false,'La capacité dépend de Plans & Métrés et de son mode.',null),
  ('plan_auto_takeoff','Métrés automatiques locaux','Proposer des mesures géométriques locales à vérifier.','Plans et métrés','commercial',true,false,false,'La capacité dépend de Plans & Métrés et de son mode.',null),
  ('plan_page_review','Relecture distante de plan','Analyse assistée de pages de plan.','Intelligence artificielle','closed',false,false,false,'Qualification distante requise.','AI Control Center après qualification'),
  ('plan_vision','Vision sur plans','Lecture distante des éléments visuels d’un plan.','Intelligence artificielle','closed',false,false,false,'Qualification distante requise.','AI Control Center après qualification'),
  ('plan_visual_pdf','Vision PDF','Lecture visuelle des PDF.','Intelligence artificielle','closed',false,false,false,'Qualification distante requise.','AI Control Center après qualification'),
  ('plan_visual_image','Vision images','Lecture visuelle des images.','Intelligence artificielle','closed',false,false,false,'Qualification distante requise.','AI Control Center après qualification'),
  ('plan_cross_review','Revue croisée de plans','Rapprocher plusieurs vues de chantier.','Plans et métrés','closed',false,false,false,'Qualification commerciale requise.',null),
  ('plan_bim_import','Import BIM','Importer des données métier structurées.','Visualisation 3D','closed',false,false,false,'Qualification commerciale requise.',null),
  ('architectural_render','Rendu d’architecture distant','Moteur de production des futurs rendus.','Visualisation 3D','closed',false,false,false,'Qualification distante requise.','AI Control Center après qualification'),
  ('library_assemblies','Bibliothèque d’ouvrages','Catalogue personnel et réutilisation d’ouvrages.','Bibliothèques d’ouvrages','closed',false,false,false,'Capacité commerciale à qualifier.',null),
  ('supplier_catalog','Catalogue fournisseurs','Gérer les fournisseurs et leurs références.','Fournisseurs','closed',false,false,false,'Capacité commerciale à qualifier.',null),
  ('supplier_invoice_analysis','Analyse des factures fournisseurs','Extraire et vérifier les informations d’achat.','Fournisseurs','closed',false,false,false,'Capacité commerciale à qualifier.','AI Control Center après qualification'),
  ('inventory','Stocks et consommations','Suivre les stocks, réservations et consommations.','Stocks','closed',false,false,false,'Module à qualifier.',null),
  ('job_scheduling','Planning et ressources','Planifier les chantiers et les ressources.','Gestion de chantier','closed',false,false,false,'Module à qualifier.',null),
  ('equipment_management','Matériel et engins','Suivre l’affectation du matériel et des engins.','Futurs modules ERP','closed',false,false,false,'Module à qualifier.',null),
  ('crm','Gestion commerciale et CRM','Suivre la relation commerciale et les opportunités.','Futurs modules ERP','closed',false,false,false,'Module à qualifier.',null),
  ('erp_dashboards','Tableaux de bord ERP','Consolider les indicateurs des modules ERP.','Futurs modules ERP','closed',false,false,false,'Module à qualifier.',null),
  ('erp_automation','Automatisation ERP','Déclencher des actions documentaires et opérationnelles.','Futurs modules ERP','closed',false,false,false,'Module à qualifier.',null),
  ('quote_gap_review','Radar anti-oubli','Détecter les omissions possibles avant envoi du devis.','Devis','closed',false,false,false,'Capacité commerciale à qualifier.',null),
  ('quote_pdf_import','Import de devis PDF','Reprendre des devis PDF historiques.','Devis','closed',false,false,false,'Capacité commerciale à qualifier.','AI Control Center après qualification');

insert into private.beta_features(feature_key,name,description,category,terms,ai_cost)
values
  ('document_extraction','Extraction documentaire','Extraire les éléments structurés d’un document.','Intelligence artificielle','Qualification commerciale requise.','AI Control Center'),
  ('plan_analysis','Analyse de plans','Capacité IA répertoriée pour l’analyse de plans.','Intelligence artificielle','Qualification commerciale requise.','AI Control Center'),
  ('quantity_takeoff','Extraction de quantités assistée','Proposer des quantités à contrôler.','Intelligence artificielle','Qualification commerciale requise.','AI Control Center'),
  ('cctp_analysis','Analyse de CCTP','Repérer les clauses et postes techniques.','Intelligence artificielle','Qualification commerciale requise.','AI Control Center'),
  ('material_research','Recherche de matériaux','Rechercher des informations sur les matériaux.','Intelligence artificielle','Qualification commerciale requise.','AI Control Center'),
  ('supplier_quote_analysis','Analyse de devis fournisseurs','Comparer et vérifier les éléments des offres fournisseurs.','Fournisseurs','Qualification commerciale requise.','AI Control Center'),
  ('commercial_writing','Rédaction commerciale assistée','Préparer les textes d’accompagnement commercial.','Intelligence artificielle','Qualification commerciale requise.','AI Control Center'),
  ('profitability_analysis','Analyse IA de la rentabilité','Assister la lecture des données de rentabilité.','Rentabilité','Qualification commerciale requise.','AI Control Center'),
  ('risk_analysis','Analyse des risques','Signaler les risques possibles d’un dossier.','Intelligence artificielle','Qualification commerciale requise.','AI Control Center'),
  ('assistant','Assistant conversationnel','Dialoguer sur les tâches métier de Devisia.','Intelligence artificielle','Qualification commerciale requise.','AI Control Center'),
  ('time_extraction','Extraction IA des heures','Proposer une saisie structurée des heures.','Intelligence artificielle','Qualification commerciale requise.','AI Control Center'),
  ('cost_analysis','Analyse IA des coûts','Assister l’interprétation du chiffrage détaillé.','Rentabilité','Qualification commerciale requise.','AI Control Center');

update private.beta_features set parent_feature_key='plans_metres'
where feature_key in ('plan_local_ocr','plan_auto_takeoff','plan_page_review','plan_vision','plan_visual_pdf',
  'plan_visual_image','plan_cross_review','plan_bim_import','architectural_render');
update private.beta_features set parent_feature_key='job_management'
where feature_key in ('job_profitability','purchase_tracking','time_tracking','historical_cost_learning');
update private.beta_features set secondary_parent_feature_key='team_management' where feature_key='time_tracking';
update private.beta_features set name=feature_key where name is null;
alter table private.beta_features alter column name set not null;

create table private.commercial_access_revision (
  id boolean primary key check (id),
  revision bigint not null default 0
);
insert into private.commercial_access_revision(id) values (true);

create table private.commercial_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  action text not null check (action in ('allow','deny','upgrade','quota_bonus')),
  feature_keys text[] not null,
  organization_ids uuid[] not null,
  tiers text[] not null,
  target_mode text not null check (target_mode in ('snapshot','dynamic')),
  snapshot_organization_ids uuid[] not null,
  upgrade_tier text references public.subscription_tiers(name),
  quota_key text check (quota_key='ai_estimate_generations'),
  quota_bonus integer check (quota_bonus between 1 and 25),
  starts_at timestamptz not null check (isfinite(starts_at)),
  expires_at timestamptz check (isfinite(expires_at) and expires_at > starts_at),
  revoked_at timestamptz,
  actor_user_id uuid not null,
  reason text not null check (length(btrim(reason)) between 1 and 500),
  updated_at timestamptz not null default statement_timestamp(),
  check (cardinality(organization_ids)>0 or cardinality(tiers)>0),
  check ((action in ('allow','deny'))=(cardinality(feature_keys)>0)),
  check ((action='upgrade')=(upgrade_tier is not null)),
  check ((action='quota_bonus')=(quota_key is not null and quota_bonus is not null)),
  check ((quota_key is null)=(quota_bonus is null))
);

create index commercial_campaign_features on private.commercial_campaigns using gin(feature_keys)
where revoked_at is null and action in ('allow','deny');
create index commercial_campaign_active_period on private.commercial_campaigns(starts_at,expires_at)
where revoked_at is null;

create table private.commercial_acquired_rights (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  tier_id uuid not null references public.subscription_tiers(id) on delete cascade,
  feature_key text not null references private.beta_features(feature_key),
  starts_at timestamptz not null,
  actor_user_id uuid not null,
  reason text not null,
  primary key (organization_id,tier_id,feature_key)
);

alter table private.commercial_access_revision enable row level security;
alter table private.commercial_campaigns enable row level security;
alter table private.commercial_acquired_rights enable row level security;
revoke all on private.commercial_access_revision,private.commercial_campaigns,private.commercial_acquired_rights
  from public,anon,authenticated,service_role;

create function private.bump_commercial_access_revision()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update private.commercial_access_revision set revision=revision+1 where id=true;
  return null;
end;
$$;

create function private.commercial_campaign_targets(
  p_campaign private.commercial_campaigns,p_organization_id uuid,p_tier text
) returns boolean language sql immutable set search_path='' as $$
  select case p_campaign.target_mode
    when 'snapshot' then p_organization_id=any(p_campaign.snapshot_organization_ids)
    else p_organization_id=any(p_campaign.organization_ids) or coalesce(p_tier=any(p_campaign.tiers),false)
  end;
$$;

create function private.commercial_tier_feature_enabled(p_tier_id uuid,p_feature_key text)
returns boolean language sql stable set search_path='' as $$
  with recursive lineage as (
    select f.*,array[f.feature_key] as visited,false as cycle
    from private.beta_features f where f.feature_key=p_feature_key
    union all
    select parent.*,child.visited||parent.feature_key,parent.feature_key=any(child.visited)
    from lineage child join private.beta_features parent
      on parent.feature_key in (child.parent_feature_key,child.secondary_parent_feature_key)
    where not child.cycle
  )
  select coalesce(bool_and(not f.cycle and f.available and f.mode='commercial'
    and (not f.requires_plans_switch or private.plan_measurement_enabled())
    and (f.base_access or coalesce(e.enabled,false))),false)
  from lineage f
  left join public.feature_entitlements e on e.tier_id=p_tier_id and e.feature_key=f.feature_key
  where exists(select from public.subscription_tiers where id=p_tier_id and is_active);
$$;

create function private.commercial_override_at(p_access private.beta_organization_access,p_mode text,p_at timestamptz)
returns table(effect text,starts_at timestamptz,expires_at timestamptz,actor_user_id uuid,reason text)
language sql stable set search_path='' as $$
  select candidate.effect,candidate.starts_at,candidate.expires_at,candidate.actor_user_id,candidate.reason
  from jsonb_array_elements(jsonb_build_array(to_jsonb(p_access)-'preceding_access')||p_access.preceding_access)
    with ordinality state(item,position)
  cross join lateral jsonb_to_record(state.item)
    candidate(effect text,starts_at timestamptz,expires_at timestamptz,actor_user_id uuid,reason text,legacy_beta_only boolean)
  where p_access.revoked_at is null and (p_mode is null or not candidate.legacy_beta_only or p_mode='beta')
    and candidate.starts_at<=p_at and (candidate.expires_at is null or p_at<candidate.expires_at)
  order by state.position limit 1;
$$;

create function private.commercial_direct_feature(
  p_organization_id uuid,p_tier_id uuid,p_tier text,p_feature private.beta_features,p_at timestamptz
) returns jsonb language sql stable set search_path='' as $$
  with effective_override as (
    select candidate.*
    from private.beta_organization_access a
    cross join lateral private.commercial_override_at(a,p_feature.mode,p_at) candidate
    where a.organization_id=p_organization_id and a.feature_key=p_feature.feature_key
  ), applicable_campaigns as (
    select c.id,c.action,c.starts_at,c.expires_at,c.actor_user_id,c.reason
    from private.commercial_campaigns c
    where p_feature.editable and c.revoked_at is null and c.starts_at<=p_at
      and (c.expires_at is null or p_at<c.expires_at)
      and private.commercial_campaign_targets(c,p_organization_id,p_tier)
      and (
        (c.action in ('allow','deny') and c.feature_keys @> array[p_feature.feature_key])
        or (c.action='upgrade' and array_position(array['starter','business','pro'],c.upgrade_tier)
          > array_position(array['starter','business','pro'],p_tier)
          and exists(select from public.subscription_tiers t
            where t.name=c.upgrade_tier and private.commercial_tier_feature_enabled(t.id,p_feature.feature_key)))
      )
  ), candidates(priority,source,enabled,starts_at,expires_at,actor_user_id,reason,campaign_id) as (
    select 1,'individual_deny',false,a.starts_at,a.expires_at,a.actor_user_id,a.reason,null::uuid
      from effective_override a where a.effect='deny'
    union all
    select 2,'individual_allow',true,a.starts_at,a.expires_at,a.actor_user_id,a.reason,null::uuid
      from effective_override a where a.effect='allow'
    union all
    select case c.action when 'deny' then 3 else 4 end,
      case c.action when 'deny' then 'campaign_deny' else 'campaign_allow' end,
      c.action<>'deny',c.starts_at,c.expires_at,c.actor_user_id,c.reason,c.id from applicable_campaigns c
    union all
    select 5,'grandfathered',true,g.starts_at,null,g.actor_user_id,g.reason,null
      from private.commercial_acquired_rights g
      where g.organization_id=p_organization_id and g.tier_id=p_tier_id and g.feature_key=p_feature.feature_key
        and p_feature.mode='commercial' and g.starts_at<=p_at
    union all
    select 6,'plan',true,null,null,null,null,null
    where (p_feature.mode='commercial' and (p_feature.base_access or exists(select from public.feature_entitlements e
      where e.tier_id=p_tier_id and e.feature_key=p_feature.feature_key and e.enabled)))
      or (p_feature.feature_key in ('plan_local_ocr','plan_auto_takeoff') and exists(
        select from private.beta_features where feature_key='plans_metres' and mode='beta'))
    union all
    select 7,'excluded',false,null,null,null,null,null
  )
  select case
    when not p_feature.available then jsonb_build_object('enabled',false,'source','unavailable')
    when p_feature.mode='closed' or (p_feature.requires_plans_switch and not private.plan_measurement_enabled())
      then jsonb_build_object('enabled',false,'source','global_stop')
    else (select jsonb_build_object('enabled',c.enabled,'source',c.source,'starts_at',c.starts_at,
      'expires_at',c.expires_at,'actor_user_id',c.actor_user_id,'reason',c.reason,
      'campaign_ids',coalesce((select jsonb_agg(a.id order by a.id) from applicable_campaigns a),'[]'::jsonb))
      from candidates c order by c.priority,c.expires_at desc nulls first,c.starts_at,c.campaign_id limit 1)
  end;
$$;

create function private.commercial_feature_decision(p_organization_id uuid,p_feature_key text,p_at timestamptz)
returns jsonb language sql stable set search_path='' as $$
  with recursive tier as materialized (
    select t.id,t.name from public.subscription_tiers t
    where t.id=private.organization_tier_id(p_organization_id) and t.is_active
  ), lineage as (
    select f as feature,0 as depth,array[f.feature_key] as visited,false as cycle
    from private.beta_features f where f.feature_key=p_feature_key
    union all
    select parent,child.depth+1,child.visited||parent.feature_key,parent.feature_key=any(child.visited)
    from lineage child join private.beta_features parent
      on parent.feature_key in ((child.feature).parent_feature_key,(child.feature).secondary_parent_feature_key)
    where not child.cycle
  ), decisions as materialized (
    select l.depth,l.cycle,private.commercial_direct_feature(p_organization_id,t.id,t.name,l.feature,p_at) as decision
    from lineage l left join tier t on true
    where exists(select from public.organizations where id=p_organization_id) and p_at is not null
  )
  select coalesce((select case
    when (leaf.decision->>'source') in ('unavailable','global_stop') then leaf.decision
    when exists(select from decisions d where d.depth>0 and (d.cycle or not (d.decision->>'enabled')::boolean))
      then jsonb_build_object('enabled',false,'source','dependency')
    when (leaf.decision->>'enabled')::boolean then leaf.decision||jsonb_build_object(
      'starts_at',(select max((d.decision->>'starts_at')::timestamptz) from decisions d),
      'expires_at',(select min((d.decision->>'expires_at')::timestamptz) from decisions d))
    else leaf.decision end from decisions leaf where leaf.depth=0),
    jsonb_build_object('enabled',false,'source','unavailable'));
$$;

create or replace function private.organization_feature_enabled(p_organization_id uuid,p_feature_key text)
returns boolean language sql stable set search_path='' as $$
  select (private.commercial_feature_decision(p_organization_id,p_feature_key,statement_timestamp())->>'enabled')::boolean;
$$;

create function private.commercial_quota_bonus(p_organization_id uuid,p_quota_key text,p_at timestamptz)
returns integer language sql stable set search_path='' as $$
  select least(25,coalesce(sum(c.quota_bonus),0))::integer
  from private.commercial_campaigns c
  join public.organizations o on o.id=p_organization_id
  left join public.subscription_tiers t on t.id=private.organization_tier_id(o.id) and t.is_active
  where c.action='quota_bonus' and c.quota_key=p_quota_key and c.revoked_at is null
    and c.starts_at<=p_at and (c.expires_at is null or p_at<c.expires_at)
    and private.commercial_campaign_targets(c,o.id,t.name);
$$;

-- Serialize the scan receipt with today's rights, including a revoke while it waits.
create or replace function private.lock_plan_scan_access(p_organization_id uuid)
returns boolean language plpgsql set search_path='' as $$
begin
  perform 1 from private.commercial_access_revision where id=true for share;
  perform 1 from private.plan_measurement_settings where id=true for share;
  return (private.commercial_feature_decision(p_organization_id,'plans_metres',clock_timestamp())->>'enabled')::boolean;
end;
$$;

revoke all on function private.commercial_campaign_targets(private.commercial_campaigns,uuid,text),
  private.commercial_tier_feature_enabled(uuid,text),
  private.commercial_override_at(private.beta_organization_access,text,timestamptz),
  private.commercial_direct_feature(uuid,uuid,text,private.beta_features,timestamptz),
  private.commercial_feature_decision(uuid,text,timestamptz),
  private.commercial_quota_bonus(uuid,text,timestamptz),private.lock_plan_scan_access(uuid)
  from public,anon,authenticated,service_role;
revoke all on function private.bump_commercial_access_revision() from public,anon,authenticated,service_role;

-- Take the same lock before legacy writes, subscription changes and global stops.
do $$
declare relation_name regclass;
begin
  foreach relation_name in array array['private.beta_features','private.beta_organization_access',
    'private.commercial_campaigns','private.commercial_acquired_rights','private.plan_measurement_settings',
    'public.feature_entitlements','public.subscription_tiers','public.user_subscriptions','public.organizations']::regclass[]
  loop
    execute format('create trigger commercial_access_revision before insert or update or delete on %s for each statement execute function private.bump_commercial_access_revision()',relation_name);
  end loop;
end;
$$;

create or replace function private.has_entitlement(p_organization_id uuid,p_feature_key text)
returns boolean language sql stable security definer set search_path='' as $$
  select case when current_setting('role',true)='authenticated' and not private.is_org_member(p_organization_id) then false
    when p_feature_key in ('auto_classification','advanced_ai','job_profitability')
    then exists(select from public.feature_entitlements e join public.subscription_tiers t on t.id=e.tier_id and t.is_active
      where e.feature_key=p_feature_key and e.tier_id=private.organization_tier_id(p_organization_id) and e.enabled
        and exists(select from public.organizations where id=p_organization_id))
    else private.organization_feature_enabled(p_organization_id,p_feature_key) end;
$$;

create or replace function public.get_organization_entitlements(p_organization_id uuid)
returns table(tier text,feature_key text,enabled boolean,limits jsonb)
language sql stable security definer set search_path='' as $$
  with effective_tier as (
    select t.id,t.name from public.subscription_tiers t
    where t.id=private.organization_tier_id(p_organization_id) and t.is_active
      and private.is_org_member(p_organization_id)
  )
  select t.name,keys.key,
    private.has_entitlement(p_organization_id,keys.key),
    coalesce(e.limits,'{}'::jsonb)
  from effective_tier t
  cross join lateral (
    select raw.feature_key as key from public.feature_entitlements raw where raw.tier_id=t.id
    union select catalog.feature_key from private.beta_features catalog where catalog.editable
  ) keys
  left join public.feature_entitlements e on e.tier_id=t.id and e.feature_key=keys.key
  order by keys.key;
$$;

create function public.get_my_commercial_access()
returns jsonb language sql stable security definer set search_path='' set timezone='UTC' as $$
  with organization as materialized (
    select o.id,o.name from public.organization_members m join public.organizations o on o.id=m.organization_id
    where m.user_id=auth.uid()
    order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end,m.created_at,o.id
    limit 1
  ), current_tier as materialized (
    select t.id,t.name from organization o join public.subscription_tiers t
      on t.id=private.organization_tier_id(o.id) and t.is_active
  ), quota as (
    select private.commercial_quota_bonus(o.id,'ai_estimate_generations',statement_timestamp()) as bonus,
      (select min(c.expires_at) from private.commercial_campaigns c
        where c.quota_key='ai_estimate_generations' and c.revoked_at is null and c.starts_at<=statement_timestamp()
          and (c.expires_at is null or statement_timestamp()<c.expires_at)
          and private.commercial_campaign_targets(c,o.id,t.name)) as expires_at
    from organization o left join current_tier t on true
  )
  select coalesce((select jsonb_build_object('organization_id',o.id,'organization_name',o.name,'tier',t.name,
    'features',(select coalesce(jsonb_agg(jsonb_build_object(
      'feature_key',f.feature_key,'name',f.name,'description',f.description,'category',f.category,'terms',f.terms,
      'enabled',(d.decision->>'enabled')::boolean,'source',d.decision->>'source',
      'starts_at',d.decision->'starts_at','expires_at',d.decision->'expires_at',
      'standard_enabled',private.commercial_tier_feature_enabled(t.id,f.feature_key),
      'higher_tiers',(select coalesce(jsonb_agg(h.name order by array_position(array['starter','business','pro'],h.name)),'[]'::jsonb)
        from public.subscription_tiers h where h.is_active
          and array_position(array['starter','business','pro'],h.name)>array_position(array['starter','business','pro'],t.name)
          and private.commercial_tier_feature_enabled(h.id,f.feature_key))
    ) order by f.category,f.name),'[]'::jsonb)
      from private.beta_features f
      cross join lateral (select private.commercial_feature_decision(o.id,f.feature_key,statement_timestamp()) as decision offset 0) d
      where f.available and (f.editable or f.base_access or f.feature_key in ('cost_engine_basic','plan_local_ocr','plan_auto_takeoff'))),
    'quota_bonuses',(select coalesce(jsonb_agg(jsonb_build_object('key','ai_estimate_generations',
      'label','Générations de devis IA par mois','bonus',q.bonus,'expires_at',q.expires_at)),'[]'::jsonb) from quota q where q.bonus>0))
    from organization o left join current_tier t on true),
    jsonb_build_object('organization_id',null,'organization_name',null,'tier',null,'features','[]'::jsonb,'quota_bonuses','[]'::jsonb));
$$;

create function public.get_commercial_offers()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_object_agg(names.name,(select coalesce(jsonb_agg(f.name order by f.category,f.name),'[]'::jsonb)
    from private.beta_features f
    where (f.editable or f.base_access or f.feature_key='cost_engine_basic')
      and private.commercial_tier_feature_enabled(t.id,f.feature_key)))
  from (values ('starter'),('business'),('pro')) names(name)
  left join public.subscription_tiers t on t.name=names.name and t.is_active;
$$;

create function public.get_commercial_organization_admin(p_organization_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' set timezone='UTC' as $$
declare result jsonb;
begin
  perform private.assert_beta_access_admin();
  select jsonb_build_object('organization_id',o.id,'tier',t.name,'rights',(
    select coalesce(jsonb_agg(d.decision||jsonb_build_object(
      'feature_key',f.feature_key,'standard_enabled',f.base_access or coalesce(e.enabled,false),
      'override',case when a.feature_key is null then null else to_jsonb(a) end,
      'campaign_ids',coalesce(d.decision->'campaign_ids','[]'::jsonb)) order by f.category,f.name),'[]'::jsonb)
    from private.beta_features f
    left join public.feature_entitlements e on e.tier_id=t.id and e.feature_key=f.feature_key
    left join private.beta_organization_access a on a.organization_id=o.id and a.feature_key=f.feature_key
    cross join lateral (select private.commercial_feature_decision(o.id,f.feature_key,statement_timestamp()) as decision offset 0) d
  )) into result
  from public.organizations o left join public.subscription_tiers t on t.id=private.organization_tier_id(o.id) and t.is_active
  where o.id=p_organization_id;
  if result is null then raise exception 'Unknown organization' using errcode='22023'; end if;
  return result;
end;
$$;

create function public.list_commercial_access_admin()
returns jsonb language plpgsql stable security definer set search_path='' set timezone='UTC' as $$
begin
  perform private.assert_beta_access_admin();
  return (
    with organizations as materialized (
      select o.id as organization_id,o.name,t.name as tier
      from public.organizations o left join public.subscription_tiers t on t.id=private.organization_tier_id(o.id) and t.is_active
    ), active_overrides as (
      select period.expires_at from private.beta_organization_access a
      cross join lateral private.commercial_override_at(a,null,statement_timestamp()) period
    ), active_campaigns as (
      select * from private.commercial_campaigns where revoked_at is null and starts_at<=statement_timestamp()
        and (expires_at is null or statement_timestamp()<expires_at)
    )
    select jsonb_build_object(
      'plans_globally_enabled',private.plan_measurement_enabled(),
      'offers',public.get_commercial_offers(),
      'features',(select jsonb_agg((to_jsonb(f)-'base_access'-'requires_plans_switch')||jsonb_build_object(
        'dependency_keys',array_remove(array[f.parent_feature_key,f.secondary_parent_feature_key],null)) order by f.category,f.name)
        from private.beta_features f),
      'tiers',(select coalesce(jsonb_agg(jsonb_build_object('name',t.name,'display_name',t.display_name)
        order by array_position(array['starter','business','pro'],t.name)),'[]'::jsonb)
        from public.subscription_tiers t where t.is_active and t.name in ('starter','business','pro')),
      'matrix',(select coalesce(jsonb_agg(jsonb_build_object('feature_key',f.feature_key,'tier',t.name,
        'enabled',f.base_access or coalesce(e.enabled,false),'limits',coalesce(e.limits,'{}'::jsonb))
        order by f.feature_key,t.name),'[]'::jsonb)
        from private.beta_features f cross join public.subscription_tiers t
        left join public.feature_entitlements e on e.feature_key=f.feature_key and e.tier_id=t.id
        where t.is_active and t.name in ('starter','business','pro')),
      'organizations',(select coalesce(jsonb_agg(to_jsonb(o) order by o.name,o.organization_id),'[]'::jsonb) from organizations o),
      'campaigns',(select coalesce(jsonb_agg(to_jsonb(c)-'snapshot_organization_ids' order by c.updated_at desc,c.id),'[]'::jsonb)
        from private.commercial_campaigns c),
      'audit',(select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc,a.id desc),'[]'::jsonb)
        from (select * from private.beta_access_audit order by created_at desc,id desc limit 100) a),
      'supported_quotas',jsonb_build_array(jsonb_build_object('key','ai_estimate_generations',
        'label','Générations de devis IA par mois','max_bonus',25)),
      'stats',jsonb_build_object('tier_counts',jsonb_build_object(
        'starter',(select count(*) from organizations where tier='starter'),
        'business',(select count(*) from organizations where tier='business'),
        'pro',(select count(*) from organizations where tier='pro')),
        'active_overrides',(select count(*) from active_overrides),
        'permanent_overrides',(select count(*) from active_overrides where expires_at is null),
        'expiring_overrides',(select count(*) from active_overrides where expires_at<=statement_timestamp()+interval '7 days'),
        'active_campaigns',(select count(*) from active_campaigns),
        'permanent_campaigns',(select count(*) from active_campaigns where expires_at is null),
        'expiring_campaigns',(select count(*) from active_campaigns where expires_at<=statement_timestamp()+interval '7 days'))
    )
  );
end;
$$;

revoke all on function public.get_my_commercial_access(),public.get_commercial_offers(),
  public.get_commercial_organization_admin(uuid),public.list_commercial_access_admin()
  from public,anon,authenticated,service_role;
grant execute on function public.get_my_commercial_access(),public.get_commercial_organization_admin(uuid),
  public.list_commercial_access_admin() to authenticated;
grant execute on function public.get_commercial_offers() to anon,authenticated;

alter table private.commercial_access_revision add column confirmation_key uuid not null default gen_random_uuid();

create function private.commercial_target_organizations(p_organization_ids uuid[],p_tiers text[])
returns uuid[] language sql stable set search_path='' as $$
  select coalesce(array_agg(o.id order by o.id),array[]::uuid[])
  from public.organizations o
  left join public.subscription_tiers t on t.id=private.organization_tier_id(o.id) and t.is_active
  where o.id=any(p_organization_ids) or t.name=any(p_tiers);
$$;

create function private.commercial_prepare_change(p_change jsonb,p_at timestamptz)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  operation text := p_change->>'type';
  selected_features text[] := array[]::text[];
  selected_organizations uuid[] := array[]::uuid[];
  selected_tiers text[] := array[]::text[];
  affected_organizations uuid[];
  snapshot_organizations uuid[] := array[]::uuid[];
  previous_scope uuid[] := array[]::uuid[];
  scheduled_upgrades jsonb := '[]'::jsonb;
  scheduled_upgrade_organization_count bigint := 0;
  previous_campaign private.commercial_campaigns%rowtype;
  campaign_id uuid;
  begins_at timestamptz;
  ends_at timestamptz;
  action text;
begin
  if jsonb_typeof(p_change) is distinct from 'object' or operation is null then
    raise exception 'Invalid commercial change' using errcode='22023';
  end if;

  if operation in ('override','campaign') then
    begins_at := nullif(p_change->>'starts_at','')::timestamptz;
    ends_at := nullif(p_change->>'expires_at','')::timestamptz;
    if p_change ? 'feature_keys' and jsonb_typeof(p_change->'feature_keys') is distinct from 'array' then
      raise exception 'Invalid feature list' using errcode='22023';
    end if;
    select coalesce(array_agg(distinct key order by key),array[]::text[]) into selected_features
      from jsonb_array_elements_text(p_change->'feature_keys') key;
  end if;

  case operation
    when 'matrix' then
      if jsonb_typeof(p_change->'entries') is distinct from 'array'
        or jsonb_typeof(p_change->'grandfather') is distinct from 'boolean' then
        raise exception 'Invalid commercial matrix' using errcode='22023';
      end if;
      if jsonb_array_length(p_change->'entries') not between 1 and 150 or exists(
        select from jsonb_array_elements(p_change->'entries') entry
        left join private.beta_features f on f.feature_key=entry->>'feature_key' and f.editable and f.available
        left join public.subscription_tiers t on t.name=entry->>'tier' and t.is_active and t.name in ('starter','business','pro')
        where f.feature_key is null or t.id is null or jsonb_typeof(entry->'enabled') is distinct from 'boolean'
      ) or exists(select from jsonb_array_elements(p_change->'entries') entry
        group by entry->>'feature_key',entry->>'tier' having count(*)>1) then
        raise exception 'Invalid or locked matrix entry' using errcode='22023';
      end if;
      select array_agg(distinct entry->>'tier') into selected_tiers from jsonb_array_elements(p_change->'entries') entry;
      with upgrade_campaigns as materialized (
        select c.* from private.commercial_campaigns c
        where c.action='upgrade' and c.revoked_at is null and (c.expires_at is null or p_at<c.expires_at)
          and exists(select from jsonb_array_elements(p_change->'entries') item
            join public.subscription_tiers donor on donor.name=item->>'tier' and donor.name=c.upgrade_tier
            left join public.feature_entitlements e on e.tier_id=donor.id and e.feature_key=item->>'feature_key'
            where coalesce(e.enabled,false)<>(item->>'enabled')::boolean)
      ), upgrade_targets as materialized (
        select c.id as campaign_id,o.id as organization_id,c.starts_at
        from upgrade_campaigns c cross join public.organizations o
        join public.subscription_tiers current_offer on current_offer.id=private.organization_tier_id(o.id) and current_offer.is_active
        where array_position(array['starter','business','pro'],c.upgrade_tier)
            > array_position(array['starter','business','pro'],current_offer.name)
          and private.commercial_campaign_targets(c,o.id,current_offer.name)
      )
      select (select coalesce(array_agg(distinct organization_id),array[]::uuid[]) from upgrade_targets),
        (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'starts_at',c.starts_at,
          'organization_count',(select count(*) from upgrade_targets target where target.campaign_id=c.id))
          order by c.starts_at,c.id),'[]'::jsonb)
          from upgrade_campaigns c where c.starts_at>p_at),
        (select count(distinct organization_id) from upgrade_targets where starts_at>p_at)
      into previous_scope,scheduled_upgrades,scheduled_upgrade_organization_count;
    when 'mode' then
      if coalesce(p_change->>'mode','') not in ('closed','beta','commercial') or not exists(
        select from private.beta_features f where f.feature_key=p_change->>'feature_key' and f.editable and f.available
      ) then raise exception 'Feature mode unavailable' using errcode='22023'; end if;
      selected_tiers := array['starter','business','pro'];
      select coalesce(array_agg(id order by id),array[]::uuid[]) into affected_organizations from public.organizations;
    when 'override' then
      action := p_change->>'effect';
      if coalesce(action,'') not in ('allow','deny','reset') or cardinality(selected_features)=0 then
        raise exception 'Invalid organization override' using errcode='22023';
      end if;
      selected_organizations := array[(p_change->>'organization_id')::uuid];
      if action='reset' and (begins_at is not null or ends_at is not null) then
        raise exception 'Reset has no validity period' using errcode='22023';
      end if;
    when 'campaign' then
      action := p_change->>'action';
      campaign_id := (p_change->>'id')::uuid;
      if campaign_id is not null then
        select * into previous_campaign from private.commercial_campaigns where id=campaign_id;
        if not found or previous_campaign.revoked_at is not null then
          raise exception 'Unknown or revoked campaign' using errcode='22023';
        end if;
        begins_at := coalesce(begins_at,previous_campaign.starts_at);
      end if;
      if coalesce(action,'') not in ('allow','deny','upgrade','quota_bonus')
        or coalesce(p_change->>'target_mode','') not in ('snapshot','dynamic')
        or length(btrim(coalesce(p_change->>'name',''))) not between 1 and 120
        or (p_change ? 'organization_ids' and jsonb_typeof(p_change->'organization_ids') is distinct from 'array')
        or (p_change ? 'tiers' and jsonb_typeof(p_change->'tiers') is distinct from 'array') then
        raise exception 'Invalid commercial campaign' using errcode='22023';
      end if;
      if ((action in ('allow','deny'))<>(cardinality(selected_features)>0))
        or ((action='upgrade')<>(p_change->>'upgrade_tier' is not null))
        or ((action='quota_bonus')<>(p_change->>'quota_key' is not null))
        or ((action='quota_bonus')<>(p_change->>'quota_bonus' is not null))
        or (action='upgrade' and (p_change->>'upgrade_tier' not in ('business','pro') or not exists(
          select from public.subscription_tiers where name=p_change->>'upgrade_tier' and is_active)))
        or (action='quota_bonus' and (p_change->>'quota_key'<>'ai_estimate_generations'
           or (p_change->>'quota_bonus')::integer not between 1 and 25)) then
        raise exception 'Invalid campaign effect' using errcode='22023';
      end if;
      select coalesce(array_agg(distinct id::uuid order by id::uuid),array[]::uuid[]) into selected_organizations
        from jsonb_array_elements_text(p_change->'organization_ids') id;
      select coalesce(array_agg(distinct name order by name),array[]::text[]) into selected_tiers
        from jsonb_array_elements_text(p_change->'tiers') name;
      if cardinality(selected_organizations)=0 and cardinality(selected_tiers)=0 then
        raise exception 'Campaign requires a target' using errcode='22023';
      end if;
    when 'campaign_revoke' then
      campaign_id := (p_change->>'id')::uuid;
      select * into previous_campaign from private.commercial_campaigns where id=campaign_id;
      if not found or previous_campaign.revoked_at is not null then
        raise exception 'Unknown or revoked campaign' using errcode='22023';
      end if;
      begins_at := previous_campaign.starts_at;
    else raise exception 'Unknown commercial change' using errcode='22023';
  end case;

  if (begins_at is not null and not isfinite(begins_at))
    or (ends_at is not null and (not isfinite(ends_at) or ends_at<=greatest(coalesce(begins_at,p_at),p_at))) then
    raise exception 'Invalid commercial validity period' using errcode='22023';
  end if;
  if cardinality(selected_organizations)>500 or exists(select from unnest(selected_organizations) ids(target_id)
      where not exists(select from public.organizations o where o.id=ids.target_id)) then
    raise exception 'Invalid target organizations' using errcode='22023';
  end if;
  if exists(select from unnest(selected_tiers) name where name is null or name not in ('starter','business','pro')) then
    raise exception 'Invalid target tier' using errcode='22023';
  end if;
  if exists(select from unnest(selected_features) key where not exists(select from private.beta_features f
    where f.feature_key=key and f.editable and f.available)) then
    raise exception 'Invalid or locked feature' using errcode='22023';
  end if;

  if previous_campaign.id is not null then
    previous_scope := case previous_campaign.target_mode when 'snapshot' then previous_campaign.snapshot_organization_ids
      else private.commercial_target_organizations(previous_campaign.organization_ids,previous_campaign.tiers) end;
  end if;
  if affected_organizations is null then
    affected_organizations := private.commercial_target_organizations(selected_organizations,selected_tiers);
  end if;
  if operation='campaign' and p_change->>'target_mode'='snapshot' then
    snapshot_organizations := case
      when previous_campaign.target_mode='snapshot' and selected_organizations=previous_campaign.organization_ids
        and selected_tiers=previous_campaign.tiers then previous_campaign.snapshot_organization_ids
      else affected_organizations end;
    affected_organizations := snapshot_organizations;
  end if;
  select coalesce(array_agg(distinct ids.target_id order by ids.target_id),array[]::uuid[]) into affected_organizations
    from unnest(affected_organizations||previous_scope) ids(target_id)
    where exists(select from public.organizations o where o.id=ids.target_id);

  return jsonb_build_object('features',selected_features,'organizations',selected_organizations,'tiers',selected_tiers,
    'scope',affected_organizations,'snapshot',snapshot_organizations,'starts_at',coalesce(begins_at,p_at),'expires_at',ends_at,
    'evaluate_at',greatest(coalesce(begins_at,p_at),p_at),'scheduled_upgrade_campaigns',scheduled_upgrades,
    'scheduled_upgrade_organization_count',scheduled_upgrade_organization_count);
exception
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
    raise exception 'Invalid commercial change values' using errcode='22023';
end;
$$;

create function private.commercial_mutate(
  p_change jsonb,p_prepared jsonb,p_actor uuid,p_reason text,p_at timestamptz,p_audit boolean
) returns jsonb language plpgsql set search_path='' as $$
declare
  operation text := p_change->>'type';
  entry jsonb;
  key text;
  target_tier_id uuid;
  requested_enabled boolean;
  target_id uuid;
  change_starts_at timestamptz := (p_prepared->>'starts_at')::timestamptz;
  change_expires_at timestamptz := (p_prepared->>'expires_at')::timestamptz;
  prior_state jsonb;
  next_state jsonb;
  retained_access jsonb;
  audit_action text;
  changed_rows integer := 0;
  campaign_id uuid := coalesce((p_change->>'id')::uuid,gen_random_uuid());
begin
  if operation='matrix' then
    for entry in select value from jsonb_array_elements(p_change->'entries') loop
      key := entry->>'feature_key';
      requested_enabled := (entry->>'enabled')::boolean;
      select t.id into strict target_tier_id from public.subscription_tiers t where t.name=entry->>'tier';
      select to_jsonb(e) into prior_state from public.feature_entitlements e
        where e.tier_id=target_tier_id and e.feature_key=key;
      if coalesce((prior_state->>'enabled')::boolean,false)=requested_enabled then continue; end if;

      if requested_enabled or not (p_change->>'grandfather')::boolean then
        delete from private.commercial_acquired_rights g where g.tier_id=target_tier_id and g.feature_key=key;
      else
        insert into private.commercial_acquired_rights(organization_id,tier_id,feature_key,starts_at,actor_user_id,reason)
        select o.id,target_tier_id,key,p_at,p_actor,p_reason from public.organizations o
        where private.organization_tier_id(o.id)=target_tier_id
        on conflict on constraint commercial_acquired_rights_pkey do nothing;
      end if;

      insert into public.feature_entitlements as entitlement(tier_id,feature_key,enabled)
        values(target_tier_id,key,requested_enabled)
        on conflict on constraint feature_entitlements_tier_id_feature_key_key do update set enabled=excluded.enabled,updated_at=p_at
        returning to_jsonb(entitlement) into next_state;
      if p_audit then
        insert into private.beta_access_audit(feature_key,action,actor_user_id,reason,previous_state,new_state)
          values(key,'tier_entitlement_changed',p_actor,p_reason,prior_state,
            next_state||jsonb_build_object('tier',entry->>'tier','grandfathered',(p_change->>'grandfather')::boolean));
      end if;
      changed_rows := changed_rows+1;
    end loop;
  elsif operation='mode' then
    key := p_change->>'feature_key';
    select jsonb_build_object('mode',f.mode) into prior_state from private.beta_features f where f.feature_key=key;
    if prior_state->>'mode'<>p_change->>'mode' then
      update private.beta_features f set mode=p_change->>'mode' where f.feature_key=key
        returning jsonb_build_object('mode',f.mode) into next_state;
      if p_audit then
        insert into private.beta_access_audit(feature_key,action,actor_user_id,reason,previous_state,new_state)
          values(key,'feature_mode_changed',p_actor,p_reason,prior_state,next_state);
      end if;
      changed_rows := 1;
    end if;
  elsif operation='override' then
    target_id := (p_change->>'organization_id')::uuid;
    audit_action := case p_change->>'effect' when 'allow' then 'access_granted'
      when 'deny' then 'access_denied' else 'access_reset' end;
    for key in select value from jsonb_array_elements_text(p_prepared->'features') loop
      select to_jsonb(a) into prior_state from private.beta_organization_access a
        where a.feature_key=key and a.organization_id=target_id;
      if p_change->>'effect'='reset' then
        if prior_state is null or prior_state->>'revoked_at' is not null then continue; end if;
        update private.beta_organization_access a set revoked_at=p_at
        where a.feature_key=key and a.organization_id=target_id returning to_jsonb(a) into next_state;
      else
        retained_access := '[]'::jsonb;
        -- An override limited in time only masks still-valid preceding decisions.
        if prior_state is not null and prior_state->>'revoked_at' is null
          and (change_starts_at>p_at or change_expires_at is not null) then
          select coalesce(jsonb_agg(history.item order by history.position),'[]'::jsonb) into retained_access
          from jsonb_array_elements(jsonb_build_array(prior_state-'preceding_access')||(prior_state->'preceding_access'))
            with ordinality history(item,position)
          cross join lateral jsonb_to_record(history.item) period(starts_at timestamptz,expires_at timestamptz)
          where (period.expires_at is null or period.expires_at>p_at)
            and ((change_starts_at>p_at and period.starts_at<change_starts_at)
              or (change_expires_at is not null and (period.expires_at is null or period.expires_at>change_expires_at)));
        end if;
        insert into private.beta_organization_access as access(feature_key,organization_id,starts_at,expires_at,
          effect,legacy_beta_only,actor_user_id,reason,preceding_access)
        values(key,target_id,change_starts_at,change_expires_at,p_change->>'effect',false,p_actor,p_reason,retained_access)
        on conflict(feature_key,organization_id) do update set
          starts_at=excluded.starts_at,expires_at=excluded.expires_at,effect=excluded.effect,
          legacy_beta_only=false,actor_user_id=excluded.actor_user_id,reason=excluded.reason,revoked_at=null,
          preceding_access=excluded.preceding_access
        returning to_jsonb(access) into next_state;
      end if;
      if p_audit then
        insert into private.beta_access_audit(feature_key,organization_id,action,actor_user_id,reason,previous_state,new_state)
          values(key,target_id,audit_action,p_actor,p_reason,prior_state,next_state);
      end if;
      changed_rows := changed_rows+1;
    end loop;
  else
    select to_jsonb(c) into prior_state from private.commercial_campaigns c where c.id=campaign_id;
    if operation='campaign_revoke' then
      update private.commercial_campaigns c set revoked_at=p_at,actor_user_id=p_actor,reason=p_reason,updated_at=p_at
        where c.id=campaign_id returning to_jsonb(c) into next_state;
      audit_action := 'campaign_revoked';
    else
      insert into private.commercial_campaigns as campaign(id,name,action,feature_keys,organization_ids,tiers,target_mode,
        snapshot_organization_ids,upgrade_tier,quota_key,quota_bonus,starts_at,expires_at,actor_user_id,reason,updated_at)
      values(campaign_id,btrim(p_change->>'name'),p_change->>'action',
        array(select jsonb_array_elements_text(p_prepared->'features')),
        array(select jsonb_array_elements_text(p_prepared->'organizations')::uuid),
        array(select jsonb_array_elements_text(p_prepared->'tiers')),p_change->>'target_mode',
        array(select jsonb_array_elements_text(p_prepared->'snapshot')::uuid),
        p_change->>'upgrade_tier',p_change->>'quota_key',(p_change->>'quota_bonus')::integer,
        change_starts_at,change_expires_at,p_actor,p_reason,p_at)
      on conflict(id) do update set name=excluded.name,action=excluded.action,feature_keys=excluded.feature_keys,
        organization_ids=excluded.organization_ids,tiers=excluded.tiers,target_mode=excluded.target_mode,
        snapshot_organization_ids=excluded.snapshot_organization_ids,upgrade_tier=excluded.upgrade_tier,
        quota_key=excluded.quota_key,quota_bonus=excluded.quota_bonus,starts_at=excluded.starts_at,
        expires_at=excluded.expires_at,actor_user_id=excluded.actor_user_id,reason=excluded.reason,updated_at=excluded.updated_at
      returning to_jsonb(campaign) into next_state;
      audit_action := case when prior_state is null then 'campaign_created' else 'campaign_updated' end;
    end if;
    if p_audit then
      insert into private.beta_access_audit(action,actor_user_id,reason,previous_state,new_state)
        values(audit_action,p_actor,p_reason,prior_state,next_state);
    end if;
    changed_rows := 1;
  end if;
  return jsonb_build_object('changed_rows',changed_rows,'campaign_id',case
    when operation in ('campaign','campaign_revoke') then campaign_id else null end);
end;
$$;

create function private.commercial_impact_state(p_scope uuid[],p_at timestamptz)
returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_object_agg(o.id::text,jsonb_build_object(
    'features',(select coalesce(jsonb_agg(f.feature_key order by f.feature_key),'[]'::jsonb) from private.beta_features f
      where f.editable and (private.commercial_feature_decision(o.id,f.feature_key,p_at)->>'enabled')::boolean),
    'quota_bonus',private.commercial_quota_bonus(o.id,'ai_estimate_generations',p_at))),'{}'::jsonb)
  from public.organizations o where o.id=any(p_scope);
$$;

-- Preview runs the same policy write in a reversible subtransaction. The shared
-- revision excludes changing inputs between preview calculation and apply.
create function private.commercial_run_change(p_change jsonb,p_token text,p_reason text,p_preview boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
  actor uuid := private.assert_beta_access_admin();
  at_time timestamptz;
  evaluation_time timestamptz;
  current_revision bigint;
  confirmation_key uuid;
  prepared jsonb;
  scope uuid[];
  before_state jsonb;
  after_state jsonb;
  preview_token text;
  impact jsonb;
  reason text := btrim(p_reason);
begin
  if not p_preview and (p_token is null or reason is null or length(reason) not between 1 and 500) then
    raise exception 'Confirmation and reason required' using errcode='22023';
  end if;
  select r.revision,r.confirmation_key into strict current_revision,confirmation_key
    from private.commercial_access_revision r where r.id=true for update;
  at_time := clock_timestamp();
  prepared := private.commercial_prepare_change(p_change,at_time);
  scope := array(select jsonb_array_elements_text(prepared->'scope')::uuid);
  evaluation_time := (prepared->>'evaluate_at')::timestamptz;
  before_state := private.commercial_impact_state(scope,evaluation_time);

  begin
    perform private.commercial_mutate(p_change,prepared,actor,'Aperçu',at_time,false);
    after_state := private.commercial_impact_state(scope,evaluation_time);
    raise exception 'Rollback commercial preview' using errcode='P3370';
  exception when sqlstate 'P3370' then
    null;
  end;

  preview_token := encode(sha256(convert_to(jsonb_build_array(actor,current_revision,p_change,scope,
    before_state,after_state,prepared->'scheduled_upgrade_campaigns',confirmation_key)::text,'UTF8')),'hex');
  if not p_preview and p_token<>preview_token then
    raise exception 'Commercial preview expired or changed' using errcode='40001';
  end if;

  select jsonb_build_object('token',preview_token,'organization_count',cardinality(scope),
    'enabled_count',count(*) filter (where not ((before_state->o.id::text->'features') @> (after_state->o.id::text->'features'))),
    'disabled_count',count(*) filter (where not ((after_state->o.id::text->'features') @> (before_state->o.id::text->'features'))),
    'quota_changed_count',count(*) filter (where before_state->o.id::text->'quota_bonus'<>after_state->o.id::text->'quota_bonus'),
    'scheduled_upgrade_campaigns',prepared->'scheduled_upgrade_campaigns',
    'scheduled_upgrade_organization_count',prepared->'scheduled_upgrade_organization_count',
    'organizations',(select coalesce(jsonb_agg(to_jsonb(row) order by row.name,row.organization_id),'[]'::jsonb)
      from (select company.id as organization_id,company.name,t.name as tier
        from public.organizations company
        left join public.subscription_tiers t on t.id=private.organization_tier_id(company.id) and t.is_active
        where company.id=any(scope) order by company.name,company.id limit 50) row))
  into impact from public.organizations o where o.id=any(scope);

  if p_preview then return impact; end if;
  return impact||private.commercial_mutate(p_change,prepared,actor,reason,at_time,true);
end;
$$;

create function public.preview_commercial_change_admin(p_change jsonb)
returns jsonb language sql security definer set search_path='' set timezone='UTC' as $$
  select private.commercial_run_change(p_change,null,null,true);
$$;

create function public.apply_commercial_change_admin(p_change jsonb,p_token text,p_reason text)
returns jsonb language sql security definer set search_path='' set timezone='UTC' as $$
  select private.commercial_run_change(p_change,p_token,p_reason,false);
$$;

revoke all on function private.commercial_target_organizations(uuid[],text[]),
  private.commercial_prepare_change(jsonb,timestamptz),private.commercial_mutate(jsonb,jsonb,uuid,text,timestamptz,boolean),
  private.commercial_impact_state(uuid[],timestamptz),private.commercial_run_change(jsonb,text,text,boolean),
  public.preview_commercial_change_admin(jsonb),public.apply_commercial_change_admin(jsonb,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.preview_commercial_change_admin(jsonb),public.apply_commercial_change_admin(jsonb,text,text)
  to authenticated;

-- Keep the old read contract available during a frontend rollback. Route writes
-- through confirmation so legacy endpoints cannot bypass an impact preview.
revoke execute on function public.set_beta_feature_mode_admin(text,text,text),
  public.set_beta_organization_access_admin(text,uuid,boolean,text,timestamptz)
  from public,anon,authenticated,service_role;

create function private.commercial_direct_entitlement_write_allowed(p_feature_key text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from private.beta_features f where f.feature_key=p_feature_key and f.available and not f.editable
    and f.feature_key<>'cost_engine_basic');
$$;
revoke all on function private.commercial_direct_entitlement_write_allowed(text) from public,anon,authenticated,service_role;
grant execute on function private.commercial_direct_entitlement_write_allowed(text) to authenticated;

create policy "Confirmed commercial entitlement inserts" on public.feature_entitlements as restrictive for insert to authenticated
  with check (private.commercial_direct_entitlement_write_allowed(feature_key));
create policy "Confirmed commercial entitlement updates" on public.feature_entitlements as restrictive for update to authenticated
  using (private.commercial_direct_entitlement_write_allowed(feature_key))
  with check (private.commercial_direct_entitlement_write_allowed(feature_key));
create policy "Confirmed commercial entitlement deletes" on public.feature_entitlements as restrictive for delete to authenticated
  using (private.commercial_direct_entitlement_write_allowed(feature_key));
