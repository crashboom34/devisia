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
BUSINESS = '13700000-0000-4000-8000-000000000003'
ADMIN_2 = '13700000-0000-4000-8000-000000000006'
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


def user_session(user_id):
    claims = json.dumps({'sub': user_id, 'role': 'authenticated'})
    return f"set role authenticated; set request.jwt.claims to '{claims}'; set statement_timeout to '8s';"


def preview_sql(change):
    return f"select public.preview_commercial_change_admin('{change}'::jsonb);"


def preview(pg, database, actor, change):
    return json.loads(one_line(pg, database, f'{user_session(actor)}\n{preview_sql(change)}'))


def expect_stale(result):
    if result.returncode == 0 or '40001:' not in result.stderr:
        raise RuntimeError(f'Expected SQLSTATE 40001 for the outdated confirmation: {result.stderr}')


def commit_while_confirmation_waits(pg, database, writer_sql, contender_sql, while_blocked=None,
                                    check_result=expect_stale):
    command = [*pg.args, '-d', database, '-f', '-']
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          env={**pg.environment, 'PGAPPNAME': 'commercial-race-writer'}, encoding='utf-8') as writer:
        writer.stdin.write(f"begin;\n{writer_sql}\n\\echo LOCK_HELD\n")
        writer.stdin.flush()
        while True:
            line = writer.stdout.readline()
            if line.strip() == 'LOCK_HELD':
                break
            if not line:
                raise RuntimeError(f'Writer exited before locking: {writer.stderr.read()}')

        with ThreadPoolExecutor(max_workers=1) as pool:
            competing = pool.submit(pg.run, database, sql=f'\\set VERBOSITY verbose\n{contender_sql}',
                                    capture=True, application='commercial-race-contender', check=False)
            try:
                if not wait_for_lock(pg, database, competing, 'commercial-race-contender', 'commercial-race-writer'):
                    raise RuntimeError('Expected the confirmation to wait on the first transaction')
                if while_blocked is not None:
                    while_blocked()
            finally:
                _, writer_error = writer.communicate('commit;\n', timeout=10)
                if writer.returncode:
                    raise RuntimeError(f'Writer failed: {writer_error}')
            result = competing.result(timeout=12)
    check_result(result)


def prove_project_limit(pg, database):
    """Create two projects concurrently while the separate AI quota is full."""
    if not re.fullmatch(r'devisia137_[a-z0-9_]+_project_limits', database):
        raise RuntimeError('Project race requires the separate synthetic clone')
    if one_line(pg, database, "select inet_server_addr()='127.0.0.1'::inet;") != 't':
        raise RuntimeError('Project race requires loopback')
    read = f"select public.check_project_limit('{STARTER}'::uuid);"
    actor = user_session(STARTER)
    count = f"select count(*) from public.projects where user_id='{STARTER}';"
    untouched = """
      select count(*) from private.monthly_estimate_slots;
      select count(*) from public.estimates;
      select count(*) from public.ai_budget_reservations;
      select md5(string_agg(to_jsonb(s)::text, ',' order by id)) from public.user_subscriptions s;
    """
    pg.run(database, sql="""
      update public.user_subscriptions subscription
      set projects_used_this_period=tier.max_projects_per_month
      from public.subscription_tiers tier
      where subscription.user_id='13700000-0000-4000-8000-000000000002'
        and subscription.status='active' and tier.id=subscription.tier_id;
    """)
    before = one_line(pg, database, untouched)
    initial_count = int(one_line(pg, database, count))
    initial_usage = json.loads(one_line(pg, database, actor + read))
    if (initial_usage['limit'] != -1 or initial_usage['remaining'] != -1
            or initial_usage['has_reached_limit'] or initial_usage['used'] != initial_count):
        raise RuntimeError('Project activity is still coupled to the AI quota')

    def create(title):
        return actor + (f"insert into public.projects(user_id, organization_id, title) "
                        f"values ('{STARTER}', '{STARTER}', '{title}');")

    def accept_both(result):
        if result.returncode != 0:
            raise RuntimeError(f'Concurrent project creation was restricted: {result.stderr}')

    commit_while_confirmation_waits(pg, database, create('Place finale A'), create('Place finale B'),
                                    check_result=accept_both)
    decision = json.loads(one_line(pg, database, actor + read))
    if (int(one_line(pg, database, count)) != initial_count + 2 or decision['used'] != initial_usage['used'] + 2
            or decision['limit'] != -1 or decision['remaining'] != -1 or decision['has_reached_limit']
            or one_line(pg, database, untouched) != before):
        raise RuntimeError('Concurrent project tracking changed a separate AI meter or lost an insertion')
    print('OK V1.3.8 Two concurrent projects tracked, no project ceiling, AI meters unchanged.', flush=True)


