/*
  REVUE UNIQUEMENT — fichier hors supabase/migrations.

  Ce script ne doit être appliqué qu'après :
  - une recette PostgREST sur une copie Supabase ;
  - une autorisation explicite de migration ;
  - la vérification que les ACL de précondition correspondent encore.

  Le fichier finit toujours par ROLLBACK. Il vérifie le correctif sans
  modifier durablement la base ciblée.
*/

begin;

do $precondition$
declare
  view_name text;
  privilege_name text;
begin
  foreach view_name in array array[
    'public.public_subscription_plans',
    'public.admin_subscription_tier_models'
  ] loop
    if to_regclass(view_name) is null then
      raise exception 'Vue attendue absente : %', view_name;
    end if;

    if (
      select object.relkind
      from pg_class object
      where object.oid = to_regclass(view_name)
    ) <> 'v' then
      raise exception 'Objet attendu non conforme : % doit être une vue', view_name;
    end if;

    if not has_table_privilege('authenticated', view_name, 'SELECT') then
      raise exception 'Lecture authenticated absente : %', view_name;
    end if;

    foreach privilege_name in array array['INSERT', 'UPDATE', 'DELETE'] loop
      if not has_table_privilege('authenticated', view_name, privilege_name) then
        raise exception 'ACL de référence différente : authenticated sans % sur %',
          privilege_name, view_name;
      end if;
      if has_table_privilege('anon', view_name, privilege_name) then
        raise exception 'ACL de référence différente : anon possède % sur %',
          privilege_name, view_name;
      end if;
    end loop;
  end loop;

  if not has_table_privilege(
    'anon',
    'public.public_subscription_plans',
    'SELECT'
  ) then
    raise exception 'Lecture publique des tarifs absente';
  end if;
end;
$precondition$;

revoke insert, update, delete
  on public.public_subscription_plans,
     public.admin_subscription_tier_models
  from authenticated;

do $postcondition$
declare
  view_name text;
  privilege_name text;
begin
  foreach view_name in array array[
    'public.public_subscription_plans',
    'public.admin_subscription_tier_models'
  ] loop
    if not has_table_privilege('authenticated', view_name, 'SELECT') then
      raise exception 'Régression : SELECT authenticated retiré sur %', view_name;
    end if;

    foreach privilege_name in array array['INSERT', 'UPDATE', 'DELETE'] loop
      if has_table_privilege('authenticated', view_name, privilege_name) then
        raise exception 'Privilège résiduel : authenticated conserve % sur %',
          privilege_name, view_name;
      end if;
    end loop;
  end loop;

  if not has_table_privilege(
    'anon',
    'public.public_subscription_plans',
    'SELECT'
  ) then
    raise exception 'Régression : lecture publique des tarifs retirée';
  end if;
end;
$postcondition$;

rollback;
