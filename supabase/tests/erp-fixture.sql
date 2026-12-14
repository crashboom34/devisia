\set ON_ERROR_STOP on
/* Disposable local ERP fixture: synthetic sources only, no accounting or network effect. */
begin;
set local statement_timeout='30s';
do $$ begin
  if current_database() !~ '^devisia137_erp20_(demo|race)_[a-z0-9_]+$'
     or inet_server_addr()<>'127.0.0.1'::inet
     or current_setting('server_version_num')::integer not between 170000 and 179999 then
    raise exception 'ERP fixture requires a disposable local PostgreSQL 17 database';
  end if;
  if not exists(select from private.erp_settings where id and not read_enabled and not write_enabled)
     or exists(select from private.erp_workspaces) or exists(select from private.erp_events)
     or not exists(select from private.beta_features where feature_key='erp_site' and mode='closed') then
    raise exception 'ERP fixture requires a pristine V2.0 migration';
  end if;
end $$;

update private.erp_settings set read_enabled=true,write_enabled=true,plan_enabled=true,
  time_enabled=true,stock_enabled=true,review_enabled=true,central_enabled=true where id;
update private.beta_features set mode='beta' where feature_key in ('erp_site','central_btp_simulation');
insert into private.beta_organization_access(feature_key,organization_id,starts_at,actor_user_id,reason,legacy_beta_only)
select feature_key,'13700000-0000-4000-8000-000000000002',clock_timestamp()-interval '1 minute',
  '13700000-0000-4000-8000-000000000002','Disposable ERP V2.0 fixture',false
from unnest(array['erp_site','central_btp_simulation','job_management','team_management','time_tracking','purchase_tracking']) feature_key
on conflict(feature_key,organization_id) do update set starts_at=excluded.starts_at,expires_at=null,
  revoked_at=null,actor_user_id=excluded.actor_user_id,reason=excluded.reason,effect='allow',legacy_beta_only=false;

insert into public.employees(id,organization_id,first_name,last_name,job_title,status,
  direct_hourly_cost_cents,hourly_cost_is_estimated,cost_source)
values
 ('20800000-0000-4000-c000-000000000001','13700000-0000-4000-8000-000000000002','A','Synthétique','Pose','active',4800,false,'manual'),
 ('20800000-0000-4000-c000-000000000002','13700000-0000-4000-8000-000000000002','B','Synthétique','Pose','active',4200,false,'manual');

insert into public.jobs(id,organization_id,source_estimate_id,source_project_id,name,status,
  sold_total_ht_cents,initial_budget_cents,created_by)
values
 ('20800000-0000-4000-a000-000000000001','13700000-0000-4000-8000-000000000002','16800000-0000-4000-b000-000000000001','13700000-0000-4000-9000-000000000002','ERP chantier témoin','active',839700,107436,'13700000-0000-4000-8000-000000000002'),
 ('20800000-0000-4000-a000-000000000002','13700000-0000-4000-8000-000000000002','18800000-0000-4000-b000-000000000002','18800000-0000-4000-9000-000000000002','ERP chantier voisin','active',839700,107436,'13700000-0000-4000-8000-000000000002');

insert into public.job_budget_snapshots(id,organization_id,job_id,version,sold_total_ht_cents,
  material_cents,labor_cents,subcontract_cents,equipment_cents,other_cents,source_payload)
values
 ('20800000-0000-4000-b000-000000000001','13700000-0000-4000-8000-000000000002','20800000-0000-4000-a000-000000000001',1,839700,37044,69846,0,0,546,'{"fixture":"erp-v2"}'),
 ('20800000-0000-4000-b000-000000000002','13700000-0000-4000-8000-000000000002','20800000-0000-4000-a000-000000000002',1,839700,37044,69846,0,0,546,'{"fixture":"erp-v2"}');

insert into public.time_entries(id,organization_id,employee_id,job_id,work_date,minutes,
  hourly_cost_cents_snapshot,source,created_by)
