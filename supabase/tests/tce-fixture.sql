\set ON_ERROR_STOP on
/* Local-only TCE fixture. Never run outside a named disposable TCE database. */
begin;
set local statement_timeout='30s';

do $$
begin
  if current_database() !~ '^devisia137_tce16_[a-z0-9_]+$'
     or inet_server_addr()<>'127.0.0.1'::inet
     or current_setting('server_version_num')::integer not between 170000 and 179999 then
    raise exception 'TCE fixture requires a named disposable local PostgreSQL 17 database';
  end if;
  if not exists(select from private.tce_settings where id and not read_enabled and not write_enabled)
     or not exists(select from private.beta_features where feature_key='tce_costing' and mode='closed')
     or not private.bim_sources_valid('15800000-0000-4000-a000-000000000001')
     or exists(select from private.bim_control_confirmations) then
    raise exception 'TCE fixture requires the pristine BIM V1.5 demonstration';
  end if;
end $$;

update private.tce_settings set read_enabled=true,write_enabled=true where id;
-- Local fixture activation only. The migration and all three offers remain closed.
update private.beta_features set mode='beta' where feature_key='tce_costing';
insert into private.beta_organization_access(
  feature_key,organization_id,starts_at,actor_user_id,reason,legacy_beta_only
) values (
  'tce_costing','13700000-0000-4000-8000-000000000002',now()-interval '1 minute',
  '13700000-0000-4000-8000-000000000002','Disposable TCE V1.6 fixture',false
) on conflict(feature_key,organization_id) do update set
  starts_at=excluded.starts_at,expires_at=null,revoked_at=null,actor_user_id=excluded.actor_user_id,
  reason=excluded.reason,effect='allow',legacy_beta_only=false;

insert into public.estimates(
  id,project_id,user_id,organization_id,estimate_kind,quote_status,estimate_number,
  client_name,categories,total_ht,total_tva,total_ttc,total_amount,is_active
) values (
  '16800000-0000-4000-b000-000000000001',
  '13700000-0000-4000-9000-000000000002',
  '13700000-0000-4000-8000-000000000002',
  '13700000-0000-4000-8000-000000000002','quote','draft','DEV-TCE-001',
  'Client synthétique TCE',
  '[{"name":"Lots TCE synthétiques","subtotal_ht":8397,"subtotal_tva":1679.40,"subtotal_ttc":10076.40,"items":[
    {"id":"16800000-0000-4000-c000-000000000001","code":"GO-01","poste":"Film sous dalle","quantity":69.12,"unit":"m²","unit_price_ht":100,"amount_ht":6912,"tva_percent":20,"tva_amount":1382.40,"amount_ttc":8294.40,"option":false},
    {"id":"16800000-0000-4000-c000-000000000002","code":"DB-01","poste":"Doublage sud","quantity":16,"unit":"m²","unit_price_ht":60,"amount_ht":960,"tva_percent":20,"tva_amount":192,"amount_ttc":1152,"option":false},
    {"id":"16800000-0000-4000-c000-000000000004","code":"EL-01","poste":"Appareillages","quantity":21,"unit":"u","unit_price_ht":25,"amount_ht":525,"tva_percent":20,"tva_amount":105,"amount_ttc":630,"option":false}
  ]}]'::jsonb,
  8397,1679.40,10076.40,10076.40,false
);
update public.estimates set quote_status='accepted'
where id='16800000-0000-4000-b000-000000000001';

insert into private.tce_workspaces(
  id,organization_id,project_id,quote_id,created_by
) values (
  '16800000-0000-4000-a000-000000000001',
  '13700000-0000-4000-8000-000000000002',
  '13700000-0000-4000-9000-000000000002',
  '16800000-0000-4000-b000-000000000001',
  '13700000-0000-4000-8000-000000000002'
);

