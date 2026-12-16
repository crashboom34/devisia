/*
  REVIEW-ONLY HOTFIX — DO NOT APPLY WITHOUT EXPLICIT AUTHORIZATION.

  This file is intentionally outside supabase/migrations and every migration
  profile. It is not part of the approved V1.3.8 batch from registry 64 to 71.

  Goal: make the historical switch_admin_plan RPC incapable of changing a
  subscription even if an obsolete client still calls its existing signature.
  Applying this file changes database function definition and grants. It needs
  a separately authorized window, target verification, fresh backup and tested
  rollback procedure. No production application is authorized by this file.
*/

BEGIN;

DO $guard$
DECLARE
  definition_sha256 text;
  matching_functions integer;
  argument_names text[];
  result_type regtype;
BEGIN
  SELECT count(*)::integer
  INTO matching_functions
  FROM pg_catalog.pg_proc procedure
  JOIN pg_catalog.pg_namespace namespace ON namespace.oid = procedure.pronamespace
  WHERE namespace.nspname = 'public'
    AND procedure.proname = 'switch_admin_plan';

  IF matching_functions <> 1 THEN
    RAISE EXCEPTION 'HOTFIX_PRECONDITION_FAILED:switch_admin_plan_overload_count:%', matching_functions;
  END IF;

  IF to_regprocedure('public.switch_admin_plan(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'HOTFIX_PRECONDITION_FAILED:switch_admin_plan_missing';
  END IF;

  SELECT
    pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
      pg_catalog.replace(pg_catalog.pg_get_functiondef(procedure.oid), E'\r\n', E'\n'), 'UTF8'
    )), 'hex'),
    procedure.proargnames,
    procedure.prorettype::regtype
  INTO definition_sha256, argument_names, result_type
  FROM pg_catalog.pg_proc procedure
  WHERE procedure.oid = 'public.switch_admin_plan(uuid,text)'::regprocedure;

  IF argument_names IS DISTINCT FROM ARRAY['p_user_id','p_tier_name']::text[]
    OR result_type IS DISTINCT FROM 'jsonb'::regtype THEN
    RAISE EXCEPTION 'HOTFIX_PRECONDITION_FAILED:unexpected_switch_admin_plan_contract';
  END IF;

  -- Accept only the reviewed original or the complete canonical replacement.
  IF definition_sha256 IS NULL OR definition_sha256 NOT IN (
    '748e0f0b3adb20c7822fb889fc0b6432f49994895d9436980020bf03ff89096c',
    '0071bf7ff3f0e9496f5e57391d1949550eec9eadc111475f17daa7df1dc6867e'
  ) THEN
    RAISE EXCEPTION 'HOTFIX_PRECONDITION_FAILED:unexpected_switch_admin_plan_sha256:%', definition_sha256;
  END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION public.switch_admin_plan(p_user_id uuid, p_tier_name text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
BEGIN
  -- PLAN_PREVIEW_READ_ONLY: compatibility response only; deliberately no DML.
  RETURN jsonb_build_object(
    'success', false,
    'error', 'La simulation d''offre est désactivée. Utilisez l''aperçu en lecture seule.'
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.switch_admin_plan(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION public.switch_admin_plan(uuid, text) IS
  'Neutralized historical RPC. Offer previews are read-only and never change subscriptions.';

DO $postcondition$
DECLARE
  definition text;
  is_security_definer boolean;
BEGIN
  SELECT pg_catalog.pg_get_functiondef(procedure.oid), procedure.prosecdef
  INTO definition, is_security_definer
  FROM pg_catalog.pg_proc procedure
  WHERE procedure.oid = 'public.switch_admin_plan(uuid,text)'::regprocedure;

  IF is_security_definer
    OR pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
      pg_catalog.replace(definition, E'\r\n', E'\n'), 'UTF8'
    )), 'hex') IS DISTINCT FROM '0071bf7ff3f0e9496f5e57391d1949550eec9eadc111475f17daa7df1dc6867e'
    OR pg_catalog.strpos(definition, 'user_subscriptions') > 0
    OR pg_catalog.has_function_privilege('anon', 'public.switch_admin_plan(uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.switch_admin_plan(uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('service_role', 'public.switch_admin_plan(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'HOTFIX_POSTCONDITION_FAILED:switch_admin_plan_not_neutralized';
  END IF;
END;
$postcondition$;

COMMIT;
