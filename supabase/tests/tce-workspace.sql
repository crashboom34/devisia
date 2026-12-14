\set ON_ERROR_STOP on
begin;
set local statement_timeout='60s';

\set owner '13700000-0000-4000-8000-000000000002'
\set member '13700000-0000-4000-8000-000000000005'
\set super_admin '13700000-0000-4000-8000-000000000001'
\set project '13700000-0000-4000-9000-000000000002'
\set workspace '16800000-0000-4000-a000-000000000001'
\set quote '16800000-0000-4000-b000-000000000001'

create function pg_temp.tce_verify(ok boolean,label text) returns text language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'TCE workspace test failed: %',label; end if;
  return 'OK TCE workspace '||label;
end $$;
create function pg_temp.assume(actor uuid) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,false)
$$;
create function pg_temp.expect_state(command text,expected text,marker text default null)
returns boolean language plpgsql as $$
begin
  execute command;
  return false;
exception when others then
  if sqlstate<>expected or (marker is not null and position(marker in sqlerrm)=0) then raise; end if;
  return true;
end $$;
create function pg_temp.lines(el_quantity integer default 21) returns jsonb language sql immutable as $$
  select jsonb_build_array(
    jsonb_build_object('code','GO-01','manualQuantity',null,'manualReason','',
      'wastePercent',5,'wasteReason','Recouvrement des lés','packSize',25,
      'packCostCents',3840,'unitsPerHour',24,'hourlyCostCents',4200),
    jsonb_build_object('code','DB-01','manualQuantity',null,'manualReason','',
      'wastePercent',8,'wasteReason','Découpes autour des baies','packSize',3,
      'packCostCents',2490,'unitsPerHour',2,'hourlyCostCents',4200),
    jsonb_build_object('code','PE-01','manualQuantity',null,'manualReason','',
      'wastePercent',5,'wasteReason','Raccords et reprises','packSize',25,
      'packCostCents',6250,'unitsPerHour',5,'hourlyCostCents',4000),
    jsonb_build_object('code','EL-01','manualQuantity',el_quantity,
      'manualReason',case when el_quantity=21 then 'Relevé de 21 points sur la fiche de visite'
        else 'Correction manuelle après contrôle sur la fiche' end,
      'wastePercent',0,'wasteReason','','packSize',10,
      'packCostCents',4800,'unitsPerHour',4,'hourlyCostCents',4600)
  )
$$;

select md5(to_jsonb(estimate)::text) quote_before
from public.estimates estimate where id=:'quote' \gset

select pg_temp.assume(:'owner');
set local role authenticated;
select public.get_project_tce_workspace(:'project') as workspace_json \gset
select pg_temp.tce_verify(
  (:'workspace_json'::jsonb)->>'projectId'=:'project'
  and (:'workspace_json'::jsonb)->>'organizationId'=:'owner'
  and (:'workspace_json'::jsonb)->>'permission'='tce_costing'
  and (:'workspace_json'::jsonb)->'requiredPermissions'=
    '["tce_costing","plan_bim_reconstruction","plans_3d","plans_metres"]'::jsonb
  and (:'workspace_json'::jsonb)->>'accessEnabled'='true'
  and (:'workspace_json'::jsonb)->>'canSave'='true'
  and (:'workspace_json'::jsonb)->>'revision'='0'
  and (:'workspace_json'::jsonb)->>'bimRevision'='2'
  and (:'workspace_json'::jsonb)->>'sourceFingerprint'=
    '401a58e070a5a7fcb96a931df0e1e8a08edc2dee3bbc25a63715d0ecff8776f7'
  and (:'workspace_json'::jsonb)->'warnings'='[]'::jsonb
  and jsonb_array_length((:'workspace_json'::jsonb)->'history')=0,
  'owner reads an enabled confirmed workspace without persisted costing');

