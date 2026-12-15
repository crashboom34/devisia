-- Beta administration must resolve the super admin helper as production defines it.
--
-- Production only exposes public.is_super_admin() without arguments (it checks auth.uid()).
-- 20261206110000_organization_beta_access called public.is_super_admin(actor), which only
-- exists in the test fixture: on a production-derived schema every Beta administration RPC
-- failed with 42883 (closed, no access granted). The zero-argument call resolves on both
-- schemas because the fixture overload defaults its parameter to auth.uid().
create or replace function private.assert_beta_access_admin()
returns uuid language plpgsql stable set search_path='' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or not public.is_super_admin() then
    raise exception 'Super admin required' using errcode='42501';
  end if;
  return actor;
end;
$$;
revoke all on function private.assert_beta_access_admin() from public,anon,authenticated,service_role;
