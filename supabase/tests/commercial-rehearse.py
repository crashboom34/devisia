"""Run the commercial SQL qualification on a disposable local PostgreSQL 17 cluster."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys


TESTS = Path(__file__).resolve().parent
REPO = TESTS.parents[1]
MIGRATIONS = TESTS.parent / 'migrations'
HISTORICAL_GAPS = ['20251024111843', '20251025091431']
BASE_REPLACEMENT = ['20260207110130', '20260207110206']
CANDIDATE_VERSIONS = ['20261213130000', '20261213131000', '20261213160000']
WORKSPACE_VERSIONS = ['20261214080000', '20261214081000', '20261214092000', '20261214100000',
                      '20261214103000', '20261214110000', '20261214113000']
CONSOLIDATION_VERSIONS = ['20261221120000', '20261221130000', '20261221140000', '20261221150000',
                          '20261222100000', '20261222110000']
EXCLUDED = ['20261123140000', '20261212171405']
SUPER_ADMIN_FIXTURE = """
alter function public.is_super_admin(uuid) rename to fixture_old_is_super_admin;
revoke all on function public.fixture_old_is_super_admin(uuid) from public;
grant execute on function public.fixture_old_is_super_admin(uuid) to authenticated, service_role;
create function public.is_super_admin() returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists(select from public.admin_users where user_id=auth.uid() and role='super_admin');
$$;
"""


class PostgreSQL:
    def __init__(self, psql, port, user):
        self.args = [psql, '-X', '-qAt', '-h', '127.0.0.1', '-p', str(port), '-U', user,
                     '-v', 'ON_ERROR_STOP=1', '-w']
        self.environment = {**os.environ, 'PGCLIENTENCODING': 'UTF8', 'PGSSLMODE': 'disable'}

    def run(self, database, *, sql=None, path=None, capture=False, application='commercial-rehearsal', check=True):
        args = [*self.args, '-d', database, '-f', str(path) if path else '-']
        return subprocess.run(args, input=sql, encoding='utf-8', check=check,
                              capture_output=capture, timeout=90,
                              env={**self.environment, 'PGAPPNAME': application})

    def clone(self, database, source):
        self.run('postgres', sql=f'create database {database} template {source};')


def historical_sql(version, source):
    sql = source.read_text(encoding='utf-8')
    # The replacement early schema already contains some historical policies.
    sql = re.sub(r'(CREATE\s+POLICY\s+("[^"]+")\s+ON\s+([\w.]+))',
                 r'DROP POLICY IF EXISTS \2 ON \3;\n\1', sql, flags=re.IGNORECASE)
    if version == '20251107112820':
        sql = ('drop function if exists public.set_active_estimate(uuid,uuid);\n'
               'drop function if exists public.get_estimate_history(uuid);\n' + sql)
    if version == '20251130134622':
        sql = 'update public.subscription_tiers set tier_level=null;\n' + sql
    return sql


def apply_baseline(pg, database, sources):
    profiles = json.loads((REPO / 'scripts/backup/migration_profiles.json').read_text(encoding='utf-8'))['profiles']
    versions = profiles['candidate_plans_v1_3_6_quote_documents']['versions']
    if (len(versions) != 61 or set(versions) & set(EXCLUDED)
            or [version for version in versions if version not in sources] != HISTORICAL_GAPS):
        raise RuntimeError('Unexpected V1.3.6 baseline profile')
    if profiles['candidate_commercial_v1_3_7_batch']['versions'] != versions + CANDIDATE_VERSIONS:
        raise RuntimeError('Unexpected V1.3.7 batch profile')
    pg.clone(database, 'template0')
    pg.run(database, path=TESTS / 'commercial-bootstrap.sql')
    print('Synthetic baseline: two historical versions replaced; 59 present in the repository.', flush=True)
    for version in BASE_REPLACEMENT + [v for v in versions if v in sources]:
        if version < BASE_REPLACEMENT[0]:
            pg.run(database, sql=historical_sql(version, sources[version]))
        else:
            if version == '20260922173408':
                # The production helper has a zero-argument signature. Keep the synthetic
                # policies bound to their previous OID when replacing the default overload.
                pg.run(database, sql=SUPER_ADMIN_FIXTURE)
            pg.run(database, path=sources[version])
        print(f'Applied {version}', flush=True)
    pg.run(database, path=TESTS / 'commercial-fixtures.sql')


def prepare_browser(pg, database):
    pg.run(database, sql="""
      update private.plan_measurement_settings set enabled=true where id;
      update private.beta_features set mode='beta' where available and feature_key in
        ('plans_metres','plans_refinement','plans_purchasing','plans_3d');
    """)
    print(f'Browser fixture ready in {database}', flush=True)


def historical_fingerprints(pg, database):
    return pg.run(database, capture=True, sql="""
      select md5(string_agg(to_jsonb(e)::text,'' order by id)) from public.estimates e;
      select md5(string_agg(to_jsonb(s)::text,'' order by id)) from public.user_subscriptions s;
      select md5(string_agg(to_jsonb(t)::text,'' order by id)) from public.subscription_tiers t;
      select md5(string_agg(to_jsonb(b)::text,'' order by id)) from public.ai_budget_limits b;
    """).stdout


def commercial_contract(pg, database):
    return pg.run(database, capture=True, sql="""
      select (to_jsonb(p)-'prosrc'-'prosqlbody')::text from pg_proc p
        where p.oid='private.commercial_impact_state(uuid[],timestamptz)'::regprocedure;
      select pg_get_functiondef('public.preview_commercial_change_admin(jsonb)'::regprocedure);
      select pg_get_functiondef('public.apply_commercial_change_admin(jsonb,text,text)'::regprocedure);
      select pg_get_functiondef('private.commercial_run_change(jsonb,text,text,boolean)'::regprocedure);
    """).stdout


def check_quota_prerequisites(pg, workspace, source):
    """Alter only disposable transactions. A closed connection rolls them back on rejection."""
    for mutation, error in (
        ("alter table public.projects disable trigger enforce_workspace_project_limit",
         "WORKSPACE_PROJECT_GUARD_PREREQUISITE_MISSING"),
        ("alter table public.projects disable trigger normalize_projects_organization",
         "WORKSPACE_PROJECT_GUARD_PREREQUISITE_MISSING"),
        ("drop trigger admit_workspace_projects on public.projects; "
         "create trigger admit_workspace_projects after insert on public.projects "
         "for each row execute function private.admit_workspace_projects()",
         "WORKSPACE_PROJECT_GUARD_PREREQUISITE_MISSING"),
        ("insert into private.workspace_project_limit_periods(actor_id,period_start,baseline_used) "
         "select id,date '2026-01-01',1 from auth.users limit 1",
         "WORKSPACE_PROJECT_LEDGER_REVIEW_REQUIRED"),
    ):
        response = pg.run(workspace, sql=f"begin;\n{mutation};\n{source.read_text(encoding='utf-8')}\nrollback;",
                          capture=True, check=False)
        if response.returncode == 0 or error not in response.stderr:
            raise RuntimeError(f"Expected {error} for {mutation[:65]}")
    print('OK V1.3.8 Reject disabled or altered triggers and a populated checkpoint ledger.', flush=True)


def rehearse_workspace(pg, database, sources):
    """Clone the exact synthetic V1.3.7 schema, preserving its original test oracles."""
    profiles = json.loads((REPO / 'scripts/backup/migration_profiles.json').read_text(encoding='utf-8'))['profiles']
    versions = profiles['candidate_commercial_v1_3_7_batch']['versions'] + WORKSPACE_VERSIONS
    if (profiles['candidate_workspace_v1_3_8']['versions'] != versions[:-1]
            or profiles['candidate_workspace_v1_3_8_quota_separated']['versions'] != versions
            or set(versions) & set(EXCLUDED)):
        raise RuntimeError('Unexpected V1.3.8 workspace profile')
    workspace = database + '_workspace'
    queue = database + '_queue'
    pg.clone(workspace, database)
    before = historical_fingerprints(pg, workspace)
    contract = commercial_contract(pg, workspace)
    check = """
      select md5(string_agg((to_jsonb(m)-'catalog_category'-'updated_at')::text,'' order by id))
        from public.ai_models m;
      select md5(string_agg(to_jsonb(p)::text,'' order by id)) from public.ai_budget_reservations p;
      select md5(string_agg(to_jsonb(p)::text,'' order by id)) from public.ai_usage_events p;
      select md5(string_agg(to_jsonb(p)::text,'' order by id)) from public.ai_system_settings p;
      select md5(string_agg(to_jsonb(p)::text,'' order by feature_key,tier_id)) from public.feature_entitlements p;
      select md5(string_agg(to_jsonb(p)::text,'' order by id)) from public.plan_ai_policies p;
      select md5(string_agg(to_jsonb(p)::text,'' order by tier_id,model_id)) from public.subscription_tier_ai_models p;
    """
    guards = pg.run(workspace, sql=check, capture=True).stdout
    for version in WORKSPACE_VERSIONS:
        source = sources[version]
        digest = hashlib.sha256(source.read_bytes()).hexdigest()
        if version == '20261214113000':
            check_quota_prerequisites(pg, workspace, source)
        # Exercise the actual migration bytes without supplying transaction
        # boundaries that the hosted CLI does not guarantee (SQLSTATE 25P01).
        pg.run(workspace, path=source)
        if hashlib.sha256(source.read_bytes()).hexdigest() != digest:
            raise RuntimeError(f'Migration {version} changed during qualification')
        print(f'Applied {version} SHA-256 {digest}', flush=True)
    if (historical_fingerprints(pg, workspace) != before or commercial_contract(pg, workspace) != contract
            or pg.run(workspace, sql=check, capture=True).stdout != guards):
        raise RuntimeError('Unexpected historical, commercial or AI mutation')
    print('OK V1.3.8 Seven migrations preserve history, activation, usage, reservations, budgets and offers.', flush=True)
    pg.run(workspace, path=TESTS / 'workspace-tools.sql')
    pg.run(workspace, path=TESTS / 'workspace-guards.sql')
    pg.run(workspace, path=TESTS / 'workspace-routing.sql')
    pg.run(workspace, path=TESTS / 'workspace-project-limits.sql')
    project_limits = database + '_project_limits'
    pg.clone(project_limits, workspace)
    races = runpy.run_path(str(TESTS / 'commercial-concurrency.py'))
    races['prove_project_limit'](pg, project_limits)
    pg.clone(queue, workspace)
    pg.run(queue, path=REPO / 'tests/sql/plan-scan-jobs.sql')
    print('OK V1.3.8 Scanner queue, ownership, leases, quarantine and heartbeat.', flush=True)


def rehearse_consolidation(pg, database, sources):
    """V2.1 to V2.6 together: the four quote migrations, then the two that protect
    internal costs, on the real 71-version chain."""
    profiles = json.loads((REPO / 'scripts/backup/migration_profiles.json').read_text(encoding='utf-8'))['profiles']
    if (profiles['candidate_consolidation_v2_6']['versions']
            != profiles['candidate_workspace_v1_3_8_quota_separated']['versions'] + CONSOLIDATION_VERSIONS):
        raise RuntimeError('Unexpected V2.6 consolidation profile')
    consolidation = database + '_consolidation'
    pg.clone(consolidation, database + '_workspace')
    before = historical_fingerprints(pg, consolidation)
    for version in CONSOLIDATION_VERSIONS:
        pg.run(consolidation, path=sources[version])
        print(f'Applied {version} SHA-256 {hashlib.sha256(sources[version].read_bytes()).hexdigest()}', flush=True)
    if historical_fingerprints(pg, consolidation) != before:
        raise RuntimeError('The consolidation changed historical quotes, subscriptions, tiers or budget limits')
    print('OK V2.6 Six migrations preserve historical rows.', flush=True)
    for checks in ('consolidation-v26.sql', 'confidentiality-v26.sql', 'cost-coverage-v26.sql'):
        pg.run(consolidation, path=TESTS / checks)
    runpy.run_path(str(TESTS / 'consolidation-concurrency.py'))['run'](pg, consolidation)
    runpy.run_path(str(TESTS / 'quote_cost_diagnostic.py'))['run'](pg, consolidation)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, required=True)
    parser.add_argument('--user', default='postgres')
    parser.add_argument('--psql', default='psql')
    parser.add_argument('--name', default='devisia137_ci', help='Fresh database name, starting with devisia137_')
    parser.add_argument('--prepare-only', action='store_true', help='Prepare a synthetic database for browser qualification')
    parser.add_argument('--with-browser', action='store_true', help='Also prepare separate desktop and mobile browser databases')
    parser.add_argument('--workspace', action='store_true', help='Test the additive V1.3.8 migrations on separate, fresh clones')
    parser.add_argument('--browser-name', default='devisia137_ui', help='Fresh desktop database name; mobile adds _mobile')
    options = parser.parse_args()
    database_name = r'devisia137_[a-z][a-z0-9_]{0,40}'
    if not (1 <= options.port <= 65535) or not all(re.fullmatch(database_name, name)
                                                 for name in (options.name, options.browser_name)):
        parser.error('Use a valid local port and a fresh name beginning with devisia137_')
    browser_databases = (options.browser_name, f'{options.browser_name}_mobile')
    if options.with_browser and set(browser_databases) & {options.name, f'{options.name}_base'}:
        parser.error('The browser databases must have separate names')

    pg = PostgreSQL(options.psql, options.port, options.user)
    server = pg.run('postgres', sql="select current_setting('server_version_num'),inet_server_addr();", capture=True).stdout.strip()
    version_number, address = server.split('|')
    if not (170000 <= int(version_number) < 180000) or address != '127.0.0.1':
        raise RuntimeError(f'Local PostgreSQL 17 required, got {server}')
    sources = {path.name[:14]: path for path in MIGRATIONS.glob('*.sql')}
    baseline = f'{options.name}_base'
    apply_baseline(pg, baseline, sources)
    before = historical_fingerprints(pg, baseline)
    pg.clone(options.name, baseline)
    for version in CANDIDATE_VERSIONS:
        if version in EXCLUDED:
            raise RuntimeError(f'Forbidden migration {version}')
        source = sources[version]
        fingerprint = hashlib.sha256(source.read_bytes()).hexdigest()
        if version == CANDIDATE_VERSIONS[-1]:
            definition = pg.run(options.name, capture=True, sql="""
              select pg_get_functiondef('private.commercial_impact_state(uuid[],timestamptz)'::regprocedure);
            """).stdout.strip()
            reference = definition.replace('private.commercial_impact_state(', 'pg_temp.commercial_impact_reference(', 1)
            if reference == definition:
                raise RuntimeError('The reference impact function could not be separated from the candidate')
            contract = commercial_contract(pg, options.name)
        pg.run(options.name, path=source)
        if hashlib.sha256(source.read_bytes()).hexdigest() != fingerprint:
            raise RuntimeError(f'Migration {version} changed during qualification')
        print(f'Applied {version} SHA-256 {fingerprint}', flush=True)
    if commercial_contract(pg, options.name) != contract:
        raise RuntimeError('Impact migration changed the private function signature, privileges or confirmation workflow')
    print('OK 22a Signature SQL, propriétaire, ACL, contrôle et RPC de confirmation conservés.', flush=True)
    if historical_fingerprints(pg, options.name) != before:
        raise RuntimeError('The candidate changed historical quotes, subscriptions, tiers or budget limits')
    print('OK Historical quotes, subscriptions, tier prices and AI limits unchanged by the candidate migrations.', flush=True)

    if options.workspace:
        rehearse_workspace(pg, options.name, sources)
        rehearse_consolidation(pg, options.name, sources)

    if options.with_browser:
        for browser_db in browser_databases:
            pg.clone(browser_db, options.name)
            prepare_browser(pg, browser_db)

    if options.prepare_only:
        prepare_browser(pg, options.name)
        return

    equivalence_tests = (TESTS / 'commercial-impact-equivalence.sql').read_text(encoding='utf-8')
    pg.run(options.name, sql=f'{reference};\n{equivalence_tests}')
    pg.run(options.name, path=TESTS / 'commercial-finalize.sql')
    pg.run(options.name, path=TESTS / 'commercial-rollback.sql')
    pg.run(options.name, path=TESTS / 'commercial-access.sql')
    pg.run(options.name, path=TESTS / 'commercial-quota.sql')
    subprocess.run([sys.executable, str(TESTS / 'commercial-concurrency.py'), '--psql', options.psql,
                    '--port', str(options.port), '--user', options.user, '--name', options.name], check=True)


if __name__ == '__main__':
    main()