select pg_temp.tce_verify(
  (select count(*)=3 and array_agg(source.value->>'code' order by source.ordinality)=array['GO-01','DB-01','PE-01']
     and array_agg((source.value->>'gross')::numeric order by source.ordinality)=array[69.12,30.24,96.32]::numeric[]
     and array_agg((source.value->>'deductions')::numeric order by source.ordinality)=array[0,15.8968,15.8968]::numeric[]
     and bool_and(source.value->>'unit'='m²' and (source.value->>'revision')::integer=2
       and (source.value->>'scaleVerified')::boolean)
   from jsonb_array_elements((:'workspace_json'::jsonb)->'sources') with ordinality as source(value,ordinality))
  and ((:'workspace_json'::jsonb)->'sources'->0->'measurementIds')=
    '["14800000-0000-4000-c000-000000000001/dalle"]'::jsonb
  and ((:'workspace_json'::jsonb)->'sources'->1->'measurementIds')=
    '["14800000-0000-4000-c000-000000000001/sud","14800000-0000-4000-c000-000000000002/B01","14800000-0000-4000-c000-000000000002/P01","14800000-0000-4000-c000-000000000002/B02"]'::jsonb
  and ((:'workspace_json'::jsonb)->'sources'->2->'measurementIds')=
    '["14800000-0000-4000-c000-000000000001/sud","14800000-0000-4000-c000-000000000001/est","14800000-0000-4000-c000-000000000001/nord","14800000-0000-4000-c000-000000000001/ouest","14800000-0000-4000-c000-000000000002/B01","14800000-0000-4000-c000-000000000002/P01","14800000-0000-4000-c000-000000000002/B02"]'::jsonb,
  'three BIM source schedules preserve exact sets, order and quantities');

select pg_temp.tce_verify(
  (:'workspace_json'::jsonb)->'quote' @> '{"id":"16800000-0000-4000-b000-000000000001","number":"DEV-TCE-001","status":"accepted","version":1}'::jsonb
  and (select array_agg(item.value->>'code' order by item.ordinality)=array['GO-01','DB-01','EL-01']
      and array_agg((item.value->>'quantity')::numeric order by item.ordinality)=array[69.12,16,21]::numeric[]
      and array_agg(item.value->>'unit' order by item.ordinality)=array['m²','m²','u']
      and bool_and((item.value->>'id')::uuid is not null and (item.value->>'unitPriceCents')::integer>0
        and not (item.value->>'option')::boolean)
    from jsonb_array_elements((:'workspace_json'::jsonb)->'quote'->'items') with ordinality as item(value,ordinality)),
  'accepted quote version and three real nested items are read from the database');

select (:'workspace_json'::jsonb)->>'sourceFingerprint' source_fingerprint,
  (:'workspace_json'::jsonb)->'quote'->>'fingerprint' quote_fingerprint \gset

select public.save_project_tce_revision(
  :'project',0,2,:'source_fingerprint',:'quote_fingerprint',
  '16800000-0000-4000-f000-000000000101',date '2026-12-14',pg_temp.lines()
) as first_save \gset
select pg_temp.tce_verify(
  (:'first_save'::jsonb)->>'projectId'=:'project'
  and (:'first_save'::jsonb)->>'revision'='1'
  and (:'first_save'::jsonb)->>'idempotentReplay'='false'
  and (:'first_save'::jsonb)->>'id' is not null,
  'first input-only revision is saved');

select public.save_project_tce_revision(
  :'project',0,2,:'source_fingerprint',:'quote_fingerprint',
  '16800000-0000-4000-f000-000000000101',date '2026-12-14',pg_temp.lines()
) as replay \gset
select pg_temp.tce_verify(
  (:'replay'::jsonb)->>'id'=(:'first_save'::jsonb)->>'id'
  and (:'replay'::jsonb)->>'revision'='1'
  and (:'replay'::jsonb)->>'idempotentReplay'='true',
  'identical request replay is idempotent');

select public.save_project_tce_revision(
  :'project',1,2,:'source_fingerprint',:'quote_fingerprint',
  '16800000-0000-4000-f000-000000000102',date '2026-12-15',pg_temp.lines(22)
) as second_save \gset
select public.get_project_tce_workspace(:'project') as after_two \gset
select pg_temp.tce_verify(
  (:'after_two'::jsonb)->>'revision'='2'
  and jsonb_array_length((:'after_two'::jsonb)->'history')=2
  and (:'after_two'::jsonb)->'history'->1->'lines'->3 @>
    '{"code":"EL-01","manualQuantity":22,"packSize":10,"packCostCents":4800,"unitsPerHour":4,"hourlyCostCents":4600}'::jsonb
  and (:'after_two'::jsonb)->'history'->1->'bindings' @>
    '[{"code":"GO-01","sourceQuantity":69.1200,"sourceUnit":"m²","quantityOrigin":"bim","quoteItemId":"16800000-0000-4000-c000-000000000001","quoteQuantity":69.1200,"quoteUnit":"m²"},
      {"code":"DB-01","sourceQuantity":14.3432,"sourceUnit":"m²","quantityOrigin":"bim","quoteItemId":"16800000-0000-4000-c000-000000000002","quoteQuantity":16.0000,"quoteUnit":"m²"},
      {"code":"PE-01","sourceQuantity":80.4232,"sourceUnit":"m²","quantityOrigin":"bim","quoteItemId":null,"quoteQuantity":null,"quoteUnit":null},
      {"code":"EL-01","sourceQuantity":null,"sourceUnit":"u","quantityOrigin":"manual","quoteItemId":"16800000-0000-4000-c000-000000000004","quoteQuantity":21.0000,"quoteUnit":"u"}]'::jsonb
  and not ((:'after_two'::jsonb)::text ~ 'materialCents|labourCents|totalCents|hours|packs|purchased'),
  'lines stay exact, bindings stay separate, and no calculated financial output is stored');