insert into private.tce_line_sources(
  workspace_id,code,line_order,unit,quantity_origin,gross_quantity,deductions,
  measurement_ids,bim_workspace_id,bim_authorized_revision,source_fingerprint,
  rule_version,private_reference
) values
  ('16800000-0000-4000-a000-000000000001','GO-01',1,'m²','bim',69.12,0,
   array['14800000-0000-4000-c000-000000000001/dalle'],
   '15800000-0000-4000-a000-000000000001',1,
   '401a58e070a5a7fcb96a931df0e1e8a08edc2dee3bbc25a63715d0ecff8776f7',
   'tce-rive-03-v1','{"rule":"slab_projected_area","fixture":"RIVE-03"}'),
  ('16800000-0000-4000-a000-000000000001','DB-01',2,'m²','bim',30.24,15.8968,
   array['14800000-0000-4000-c000-000000000001/sud',
         '14800000-0000-4000-c000-000000000002/B01',
         '14800000-0000-4000-c000-000000000002/P01',
         '14800000-0000-4000-c000-000000000002/B02'],
   '15800000-0000-4000-a000-000000000001',1,
   '401a58e070a5a7fcb96a931df0e1e8a08edc2dee3bbc25a63715d0ecff8776f7',
   'tce-rive-03-v1','{"rule":"south_wall_net_area","fixture":"RIVE-03"}'),
  ('16800000-0000-4000-a000-000000000001','PE-01',3,'m²','bim',96.32,15.8968,
   array['14800000-0000-4000-c000-000000000001/sud',
         '14800000-0000-4000-c000-000000000001/est',
         '14800000-0000-4000-c000-000000000001/nord',
         '14800000-0000-4000-c000-000000000001/ouest',
         '14800000-0000-4000-c000-000000000002/B01',
         '14800000-0000-4000-c000-000000000002/P01',
         '14800000-0000-4000-c000-000000000002/B02'],
   '15800000-0000-4000-a000-000000000001',1,
   '401a58e070a5a7fcb96a931df0e1e8a08edc2dee3bbc25a63715d0ecff8776f7',
   'tce-rive-03-v1','{"rule":"facades_net_area","fixture":"RIVE-03"}'),
  ('16800000-0000-4000-a000-000000000001','EL-01',4,'u','manual',null,null,'{}',
   '15800000-0000-4000-a000-000000000001',1,
   '401a58e070a5a7fcb96a931df0e1e8a08edc2dee3bbc25a63715d0ecff8776f7',
   'tce-rive-03-v1','{"rule":"manual_visit_count","fixture":"RIVE-03"}');

select set_config(
  'request.jwt.claims',
  '{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}',
  true
);
set local role authenticated;
select public.confirm_bim_control_measurement(
  '13700000-0000-4000-9000-000000000002',1,
  array['15800000-0000-4000-d000-000000000001','15800000-0000-4000-d000-000000000002']::uuid[],
  6400,'16800000-0000-4000-f000-000000000001'
);
reset role;

do $$
begin
  if (select quote_status<>'accepted' or revision<>1 from public.estimates
      where id='16800000-0000-4000-b000-000000000001')
     or (select count(*)<>1 from private.bim_control_confirmations)
     or not private.tce_sources_match(
       '16800000-0000-4000-a000-000000000001','15800000-0000-4000-a000-000000000001',1,
       '401a58e070a5a7fcb96a931df0e1e8a08edc2dee3bbc25a63715d0ecff8776f7')
     or private.tce_quote_snapshot('16800000-0000-4000-b000-000000000001') is null then
    raise exception 'TCE fixture did not seal its BIM and quote sources';
  end if;
end $$;

commit;

select jsonb_build_object(
  'ownerId','13700000-0000-4000-8000-000000000002',
  'memberId','13700000-0000-4000-8000-000000000005',
  'superAdminId','13700000-0000-4000-8000-000000000001',
  'organizationId','13700000-0000-4000-8000-000000000002',
  'projectId','13700000-0000-4000-9000-000000000002',
  'workspaceId','16800000-0000-4000-a000-000000000001',
  'quoteId','16800000-0000-4000-b000-000000000001',
  'quoteNumber','DEV-TCE-001','quoteStatus','accepted','quoteVersion',1,
  'quoteItemIds',jsonb_build_array(
    '16800000-0000-4000-c000-000000000001',
    '16800000-0000-4000-c000-000000000002',
    '16800000-0000-4000-c000-000000000004'
  )
) as tce_fixture;
