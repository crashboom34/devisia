-- Local V1.3 candidate. Keep every new supplier feature closed on all tiers.
insert into public.feature_entitlements(tier_id,feature_key,enabled,limits)
select t.id, f.key, false, case when f.key = 'plan_page_review'
  then '{"max_pages_per_project_month":12,"max_output_tokens":800,"required_capabilities":{"structured_outputs":true}}'::jsonb
  else '{}'::jsonb end
from public.subscription_tiers t cross join (values
  ('plan_page_review'),('plan_vision'),('architectural_render')) f(key)
where t.name in ('starter','business','pro')
on conflict (tier_id,feature_key) do nothing;

-- Explicit route required. Never infer a new route if an operator removes it.
insert into public.plan_ai_policies(tier_id,task_type,complexity_min,complexity_max,
  primary_model_id,reasoning_effort,max_output_tokens,priority,enabled,routing_mode,
  max_cost_usd_micros,required_capabilities)
select t.id,'plan_page_review',1,3,m.id,'low',800,100,true,'automatic',
  case t.name when 'starter' then 60000 when 'business' then 400000 else 800000 end,
  '{"structured_outputs":true}'::jsonb
from public.subscription_tiers t join public.ai_models m on m.provider='openai' and
  m.model_id=case t.name when 'starter' then 'gpt-6-luna' when 'business' then 'gpt-6.1-terra'
  when 'pro' then 'gpt-6.2-sol' end
where t.is_active and m.is_active and exists(select from public.subscription_tier_ai_models a
  where a.tier_id=t.id and a.model_id=m.id and a.enabled)
and not exists(select from public.plan_ai_policies p where p.tier_id=t.id and p.task_type='plan_page_review');

create table public.plan_page_analysis_cache (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  version_id uuid not null references public.plan_document_versions(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  page integer not null check(page>=1),
  fingerprint text not null check(fingerprint ~ '^[0-9a-f]{64}$'),
  result jsonb,
  created_at timestamptz not null default now(),
  unique(project_id,version_id,actor_id,page,fingerprint)
);
alter table public.plan_page_analysis_cache enable row level security;
revoke all on public.plan_page_analysis_cache from public,anon,authenticated,service_role;
grant select,insert on public.plan_page_analysis_cache to service_role;
create index plan_page_analysis_project_month on public.plan_page_analysis_cache(project_id,created_at);

-- A project-wide lock makes simultaneous page selections count against the same ceiling.
create function public.claim_plan_page_review(p_project uuid,p_version uuid,p_actor uuid,
  p_page integer,p_fingerprint text,p_limit integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare item public.plan_page_analysis_cache%rowtype;
begin
  if p_limit is null or p_limit not between 1 and 100 then raise exception 'PLAN_PAGE_LIMIT'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_project::text, 94231));
  select * into item from public.plan_page_analysis_cache where project_id=p_project
    and version_id=p_version and actor_id=p_actor and page=p_page and fingerprint=p_fingerprint;
  if found then return jsonb_build_object('id',item.id,'result',item.result); end if;
  if (select count(*) from public.plan_page_analysis_cache where project_id=p_project
      and created_at >= date_trunc('month',now() at time zone 'UTC') at time zone 'UTC') >= p_limit
  then raise exception 'PLAN_PAGE_LIMIT'; end if;
  insert into public.plan_page_analysis_cache(project_id,version_id,actor_id,page,fingerprint)
  values(p_project,p_version,p_actor,p_page,p_fingerprint) returning * into item;
  return jsonb_build_object('id',item.id,'result',null);
end;
$$;
revoke all on function public.claim_plan_page_review(uuid,uuid,uuid,integer,text,integer) from public,anon,authenticated;
grant execute on function public.claim_plan_page_review(uuid,uuid,uuid,integer,text,integer) to service_role;

-- Erase the classification on removal, keeping only the monthly admission receipt.
create function private.clear_deleted_plan_reviews()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.plan_page_analysis_cache set result=null where version_id=new.id;
  return new;
end;
$$;
revoke all on function private.clear_deleted_plan_reviews() from public,anon,authenticated;
create trigger clear_deleted_plan_reviews after update of deleted_at on public.plan_document_versions
  for each row when (old.deleted_at is null and new.deleted_at is not null)
  execute function private.clear_deleted_plan_reviews();

-- Serialize result storage with removal of the originating version.
create function public.finish_plan_page_review(p_id uuid,p_result jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.plan_document_versions v
  join public.plan_page_analysis_cache c on c.version_id=v.id
  where c.id=p_id and v.deleted_at is null for share of v;
  if not found then return false; end if;
  update public.plan_page_analysis_cache set result=p_result where id=p_id;
  return found;
end;
$$;
revoke all on function public.finish_plan_page_review(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.finish_plan_page_review(uuid,jsonb) to service_role;

-- Only return receipt metadata for the requesting member's completed analyses.
create function public.list_plan_page_reviews(p_project uuid,p_version uuid)
returns table(id uuid,page integer,reviewed_at timestamptz,observation_count integer,question_count integer)
language sql stable security definer set search_path='' as $$
  select c.id,c.page,c.created_at,jsonb_array_length(c.result->'observations'),jsonb_array_length(c.result->'questions')
  from public.plan_page_analysis_cache c
  join public.plan_document_versions v on v.id=c.version_id and v.project_id=c.project_id
  join public.projects p on p.id=c.project_id
  where c.project_id=p_project and c.version_id=p_version and c.actor_id=auth.uid()
    and private.is_org_member(p.organization_id) and private.plan_measurement_enabled()
    and v.deleted_at is null and v.validation_status='validated' and c.result is not null
  order by c.created_at desc,c.id limit 20
$$;
revoke all on function public.list_plan_page_reviews(uuid,uuid) from public,anon;
grant execute on function public.list_plan_page_reviews(uuid,uuid) to authenticated;