select pg_temp.tce_verify(
  pg_temp.expect_state(format($q$select public.save_project_tce_revision(
    %L,2,2,%L,%L,%L,date '2026-12-15',%L::jsonb)$q$,
    :'project',:'source_fingerprint',:'quote_fingerprint','16800000-0000-4000-f000-000000000102',pg_temp.lines(21)),
    'P1607','TCE_IDEMPOTENCY_CONFLICT')
  and pg_temp.expect_state(format($q$select public.save_project_tce_revision(
    %L,1,2,%L,%L,%L,date '2026-12-15',%L::jsonb)$q$,
    :'project',:'source_fingerprint',:'quote_fingerprint','16800000-0000-4000-f000-000000000103',pg_temp.lines()),
    'P1601','TCE_STALE')
  and pg_temp.expect_state(format($q$select public.save_project_tce_revision(
    %L,2,1,%L,%L,%L,date '2026-12-15',%L::jsonb)$q$,
    :'project',:'source_fingerprint',:'quote_fingerprint','16800000-0000-4000-f000-000000000104',pg_temp.lines()),
    'P1605','TCE_SOURCE_STALE')
  and pg_temp.expect_state(format($q$select public.save_project_tce_revision(
    %L,2,2,%L,%L,%L,date '2026-12-15',%L::jsonb)$q$,
    :'project',:'source_fingerprint',repeat('0',64),'16800000-0000-4000-f000-000000000105',pg_temp.lines()),
    'P1606','TCE_QUOTE_STALE'),
  'idempotency conflicts and stale workspace, BIM and quote inputs leave no trace');

reset role;
select pg_temp.tce_verify(
  not private.tce_lines_valid(pg_temp.lines() || '[{"code":"EL-01"}]'::jsonb)
  and not private.tce_lines_valid(jsonb_set(pg_temp.lines(),'{0,extra}','true'))
  and not private.tce_lines_valid(jsonb_set(pg_temp.lines(),'{3,manualQuantity}','21.5'))
  and not private.tce_lines_valid(jsonb_set(pg_temp.lines(),'{0,packSize}','0'))
  and not private.tce_lines_valid(jsonb_set(pg_temp.lines(),'{0,wastePercent}','5.001'))
  and not private.tce_lines_valid(jsonb_set(jsonb_set(pg_temp.lines(),'{0,manualQuantity}','12'),
    '{0,manualReason}',to_jsonb(E'Motif\ninterdit'::text)))
  and not private.tce_lines_valid(jsonb_set(pg_temp.lines(),'{0,wasteReason}',to_jsonb('Motif'||chr(8232)||'interdit')))
  and not private.tce_lines_valid(jsonb_set(pg_temp.lines(),'{0,manualQuantity}','12'))
  and private.tce_lines_valid(jsonb_set(jsonb_set(pg_temp.lines(),'{0,manualQuantity}','12'),
    '{0,manualReason}','"Contrôle manuel motivé"')),
  'strict four-line schema, bounds, precision and manual reasons are enforced');

reset role;
select pg_temp.assume(:'member');
set local role authenticated;
select pg_temp.tce_verify(
  pg_temp.expect_state(format('select public.get_project_tce_workspace(%L)',:'project'),'42501'),
  'ordinary member cannot read private costs');
reset role;
select pg_temp.assume(:'super_admin');
set local role authenticated;
select pg_temp.tce_verify(
  pg_temp.expect_state(format('select public.get_project_tce_workspace(%L)',:'project'),'42501'),
  'platform super-admin without organization responsibility cannot read private costs');
