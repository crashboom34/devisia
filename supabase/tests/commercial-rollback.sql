\set ON_ERROR_STOP on
\set admin '13700000-0000-4000-8000-000000000001'
\set starter '13700000-0000-4000-8000-000000000002'
\set starter_project '13700000-0000-4000-9000-000000000002'
\set accepted '13700000-0000-4000-a000-000000000002'

begin;
set local statement_timeout = '30s';

create function pg_temp.assert_case(passed boolean, label text) returns text language plpgsql as $$
begin
  if passed is distinct from true then raise exception 'Échec : %', label; end if;
  return 'OK ' || label;
end;
$$;

create function pg_temp.assume(actor uuid) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'role', 'authenticated')::text, true);
$$;

create function pg_temp.apply_change(change jsonb, reason text) returns jsonb language sql as $$
  select public.apply_commercial_change_admin(change, public.preview_commercial_change_admin(change)->>'token', reason);
$$;

create function pg_temp.legacy_writes_denied(organization uuid) returns boolean language plpgsql as $$
begin
  begin
    perform public.set_beta_feature_mode_admin('plans_metres', 'closed', 'Mode ancien sous repli');
    return false;
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_beta_organization_access_admin('plans_metres', organization, false, 'Retrait ancien sous repli', null);
    return false;
  exception when insufficient_privilege then null;
  end;
  return true;
end;
$$;

select md5(to_jsonb(e)::text) as accepted_before from public.estimates e where id=:'accepted' \gset
update private.plan_measurement_settings set enabled=true where id;

select pg_temp.assume(:'admin');
set local role authenticated;
select pg_temp.apply_change('{"type":"mode","feature_key":"plans_metres","mode":"beta"}',
  'Activation isolée avant retour frontend') is not null;
select pg_temp.apply_change(jsonb_build_object('type','campaign','name','Témoin repli commercial','action','allow',
  'organization_ids',array[:'starter'::uuid],'tiers','[]'::jsonb,'feature_keys',array['plans_metres'],
  'target_mode','snapshot','expires_at',clock_timestamp()+interval '7 days'), 'Accès avant retour frontend') as granted \gset
select pg_temp.assume(:'starter');
select pg_temp.assert_case(public.get_organization_feature_access(:'starter_project','plans_metres'),
  '21a Campagne effective via le contrat serveur historique');
select pg_temp.assume(:'admin');
select pg_temp.assert_case(public.list_beta_access_admin() is not null and pg_temp.legacy_writes_denied(:'starter'),
  '21b Contrat de lecture V1.3.6 conservé, mutations anciennes refusées');

reset role;
select id as campaign from private.commercial_campaigns where name='Témoin repli commercial' \gset
set local role authenticated;
select pg_temp.apply_change(jsonb_build_object('type','campaign_revoke','id',:'campaign'::uuid),
  'Repli témoin révocation') is not null;
select pg_temp.assume(:'starter');
select pg_temp.assert_case(not public.get_organization_feature_access(:'starter_project','plans_metres'),
  '21c Accès retiré immédiatement via les RPC commerciales après repli');
select pg_temp.assume(:'admin');
select pg_temp.apply_change(jsonb_build_object('type','override','organization_id',:'starter'::uuid,
  'feature_keys',array['plans_metres'],'effect','allow'), 'Préparer un droit permanent pour le test de suspension') is not null;
select pg_temp.apply_change('{"type":"mode","feature_key":"plans_metres","mode":"closed"}',
  'Repli témoin suspension') is not null;
select pg_temp.assume(:'starter');
select pg_temp.assert_case(not public.get_organization_feature_access(:'starter_project','plans_metres'),
  '21d Suspension commerciale effective même avec une autorisation individuelle');

reset role;
select pg_temp.assert_case(exists (select from private.commercial_campaigns where id=:'campaign' and revoked_at is not null)
  and exists (select from private.beta_access_audit where action='campaign_revoked' and reason='Repli témoin révocation')
  and exists (select from private.beta_access_audit where action='feature_mode_changed' and reason='Repli témoin suspension')
  and exists (select from public.estimates e where id=:'accepted' and md5(to_jsonb(e)::text)=:'accepted_before'),
  '21e Campagne révoquée et audit conservés, devis accepté inchangé');

rollback;