def prove_conflict(pg, database):
    first_change = json.dumps({'type': 'override', 'organization_id': STARTER, 'feature_keys': ['plans_metres'], 'effect': 'deny'})
    second_change = json.dumps({'type': 'override', 'organization_id': STARTER, 'feature_keys': ['plans_metres'], 'effect': 'allow'})
    first_token = preview(pg, database, ADMIN, first_change)['token']
    second_token = preview(pg, database, ADMIN_2, second_change)['token']

    borrowed = pg.run(database, capture=True, check=False, sql=f"""\\set VERBOSITY verbose
      {user_session(ADMIN_2)}
      {apply_sql(first_change, first_token, 'Jeton pris au premier administrateur')}
    """)
    expect_stale(borrowed)
    print('OK 23a Le jeton du premier Super Administrateur est refusé au second Super Administrateur.')

    read_rights = f"{user_session(STARTER)}\nset statement_timeout='2s';\nselect public.get_my_commercial_access();"
    before = json.loads(one_line(pg, database, read_rights))

    def ordinary_reader():
        current = json.loads(one_line(pg, database, read_rights))
        if current != before or current.get('tier') != 'starter':
            raise RuntimeError('Ordinary reader saw an uncommitted commercial change')

    commit_while_confirmation_waits(pg, database,
        f"{user_session(ADMIN)}\n{apply_sql(first_change, first_token, 'Témoin concurrence A')}",
        f"{user_session(ADMIN_2)}\n{apply_sql(second_change, second_token, 'Témoin concurrence B')}", ordinary_reader)

    retained = one_line(pg, database, f"""
      select private.commercial_feature_decision('{STARTER}'::uuid,'plans_metres',clock_timestamp())->>'source';
      select count(*) from private.beta_access_audit where reason='Témoin concurrence A';
      select count(*) from private.beta_access_audit where reason='Témoin concurrence B';
    """).splitlines()
    if retained != ['individual_deny', '1', '0']:
        raise RuntimeError(f'Expected one persisted and audited winner, got {retained}')
    print('OK 15 Deux Super Administrateurs : attente SQL observée, gagnant audité, aperçu périmé refusé en 40001.')
    print('OK 23b Le client lit ses droits confirmés pendant l’attente des deux administrateurs.')


def prove_campaign_and_subscription_races(pg, database):
    first = {'type': 'campaign', 'name': 'Campagne concurrence révision', 'action': 'allow',
             'organization_ids': [BUSINESS], 'tiers': [], 'feature_keys': ['plans_metres'], 'target_mode': 'snapshot'}
    create = json.dumps(first)
    token = preview(pg, database, ADMIN, create)['token']
    campaign = UUID(json.loads(one_line(pg, database, f"{user_session(ADMIN)}\n"
        f"{apply_sql(create, token, 'Création campagne témoin')}"))['campaign_id'])
    update = json.dumps({**first, 'id': str(campaign), 'action': 'deny'})
    update_token = preview(pg, database, ADMIN, update)['token']
    waiting = json.dumps({**first, 'id': str(campaign), 'feature_keys': ['plans_metres', 'plans_3d']})
    waiting_token = preview(pg, database, ADMIN_2, waiting)['token']
    commit_while_confirmation_waits(pg, database,
        f"{user_session(ADMIN)}\n{apply_sql(update, update_token, 'Campagne confirmée par le premier')}",
        f"{user_session(ADMIN_2)}\n{apply_sql(waiting, waiting_token, 'Campagne refusée au second')}")
    audited = one_line(pg, database, f"""
      select exists (select from private.commercial_campaigns where id='{campaign}' and action='deny'
        and feature_keys=array['plans_metres'])
        and (select count(*)=1 from private.beta_access_audit where reason='Campagne confirmée par le premier' and actor_user_id='{ADMIN}')
        and not exists (select from private.beta_access_audit where reason='Campagne refusée au second');
    """)
    if audited != 't':
        raise RuntimeError('Concurrent campaign update persisted or audited an incorrect decision')
    print('OK 23c Modification de campagne concurrente : une écriture et un audit, confirmation concurrente refusée.')

    pending = json.dumps({'type': 'override', 'organization_id': BUSINESS, 'feature_keys': ['plans_3d'], 'effect': 'deny'})
    pending_token = preview(pg, database, ADMIN_2, pending)['token']
    commit_while_confirmation_waits(pg, database, f"""{SERVICE_ROLE}
        update public.user_subscriptions set tier_id=(select id from public.subscription_tiers where name='pro')
        where user_id='{BUSINESS}' and status='active';
      """, f"{user_session(ADMIN_2)}\n{apply_sql(pending, pending_token, 'Après changement d’offre')}")
    if one_line(pg, database, f"""
      select private.organization_tier_id('{BUSINESS}')=(select id from public.subscription_tiers where name='pro')
        and not exists(select from private.beta_access_audit where reason='Après changement d’offre');
    """) != 't':
        raise RuntimeError('Concurrent subscription change was not retained or the outdated operation was audited')
    print('OK 23d Changement d’offre pendant l’attente : nouvelle offre conservée, confirmation périmée refusée en 40001.')