reset role;

savepoint no_confirmation;
update private.bim_workspaces set last_confirmation_id=null
where id='15800000-0000-4000-a000-000000000001';
select pg_temp.assume(:'owner');
set local role authenticated;
select public.get_project_tce_workspace(:'project') as without_confirmation \gset
select pg_temp.tce_verify(
  (:'without_confirmation'::jsonb)->>'accessEnabled'='true'
  and (:'without_confirmation'::jsonb)->>'canSave'='false'
  and (:'without_confirmation'::jsonb)->'warnings'='["bim_confirmation_missing"]'::jsonb
  and jsonb_array_length((:'without_confirmation'::jsonb)->'sources')=3
  and pg_temp.expect_state(format($q$select public.save_project_tce_revision(
    %L,2,2,%L,%L,%L,date '2026-12-16',%L::jsonb)$q$,
    :'project',:'source_fingerprint',:'quote_fingerprint','16800000-0000-4000-f000-000000000106',pg_temp.lines()),
    'P1604','TCE_BIM_UNCONFIRMED'),
  'unconfirmed BIM keeps reference quantities readable and blocks saving');
reset role;
rollback to no_confirmation;

savepoint switches;
update private.tce_settings set write_enabled=false where id;
select pg_temp.assume(:'owner');
set local role authenticated;
select public.get_project_tce_workspace(:'project') as write_stopped \gset
select pg_temp.tce_verify(
  (:'write_stopped'::jsonb)->>'canSave'='false'
  and (:'write_stopped'::jsonb)->>'saveBlockedReason'='write_closed'
  and pg_temp.expect_state(format($q$select public.save_project_tce_revision(
    %L,2,2,%L,%L,%L,date '2026-12-16',%L::jsonb)$q$,
    :'project',:'source_fingerprint',:'quote_fingerprint','16800000-0000-4000-f000-000000000107',pg_temp.lines()),
    '42501','TCE_WRITE_CLOSED'),
  'independent write stop preserves reading and blocks saving');
reset role;
update private.tce_settings set read_enabled=false where id;
select pg_temp.assume(:'owner');
set local role authenticated;
select pg_temp.tce_verify(public.get_project_tce_workspace(:'project') is null,
  'independent read stop hides costs');
reset role;
rollback to switches;

savepoint revoked;
update private.beta_organization_access set revoked_at=clock_timestamp()
where feature_key='tce_costing' and organization_id=:'owner';
select pg_temp.assume(:'owner');
set local role authenticated;
select pg_temp.tce_verify(
  public.get_project_tce_workspace(:'project') is null
  and pg_temp.expect_state(format($q$select public.save_project_tce_revision(
    %L,2,2,%L,%L,%L,date '2026-12-16',%L::jsonb)$q$,
    :'project',:'source_fingerprint',:'quote_fingerprint','16800000-0000-4000-f000-000000000108',pg_temp.lines()),
    '42501','TCE_ACCESS_CLOSED'),
  'commercial revocation closes read and write');
reset role;
rollback to revoked;

select pg_temp.tce_verify(
  pg_temp.expect_state(format('update public.estimates set estimate_number=%L where id=%L',
    'ALTERED',:'quote'),'P0001','Accepted estimates are immutable'),
  'accepted quote remains immutable');

