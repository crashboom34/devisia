-- Qualification branch only. Feature activation and supplier rights stay separate.
insert into public.feature_entitlements(tier_id,feature_key,enabled,limits)
select t.id, f.key, false, jsonb_build_object(
  'mode',f.mode,'max_pages_per_project_month',12,'max_pages_per_request',case when f.mode='vision' then 1 else 0 end,
  'max_file_bytes',case when f.mode='vision' then 2000000 else 0 end,
  'max_cost_usd_micros',case when f.mode='vision' then 40000 else 0 end,
  'max_input_tokens',case when f.mode='vision' then 12000 else 0 end,
  'max_output_tokens',case when f.mode='vision' then 800 else 0 end)
from public.subscription_tiers t cross join (values
 ('plan_visual_pdf','vision'),('plan_visual_image','vision'),('plan_local_ocr','local'),
 ('plan_auto_takeoff','local'),('plan_cross_review','study'),('plan_bim_import','study')
) f(key,mode)
where t.name in ('starter','business','pro')
on conflict(tier_id,feature_key) do nothing;

create or replace function public.get_plan_measurement_capability(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp as $$
declare
  v_org uuid;
  v_tier uuid;
  v_settings private.plan_measurement_settings%rowtype;
begin
  select organization_id into v_org from public.projects where id = p_project_id;
  if v_org is null or not private.is_org_member(v_org) then
    raise exception 'Project access denied' using errcode = '42501';
  end if;
  select * into v_settings from private.plan_measurement_settings where id = true;
  v_tier := private.organization_tier_id(v_org);
  return jsonb_build_object(
    'auto_takeoff', coalesce(v_settings.enabled,false) and exists(select from public.feature_entitlements where tier_id=v_tier and feature_key='plan_auto_takeoff' and enabled),
    'local_ocr', coalesce(v_settings.enabled,false) and exists(select from public.feature_entitlements where tier_id=v_tier and feature_key='plan_local_ocr' and enabled),
    'enabled', coalesce(v_settings.enabled, false),
    'maxPages', coalesce(v_settings.max_pages, 50),
    'maxFileBytes', coalesce(v_settings.max_file_bytes, 20971520),
    'allowedMediaTypes', coalesce(to_jsonb(v_settings.allowed_media_types), '[]'::jsonb)
  );
end;
$$;