def prove_expiration_during_wait(pg, database):
    campaign = uuid4()
    revision = one_line(pg, database, f"""
      update private.beta_features set mode='beta' where feature_key='plans_metres';
      update private.plan_measurement_settings set enabled=true where id;
      insert into private.commercial_campaigns(id,name,action,feature_keys,organization_ids,tiers,target_mode,
        snapshot_organization_ids,starts_at,expires_at,actor_user_id,reason)
      values ('{campaign}','Expiration pendant l’attente','allow',array['plans_metres'],array['{ADMIN_2}'::uuid],
        '{{}}','snapshot',array['{ADMIN_2}'::uuid],clock_timestamp(),clock_timestamp()+interval '6 seconds','{ADMIN}','Témoin expiration');
      select revision from private.commercial_access_revision where id;
    """)
    change = json.dumps({'type': 'override', 'organization_id': ADMIN_2, 'feature_keys': ['plans_metres'], 'effect': 'deny'})
    pending = preview(pg, database, ADMIN_2, change)
    if pending['disabled_count'] != 1:
        raise RuntimeError('Expected the campaign to still grant one access when preview ran')

    def wait_for_expiry():
        remaining = float(one_line(pg, database, f"""
          select extract(epoch from (expires_at-clock_timestamp())) from private.commercial_campaigns where id='{campaign}';
        """))
        if not 0 < remaining <= 6:
            raise RuntimeError('Campaign did not expire while the confirmation was holding a lock wait')
        time.sleep(remaining + .05)

    commit_while_confirmation_waits(pg, database,
        f'{user_session(ADMIN)}\n{preview_sql(change)}',
        f"{user_session(ADMIN_2)}\n{apply_sql(change, pending['token'], 'Confirmation après expiration')}", wait_for_expiry)
    if one_line(pg, database, f"""
      select revision={int(revision)} and not exists(select from private.beta_access_audit
        where reason='Confirmation après expiration') from private.commercial_access_revision where id;
    """) != 't':
        raise RuntimeError('The expiration-only race wrote commercial state or advanced the revision')
    print('OK 23e Campagne expirée pendant le blocage : refus 40001 malgré une révision commerciale inchangée.')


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
        pg.run(options.name, sql=f"""
          insert into auth.users(id,email,raw_user_meta_data)
          values ('{ADMIN_2}','commercial-super-admin-2@example.test','{{"company_name":"Administration témoin 2"}}');
          insert into public.admin_users(user_id,role) values ('{ADMIN_2}','super_admin');
        """)
        prove_conflict(pg, options.name)
        prove_campaign_and_subscription_races(pg, options.name)
        prove_expiration_during_wait(pg, options.name)
    prove_bonus_lease_expiry(pg, options.name)
    if not options.quota_expiry_only:
        prove_finalization_revocation_race(pg, options.name)


if __name__ == '__main__':
    main()