savepoint option_quote;
insert into public.estimates(
  id,project_id,user_id,organization_id,estimate_kind,quote_status,estimate_number,
  categories,total_ht,total_tva,total_ttc,total_amount,is_active
) values (
  '16800000-0000-4000-b000-000000000002',:'project',:'owner',:'owner',
  'quote','draft','DEV-TCE-OPT',
  '[{"name":"Option synthétique","subtotal_ht":8397,"subtotal_tva":1679.40,"subtotal_ttc":10076.40,"items":[
    {"id":"16800000-0000-4000-c000-000000000101","code":"GO-01","poste":"Film sous dalle en option","quantity":69.12,"unit":"m²","unit_price_ht":100,"amount_ht":6912,"tva_percent":20,"tva_amount":1382.40,"amount_ttc":8294.40,"option":true},
    {"id":"16800000-0000-4000-c000-000000000102","code":"DB-01","poste":"Doublage sud","quantity":16,"unit":"m²","unit_price_ht":60,"amount_ht":960,"tva_percent":20,"tva_amount":192,"amount_ttc":1152,"option":false},
    {"id":"16800000-0000-4000-c000-000000000104","code":"EL-01","poste":"Appareillages","quantity":21,"unit":"u","unit_price_ht":25,"amount_ht":525,"tva_percent":20,"tva_amount":105,"amount_ttc":630,"option":false}
  ]}]'::jsonb,8397,1679.40,10076.40,10076.40,false
);
update public.estimates set quote_status='accepted'
where id='16800000-0000-4000-b000-000000000002';
update private.tce_workspaces set quote_id='16800000-0000-4000-b000-000000000002'
where id=:'workspace';
select pg_temp.assume(:'owner');
set local role authenticated;
select public.get_project_tce_workspace(:'project') as option_view \gset
select public.save_project_tce_revision(
  :'project',2,2,:'source_fingerprint',
  (:'option_view'::jsonb)->'quote'->>'fingerprint',
  '16800000-0000-4000-f000-000000000109',date '2026-12-16',pg_temp.lines()
) as option_save \gset
select public.get_project_tce_workspace(:'project') as option_after \gset
reset role;
select pg_temp.tce_verify(
  (:'option_view'::jsonb)->'quote'->'items'->0->>'option'='true'
  and (:'option_after'::jsonb)->'history'->2->'bindings' @>
    '[{"code":"GO-01","quoteItemId":null,"quoteQuantity":null,"quoteUnit":null},
      {"code":"DB-01","quoteItemId":"16800000-0000-4000-c000-000000000102"}]'::jsonb,
  'quote option flag is preserved and an option is never promoted to a primary binding');
rollback to option_quote;

insert into public.estimates(
  id,project_id,user_id,organization_id,estimate_kind,quote_status,estimate_number,
  categories,total_ht,total_tva,total_ttc,total_amount,is_active
) values (
  '16800000-0000-4000-b000-000000000003',:'project',:'owner',:'owner',
  'quote','draft','DEV-TCE-AMB',
  '[{"name":"Ambiguïté synthétique","subtotal_ht":2,"subtotal_tva":0.40,"subtotal_ttc":2.40,"items":[
    {"id":"16800000-0000-4000-c000-000000000201","code":"GO-01","poste":"Même code A","quantity":1,"unit":"m²","unit_price_ht":1,"amount_ht":1,"tva_percent":20,"tva_amount":0.20,"amount_ttc":1.20,"option":false},
    {"id":"16800000-0000-4000-c000-000000000202","code":"GO-01","poste":"Même code B","quantity":1,"unit":"m²","unit_price_ht":1,"amount_ht":1,"tva_percent":20,"tva_amount":0.20,"amount_ttc":1.20,"option":false}
  ]}]'::jsonb,2,0.40,2.40,2.40,false
);
update public.estimates set quote_status='accepted'
where id='16800000-0000-4000-b000-000000000003';
select pg_temp.tce_verify(
  private.tce_quote_snapshot('16800000-0000-4000-b000-000000000003') is null,
  'ambiguous duplicate quote codes close the view instead of selecting a line');

select pg_temp.assume(:'owner');
set local role authenticated;
do $$
declare i integer;
begin
  for i in 3..25 loop
    perform public.save_project_tce_revision(
      '13700000-0000-4000-9000-000000000002',i-1,2,
      '401a58e070a5a7fcb96a931df0e1e8a08edc2dee3bbc25a63715d0ecff8776f7',
      (public.get_project_tce_workspace('13700000-0000-4000-9000-000000000002')->'quote'->>'fingerprint'),
      md5('tce-history-'||i)::uuid,date '2026-12-16',pg_temp.lines()
    );
  end loop;
end $$;
select public.get_project_tce_workspace(:'project') as bounded_history \gset
reset role;
select pg_temp.tce_verify(
  (select count(*)=25 from private.tce_revisions where workspace_id=:'workspace')
  and jsonb_array_length((:'bounded_history'::jsonb)->'history')=24
  and (:'bounded_history'::jsonb)->'history'->0->>'revision'='2'
  and (:'bounded_history'::jsonb)->'history'->23->>'revision'='25',
  'all revisions persist while the latest 24 are returned oldest to newest');

select pg_temp.tce_verify(
  (select md5(to_jsonb(estimate)::text)=:'quote_before'
   from public.estimates estimate where id=:'quote')
  and (select count(*)=1 from private.bim_control_confirmations)
  and (select count(*)=25 from private.tce_revisions),
  'TCE writes no quote or BIM mutation and persists only private study inputs');

rollback;