values
 ('20800000-0000-4000-d000-000000000001','13700000-0000-4000-8000-000000000002','20800000-0000-4000-c000-000000000002','20800000-0000-4000-a000-000000000001','2026-12-01',180,4200,'manual','13700000-0000-4000-8000-000000000002'),
 ('20800000-0000-4000-d000-000000000002','13700000-0000-4000-8000-000000000002','20800000-0000-4000-c000-000000000002','20800000-0000-4000-a000-000000000001','2026-12-02',540,4200,'manual','13700000-0000-4000-8000-000000000002'),
 ('20800000-0000-4000-d000-000000000003','13700000-0000-4000-8000-000000000002','20800000-0000-4000-c000-000000000002','20800000-0000-4000-a000-000000000002','2026-12-01',180,4200,'manual','13700000-0000-4000-8000-000000000002'),
 ('20800000-0000-4000-d000-000000000004','13700000-0000-4000-8000-000000000002','20800000-0000-4000-c000-000000000002','20800000-0000-4000-a000-000000000002','2026-12-02',540,4200,'manual','13700000-0000-4000-8000-000000000002');

insert into public.job_cost_entries(id,organization_id,job_id,category,description,quantity,
  amount_ht_cents,incurred_on,source,created_by)
values
 ('20800000-0000-4000-e000-000000000001','13700000-0000-4000-8000-000000000002','20800000-0000-4000-a000-000000000001','material','BL-GO',1,11520,'2026-12-01','manual','13700000-0000-4000-8000-000000000002'),
 ('20800000-0000-4000-e000-000000000002','13700000-0000-4000-8000-000000000002','20800000-0000-4000-a000-000000000001','material','BL-DB',1,14940,'2026-12-02','manual','13700000-0000-4000-8000-000000000002'),
 ('20800000-0000-4000-e000-000000000003','13700000-0000-4000-8000-000000000002','20800000-0000-4000-a000-000000000002','material','BL-GO',1,11520,'2026-12-01','manual','13700000-0000-4000-8000-000000000002'),
 ('20800000-0000-4000-e000-000000000004','13700000-0000-4000-8000-000000000002','20800000-0000-4000-a000-000000000002','material','BL-DB',1,14940,'2026-12-02','manual','13700000-0000-4000-8000-000000000002');

insert into public.job_change_orders(id,organization_id,job_id,title,status,sold_delta_cents,
  cost_category,planned_cost_delta_cents,created_by)
values
 ('20800000-0000-4000-f000-000000000001','13700000-0000-4000-8000-000000000002','20800000-0000-4000-a000-000000000001','AV-01','draft',5000,'labor',3360,'13700000-0000-4000-8000-000000000002'),
 ('20800000-0000-4000-f000-000000000002','13700000-0000-4000-8000-000000000002','20800000-0000-4000-a000-000000000002','AV-01','draft',5000,'labor',3360,'13700000-0000-4000-8000-000000000002');

insert into private.erp_stock_states(organization_id) values
 ('13700000-0000-4000-8000-000000000002'),('13700000-0000-4000-8000-000000000005');
insert into private.erp_workspaces(id,organization_id,project_id,job_id,quote_id,quote_fingerprint,
  expected_actual_cents,worker_a_id,worker_b_id,created_by)
values
 ('20800000-0000-4000-8000-000000000001','13700000-0000-4000-8000-000000000002','13700000-0000-4000-9000-000000000002','20800000-0000-4000-a000-000000000001','16800000-0000-4000-b000-000000000001','40f325b88168b98331c7b5f6ecf6a6f237d830fdf009d42ff6d95c61bf0b1935',76860,'20800000-0000-4000-c000-000000000001','20800000-0000-4000-c000-000000000002','13700000-0000-4000-8000-000000000002'),
 ('20800000-0000-4000-8000-000000000002','13700000-0000-4000-8000-000000000002','18800000-0000-4000-9000-000000000002','20800000-0000-4000-a000-000000000002','18800000-0000-4000-b000-000000000002','d81238dbac84f14b1a5af41971f2f3f192b706a02335682a272916c77aa1e90d',76860,'20800000-0000-4000-c000-000000000001','20800000-0000-4000-c000-000000000002','13700000-0000-4000-8000-000000000002');
update private.erp_workspaces w set source_fingerprint=private.erp_source_fingerprint(w.id);

select set_config('request.jwt.claims','{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$ begin
  if (select count(*) from private.erp_workspaces)<>2 or exists(select from private.erp_events)
     or private.erp_sources_valid('20800000-0000-4000-8000-000000000001') is not true
     or private.erp_sources_valid('20800000-0000-4000-8000-000000000002') is not true then
    raise exception 'ERP fixture source validation failed';
  end if;
end $$;
commit;
