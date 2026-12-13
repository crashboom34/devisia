\set ON_ERROR_STOP on
\set starter '13700000-0000-4000-8000-000000000002'
\set member '13700000-0000-4000-8000-000000000005'
\set project '13700000-0000-4000-9000-000000000005'
\set valid_draft '13700000-0000-4000-a000-000000000005'
\set revoked_draft '13700000-0000-4000-a000-000000000006'

begin;
set local statement_timeout = '20s';

create function pg_temp.assert_case(passed boolean, label text) returns text language plpgsql as $$
begin
  if passed is distinct from true then raise exception 'Échec : %', label; end if;
  return 'OK ' || label;
end;
$$;

create function pg_temp.finalization_denied(draft_id uuid, actor_id uuid) returns boolean language plpgsql as $$
begin
  update public.estimates set estimate_kind='quote', total_amount=500
    where id=draft_id and user_id=actor_id and estimate_kind='preliminary';
  return false;
exception when insufficient_privilege then
  return sqlerrm = 'PRELIMINARY_QUOTE_MEMBERSHIP_REQUIRED';
end;
$$;

insert into public.projects(id, title, description, organization_id, user_id)
values (:'project', 'Chantier de test finalisation', 'Périmètre synthétique', :'starter', :'member');
insert into public.project_refinements(project_id, user_id, version)
values (:'project', :'member', 1);
insert into public.estimates(id, project_id, user_id, organization_id, estimate_kind, quote_status, is_active, estimate_data)
select draft, :'project', :'member', :'starter', 'preliminary', 'draft', false,
  '{"refinement_version":1,"project_description":"Périmètre synthétique","missing":[]}'::jsonb
from unnest(array[:'valid_draft'::uuid, :'revoked_draft'::uuid]) as seed(draft);
select md5(to_jsonb(e)::text) as revoked_before from public.estimates e where id=:'revoked_draft' \gset

-- End the commercial advantage while the user is still a member. The
-- conversion of an existing draft is a manual operation, even after expiry.
update private.beta_features set mode='beta' where feature_key='plans_metres';
update private.plan_measurement_settings set enabled=true where id;
insert into private.commercial_campaigns(name, action, feature_keys, organization_ids, tiers, target_mode,
  snapshot_organization_ids, starts_at, expires_at, actor_user_id, reason)
values ('Témoin finalisation après expiration', 'allow', array['plans_metres'], array[:'starter'::uuid], '{}', 'snapshot',
  array[:'starter'::uuid], clock_timestamp()-interval '7 days', clock_timestamp()-interval '1 second',
  '13700000-0000-4000-8000-000000000001', 'Avantage expiré avant revue manuelle');
select pg_temp.assert_case((private.commercial_feature_decision(:'starter','plans_metres',clock_timestamp()-interval '1 day')->>'enabled')::boolean
  and not (private.commercial_feature_decision(:'starter','plans_metres',clock_timestamp())->>'enabled')::boolean,
  '20a Avantage Plans expiré avec appartenance toujours valide');

set local role service_role;
update public.estimates set estimate_kind='quote', total_ht=100, total_tva=20, total_ttc=120, total_amount=120
  where id=:'valid_draft' and user_id=:'member' and estimate_kind='preliminary' and revision=0;
reset role;
select pg_temp.assert_case(estimate_kind='quote' and total_amount=120 and revision=1,
  '20b Finalisation manuelle autorisée pour le membre après échéance commerciale')
from public.estimates where id=:'valid_draft';

delete from public.organization_members where organization_id=:'starter' and user_id=:'member';
set local role service_role;
select pg_temp.assert_case(pg_temp.finalization_denied(:'revoked_draft', :'member'),
  '20c Ancien auteur refusé en 42501 à la frontière SQL utilisée par l’Edge historique');
reset role;
select pg_temp.assert_case(md5(to_jsonb(e)::text)=:'revoked_before',
  '20d Intégrité de chaque champ du brouillon après refus')
from public.estimates e where id=:'revoked_draft';
select pg_temp.assert_case(not has_function_privilege('authenticated', 'private.require_preliminary_quote_membership()', 'execute')
  and not has_function_privilege('anon', 'private.require_preliminary_quote_membership()', 'execute'),
  '20e Le contrôle interne est réservé au déclencheur SQL');

rollback;
