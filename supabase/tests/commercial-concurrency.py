"""Exercise commercial confirmation, lease expiry and membership on independent PostgreSQL sessions."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import runpy
import subprocess
import time
from uuid import UUID, uuid4


PostgreSQL = runpy.run_path(str(Path(__file__).with_name('commercial-rehearse.py')))['PostgreSQL']
ADMIN = '13700000-0000-4000-8000-000000000001'
STARTER = '13700000-0000-4000-8000-000000000002'
MEMBER = '13700000-0000-4000-8000-000000000005'
ACCEPTED = '13700000-0000-4000-a000-000000000002'
ROLE = f"""
set role authenticated;
set request.jwt.claims to '{{"sub":"{ADMIN}","role":"authenticated"}}';
set statement_timeout to '20s';
"""
SERVICE_ROLE = """
set role service_role;
set request.jwt.claims to '{"role":"service_role"}';
set statement_timeout to '20s';
"""


def one_line(pg, database, sql):
    return pg.run(database, sql=sql, capture=True).stdout.strip()


def wait_for_lock(pg, database, competing, waiter, holder):
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline and not competing.done():
        result = one_line(pg, database, f"""
          select exists (
            select from pg_stat_activity waiter
            join pg_stat_activity holder on holder.pid=any(pg_blocking_pids(waiter.pid))
            where waiter.application_name='{waiter}'
              and holder.application_name='{holder}'
              and waiter.wait_event_type='Lock'
          );
        """)
        if result == 't':
            return True
        time.sleep(0.06)
    return False


def apply_sql(change, token, reason):
    if not re.fullmatch(r'[A-Za-z0-9_:.-]{20,512}', token):
        raise RuntimeError(f'Unexpected preview token format: {token!r}')
    return f"select public.apply_commercial_change_admin('{change}'::jsonb,'{token}','{reason}');"


def prove_conflict(pg, database):
    first_change = json.dumps({'type': 'override', 'organization_id': STARTER, 'feature_keys': ['plans_metres'], 'effect': 'deny'})
    second_change = json.dumps({'type': 'override', 'organization_id': STARTER, 'feature_keys': ['plans_metres'], 'effect': 'allow'})
    first_token, second_token = one_line(pg, database, f"""
      {ROLE}
      select public.preview_commercial_change_admin('{first_change}'::jsonb)->>'token';
      select public.preview_commercial_change_admin('{second_change}'::jsonb)->>'token';
    """).splitlines()
    command = [*pg.args, '-d', database, '-f', '-']
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          env={**pg.environment, 'PGAPPNAME': 'commercial-race-writer'}, encoding='utf-8') as writer:
        writer.stdin.write(f"{ROLE}\nbegin;\n{apply_sql(first_change, first_token, 'Témoin concurrence A')}\n\\echo LOCK_HELD\n")
        writer.stdin.flush()
        while True:
            line = writer.stdout.readline()
            if line.strip() == 'LOCK_HELD':
                break
            if not line:
                raise RuntimeError(f'Writer exited before locking: {writer.stderr.read()}')

        second_sql = f"\\set VERBOSITY verbose\n{ROLE}\n{apply_sql(second_change, second_token, 'Témoin concurrence B')}\n"
        with ThreadPoolExecutor(max_workers=1) as pool:
            competing = pool.submit(pg.run, database, sql=second_sql, capture=True, application='commercial-race-contender', check=False)
            try:
                saw_blocker = wait_for_lock(pg, database, competing, 'commercial-race-contender', 'commercial-race-writer')
            finally:
                writer.stdin.write('commit;\n\\q\n')
                writer.stdin.flush()
                if writer.wait(timeout=10):
                    raise RuntimeError(f'Writer failed: {writer.stderr.read()}')
            result = competing.result(timeout=12)
    if not saw_blocker or result.returncode == 0 or '40001:' not in result.stderr:
        raise RuntimeError(f'Expected an observed PostgreSQL lock followed by SQLSTATE 40001: {result.stderr}')

    retained = one_line(pg, database, f"""
      select private.commercial_feature_decision('{STARTER}'::uuid,'plans_metres',clock_timestamp())->>'source';
      select count(*) from private.beta_access_audit where reason='Témoin concurrence A';
      select count(*) from private.beta_access_audit where reason='Témoin concurrence B';
    """).splitlines()
    if retained != ['individual_deny', '1', '0']:
        raise RuntimeError(f'Expected one persisted and audited winner, got {retained}')
    print('OK 15 Deux connexions concurrentes : attente SQL observée, gagnant audité, aperçu périmé refusé en 40001.')


def prove_bonus_lease_expiry(pg, database):
    old_request, new_request = uuid4(), uuid4()
    old_slot = json.loads(one_line(pg, database, f"""
      insert into private.monthly_estimate_slots(request_id,user_id,period_start,status,expires_at)
      select gen_random_uuid(), organization_user.user_id, month.period_start, 'reserved', clock_timestamp()+interval '10 minutes'
      from (values ('{STARTER}'::uuid),('{MEMBER}'::uuid)) organization_user(user_id)
      cross join lateral (select date_trunc('month',clock_timestamp() at time zone 'UTC')::date) month(period_start)
      cross join lateral generate_series(1, coalesce((select t.max_projects_per_month
        from public.user_subscriptions s join public.subscription_tiers t on t.id=s.tier_id
        where s.user_id=organization_user.user_id and s.status='active'),10) -
        (select count(*)::integer from public.estimates e where e.user_id=organization_user.user_id
          and e.created_at>=month.period_start::timestamp at time zone 'UTC'));
      {ROLE}
      select jsonb_build_object('type','campaign','name','Créneau bonus de concurrence','action','quota_bonus',
        'organization_ids',array['{STARTER}'::uuid],'tiers','[]'::jsonb,'feature_keys','[]'::jsonb,
        'target_mode','snapshot','quota_key','ai_estimate_generations','quota_bonus',1) as campaign \\gset
      select public.preview_commercial_change_admin(:'campaign')->>'token' as token \\gset
      select public.apply_commercial_change_admin(:'campaign',:'token','Témoin expiration de réservation') as applied \\gset
      reset role;
      {SERVICE_ROLE}
      select public.reserve_monthly_estimate_slot_for_organization('{old_request}','{STARTER}','{STARTER}',900);
    """))
    if not old_slot.get('allowed'):
        raise RuntimeError(f'The first user could not reserve the bonus slot: {old_slot}')
    lease = UUID(old_slot['lease_token'])
    reservation = UUID(old_slot['reservation_id'])

    command = [*pg.args, '-d', database, '-f', '-']
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          env={**pg.environment, 'PGAPPNAME': 'commercial-quota-old-transaction'}, encoding='utf-8') as writer:
        writer.stdin.write(f'\\set VERBOSITY verbose\n{SERVICE_ROLE}\nbegin;\nselect transaction_timestamp();\n')
        writer.stdin.flush()
        started = writer.stdout.readline().strip()
        if not started:
            raise RuntimeError(f'Could not start the older transaction: {writer.stderr.read()}')

        # Shorten the synthetic lease after opening the older transaction. The new
        # reservation runs on a separate connection after the persisted deadline.
        new_slot = json.loads(one_line(pg, database, f"""
          update private.monthly_estimate_slots set expires_at=clock_timestamp()+interval '1 second'
            where id='{reservation}' and commercial_bonus returning expires_at as expires \\gset
          select pg_sleep(greatest(0,extract(epoch from (:'expires'::timestamptz-clock_timestamp())))+0.05) as waited \\gset
          {SERVICE_ROLE}
          select public.reserve_monthly_estimate_slot_for_organization('{new_request}','{MEMBER}','{STARTER}',900);
        """))
        if not new_slot.get('allowed'):
            raise RuntimeError(f'The second user could not reserve the bonus after expiry: {new_slot}')

        attempt = f"select private.finalize_monthly_estimate_slot('{old_request}','{STARTER}','{lease}','{ACCEPTED}');\ncommit;\n"
        _, error = writer.communicate(attempt, timeout=25)
    if writer.returncode == 0 or 'P0001:' not in error:
        raise RuntimeError(f'Expired bonus finalized from the older transaction: {error}')

    retained = one_line(pg, database, f"""
      select exists (select from private.monthly_estimate_slots where request_id='{old_request}' and status<>'finalized')
        and exists (select from private.monthly_estimate_slots where request_id='{new_request}' and commercial_bonus and status='reserved')
        and private.commercial_quota_usage('{STARTER}','ai_estimate_generations',clock_timestamp())=1;
    """)
    if retained != 't':
        raise RuntimeError('Expected exactly one usable bonus slot after the second reservation')
    print('OK 13i Deux membres et bail expiré : une seule réservation bonus valide, finalisation périmée refusée en P0001.')


def prove_finalization_revocation_race(pg, database):
    project, draft = uuid4(), uuid4()
    before = one_line(pg, database, f"""
      insert into public.projects(id,title,user_id,organization_id)
      values ('{project}','Témoin finalisation concurrente','{MEMBER}','{STARTER}');
      insert into public.estimates(id,project_id,user_id,organization_id,estimate_kind,quote_status,is_active)
      values ('{draft}','{project}','{MEMBER}','{STARTER}','preliminary','draft',false);
      select md5(to_jsonb(e)::text) from public.estimates e where id='{draft}';
    """)
    command = [*pg.args, '-d', database, '-f', '-']
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          env={**pg.environment, 'PGAPPNAME': 'commercial-membership-revocation'}, encoding='utf-8') as writer:
        writer.stdin.write(f"""
          begin;
          delete from public.organization_members where organization_id='{STARTER}' and user_id='{MEMBER}'
          returning 'LOCK_HELD';
        """)
        writer.stdin.flush()
        if writer.stdout.readline().strip() != 'LOCK_HELD':
            _, writer_error = writer.communicate('rollback;\n', timeout=10)
            raise RuntimeError(f'Membership removal did not lock: {writer_error}')

        attempt = f"""\\set VERBOSITY verbose
          {SERVICE_ROLE}
          update public.estimates set estimate_kind='quote', total_amount=500
          where id='{draft}' and user_id='{MEMBER}' and estimate_kind='preliminary' and revision=0;
        """
        with ThreadPoolExecutor(max_workers=1) as pool:
            competing = pool.submit(pg.run, database, sql=attempt, capture=True, application='commercial-manual-finalization', check=False)
            try:
                saw_blocker = wait_for_lock(pg, database, competing, 'commercial-manual-finalization', 'commercial-membership-revocation')
            finally:
                _, writer_error = writer.communicate('commit;\n', timeout=10)
                if writer.returncode:
                    raise RuntimeError(f'Membership removal failed: {writer_error}')
            result = competing.result(timeout=12)
    if not saw_blocker or result.returncode == 0 or '42501: PRELIMINARY_QUOTE_MEMBERSHIP_REQUIRED' not in result.stderr:
        raise RuntimeError(f'Expected membership lock then refusal after revocation: {result.stderr}')

    after = one_line(pg, database, f"select md5(to_jsonb(e)::text) from public.estimates e where id='{draft}';")
    if before != after:
        raise RuntimeError('Rejected concurrent finalization changed the draft')
    print('OK 20f Révocation concurrente : attente sur l’appartenance observée, écriture refusée en 42501, brouillon intact.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, required=True)
    parser.add_argument('--user', default='postgres')
    parser.add_argument('--psql', default='psql')
    parser.add_argument('--name', required=True)
    parser.add_argument('--quota-expiry-only', action='store_true')
    options = parser.parse_args()
    if not re.fullmatch(r'devisia137_[a-z][a-z0-9_]{0,40}', options.name):
        parser.error('Use a disposable rehearsal database whose name begins with devisia137_')
    pg = PostgreSQL(options.psql, options.port, options.user)
    if not options.quota_expiry_only:
        prove_conflict(pg, options.name)
    prove_bonus_lease_expiry(pg, options.name)
    if not options.quota_expiry_only:
        prove_finalization_revocation_race(pg, options.name)


if __name__ == '__main__':
    main()
