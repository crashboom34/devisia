\set ON_ERROR_STOP on
/* Local-only library fixture. No professional data, PDF, order, payment or accounting write. */
begin;
set local statement_timeout='30s';

do $$
begin
  if current_database() !~ '^devisia137_lib18_(demo|race)_[a-z0-9_]+$'
     or inet_server_addr()<>'127.0.0.1'::inet
     or current_setting('server_version_num')::integer not between 170000 and 179999 then
    raise exception 'Library fixture requires a disposable local PostgreSQL 17 database';
  end if;
  if not exists(select from private.work_library_settings where id and not read_enabled and not write_enabled)
     or not exists(select from private.beta_features where feature_key='work_library' and mode='closed')
     or not exists(select from public.estimates where id='16800000-0000-4000-b000-000000000001'
       and estimate_number='DEV-TCE-001' and quote_status='accepted' and revision=1)
     or exists(select from private.work_library_organization_states)
     or exists(select from private.work_library_workspaces) then
    raise exception 'Library fixture requires the pristine Supplier V1.7 demonstration';
  end if;
end;
$$;

update private.work_library_settings set read_enabled=true,write_enabled=true where id;
update private.beta_features set mode='beta' where feature_key='work_library';
insert into private.beta_organization_access(
  feature_key,organization_id,starts_at,actor_user_id,reason,legacy_beta_only
) values (
  'work_library','13700000-0000-4000-8000-000000000002',clock_timestamp()-interval '1 minute',
  '13700000-0000-4000-8000-000000000002','Disposable library V1.8 fixture',false
) on conflict(feature_key,organization_id) do update set
  starts_at=excluded.starts_at,expires_at=null,revoked_at=null,actor_user_id=excluded.actor_user_id,
  reason=excluded.reason,effect='allow',legacy_beta_only=false;

-- Prove that the new capability does not inherit Supplier or TCE access.
update private.beta_features set mode='closed' where feature_key in ('supplier_analysis','tce_costing');
update private.beta_organization_access set revoked_at=clock_timestamp()
where organization_id='13700000-0000-4000-8000-000000000002'
  and feature_key in ('supplier_analysis','tce_costing');

insert into public.projects(id,user_id,title,status,organization_id) values
  ('18800000-0000-4000-9000-000000000002','13700000-0000-4000-8000-000000000002',
   'Chantier bibliothèque secondaire','draft','13700000-0000-4000-8000-000000000002');

insert into public.estimates(
  id,project_id,user_id,organization_id,estimate_kind,quote_status,estimate_number,
  client_name,categories,total_ht,total_tva,total_ttc,total_amount,is_active
) values
  ('18800000-0000-4000-b000-000000000002','18800000-0000-4000-9000-000000000002',
   '13700000-0000-4000-8000-000000000002','13700000-0000-4000-8000-000000000002',
   'quote','draft','DEV-TCE-001','Client synthétique bibliothèque',
   '[{"name":"Electricité synthétique","subtotal_ht":525,"subtotal_tva":105,"subtotal_ttc":630,"items":[{"id":"18800000-0000-4000-c000-000000000004","code":"EL-01","poste":"Appareillages","quantity":21,"unit":"u","unit_price_ht":25,"amount_ht":525,"tva_percent":20,"tva_amount":105,"amount_ttc":630,"option":false}]}]'::jsonb,
   525,105,630,630,false);
update public.estimates set quote_status='accepted'
where id='18800000-0000-4000-b000-000000000002';

insert into private.work_library_organization_states(organization_id) values
  ('13700000-0000-4000-8000-000000000002'),
  ('13700000-0000-4000-8000-000000000005');

insert into private.work_library_workspaces(
  id,organization_id,project_id,accepted_estimate_id,accepted_item_id,created_by
) values
  ('18800000-0000-4000-a000-000000000001','13700000-0000-4000-8000-000000000002',
   '13700000-0000-4000-9000-000000000002','16800000-0000-4000-b000-000000000001',
   '16800000-0000-4000-c000-000000000004','13700000-0000-4000-8000-000000000002'),
  ('18800000-0000-4000-a000-000000000002','13700000-0000-4000-8000-000000000002',
   '18800000-0000-4000-9000-000000000002','18800000-0000-4000-b000-000000000002',
   '18800000-0000-4000-c000-000000000004','13700000-0000-4000-8000-000000000002');

select set_config('request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$
begin
  if private.work_library_accepted_snapshot('18800000-0000-4000-a000-000000000001') is null
     or private.work_library_accepted_snapshot('18800000-0000-4000-a000-000000000002') is null
     or private.work_library_fingerprint('18800000-0000-4000-a000-000000000001') is null
     or private.has_entitlement('13700000-0000-4000-8000-000000000002','work_library') is not true
     or private.has_entitlement('13700000-0000-4000-8000-000000000002','supplier_analysis') is not false
     or private.has_entitlement('13700000-0000-4000-8000-000000000002','tce_costing') is not false
     or exists(select from private.work_library_versions)
     or exists(select from private.work_library_applications)
     or exists(select from private.work_library_requests) then
    raise exception 'Library fixture is not independent and pristine';
  end if;
end;
$$;
commit;

select jsonb_build_object(
  'ownerId','13700000-0000-4000-8000-000000000002',
  'employeeId','13700000-0000-4000-8000-000000000005',
  'organizationId','13700000-0000-4000-8000-000000000002',
  'secondOrganizationId','13700000-0000-4000-8000-000000000005',
  'projectId','13700000-0000-4000-9000-000000000002',
  'secondProjectId','18800000-0000-4000-9000-000000000002',
  'workspaceId','18800000-0000-4000-a000-000000000001',
  'secondWorkspaceId','18800000-0000-4000-a000-000000000002',
  'acceptedEstimateId','16800000-0000-4000-b000-000000000001',
  'acceptedItemId','16800000-0000-4000-c000-000000000004',
  'fingerprint',private.work_library_fingerprint('18800000-0000-4000-a000-000000000001')
) as library_fixture;
