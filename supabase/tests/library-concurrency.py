"""Exercise organization, access, role, setting and quote locks for Library V1.8."""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
import re
import subprocess
import time


OWNER = "13700000-0000-4000-8000-000000000002"
ORGANIZATION = OWNER
PROJECT = "13700000-0000-4000-9000-000000000002"
SECOND_PROJECT = "18800000-0000-4000-9000-000000000002"


class PostgreSQL:
    def __init__(self, psql: str, port: int, user: str):
        self.args = [
            psql, "-X", "-qAt", "-w", "-h", "127.0.0.1", "-p", str(port),
            "-U", user, "-v", "ON_ERROR_STOP=1",
        ]
        self.environment = {**os.environ, "PGCLIENTENCODING": "UTF8", "PGSSLMODE": "disable"}

    def run(self, database: str, sql: str, *, application: str = "library-race", check: bool = True):
        return subprocess.run(
            [*self.args, "-d", database, "-f", "-"], input=sql, encoding="utf-8",
            capture_output=True, check=check, timeout=30,
            env={**self.environment, "PGAPPNAME": application},
        )


def authenticated(sql: str, actor: str = OWNER) -> str:
    claims = json.dumps({"sub": actor, "role": "authenticated"}, separators=(",", ":"))
    return (
        "set role authenticated;\n"
        f"set request.jwt.claims to '{claims}';\n"
        "set statement_timeout to '12s';\n"
        f"{sql}\n"
    )


def record(project: str, revision: int, fingerprint: str, action: str,
           parameters: str, version: int, draft: str, request_id: str) -> str:
    return (
        "select public.record_work_library("
        f"'{project}'::uuid,{revision},'{fingerprint}','{action}',{parameters},{version},"
        f"{draft},'{request_id}'::uuid);"
    )


def one_line(pg: PostgreSQL, database: str, sql: str) -> str:
    return pg.run(database, sql).stdout.strip()


def fingerprint(pg: PostgreSQL, database: str, project: str) -> str:
    return one_line(pg, database, authenticated(
        f"select public.get_work_library('{project}'::uuid)->>'fingerprint';"
    ))


def wait_for_lock(pg: PostgreSQL, database: str, contender) -> bool:
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline and not contender.done():
        blocked = one_line(pg, database, """
          select exists(
            select from pg_stat_activity waiter
            join pg_stat_activity holder on holder.pid=any(pg_blocking_pids(waiter.pid))
            where waiter.application_name='library-race-contender'
              and holder.application_name='library-race-writer'
              and waiter.wait_event_type='Lock'
          );
        """)
        if blocked == "t":
            return True
        time.sleep(0.05)
    return False


def hold_and_compete(pg: PostgreSQL, database: str, writer_sql: str, contender_sql: str,
                     *, writer_authenticated: bool):
    command = [*pg.args, "-d", database, "-f", "-"]
    with subprocess.Popen(
        command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        encoding="utf-8", env={**pg.environment, "PGAPPNAME": "library-race-writer"},
    ) as writer:
        assert writer.stdin is not None and writer.stdout is not None and writer.stderr is not None
        body = authenticated(writer_sql) if writer_authenticated else writer_sql
        writer.stdin.write(f"begin;\nset statement_timeout='12s';\n{body}\n\\echo LOCK_HELD\n")
        writer.stdin.flush()
        while True:
            line = writer.stdout.readline()
            if line.strip() == "LOCK_HELD":
                break
            if not line:
                raise RuntimeError(f"Writer exited before the lock: {writer.stderr.read()}")
        with ThreadPoolExecutor(max_workers=1) as pool:
            contender = pool.submit(
                pg.run, database, f"\\set VERBOSITY verbose\n{authenticated(contender_sql)}",
                application="library-race-contender", check=False,
            )
            if not wait_for_lock(pg, database, contender):
                writer.communicate("rollback;\n", timeout=10)
                raise RuntimeError("The library contender did not wait on the expected lock")
            _, writer_error = writer.communicate("commit;\n", timeout=10)
            if writer.returncode:
                raise RuntimeError(f"Library writer failed: {writer_error}")
            return contender.result(timeout=15)


def expect_error(result, state: str, marker: str | None = None) -> None:
    if result.returncode == 0 or state not in result.stderr \
       or (marker is not None and marker not in result.stderr):
        raise RuntimeError(f"Expected {state} {marker or ''}, received: {result.stderr}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--psql", default="psql")
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--user", default="postgres")
    parser.add_argument("--name", required=True)
    options = parser.parse_args()
    if options.port not in (55457, 55492) or options.user != "postgres" \
       or not re.fullmatch(r"devisia137_lib18_race_[a-z0-9_]+", options.name):
        parser.error("Use a named disposable Library PostgreSQL 17 database on loopback")

    pg = PostgreSQL(options.psql, options.port, options.user)
    identity = one_line(pg, options.name, """
      select current_setting('server_version_num')::integer between 170000 and 179999,
        inet_server_addr()='127.0.0.1'::inet,
        (select read_enabled and write_enabled from private.work_library_settings where id),
        (select mode='beta' from private.beta_features where feature_key='work_library'),
        (select mode='closed' from private.beta_features where feature_key='supplier_analysis'),
        (select current_version=0 from private.work_library_organization_states
          where organization_id='13700000-0000-4000-8000-000000000002'),
        (select count(*)=0 from private.work_library_versions),
        (select count(*)=0 from private.work_library_applications),
        (select count(*)=0 from public.job_cost_entries);
    """)
    if identity != "t|t|t|t|t|t|t|t|t":
        raise RuntimeError(f"Unsafe or incomplete library race database: {identity}")
    quote_hash = one_line(pg, options.name,
        "select md5(to_jsonb(estimate)::text) from public.estimates estimate "
        "where id='16800000-0000-4000-b000-000000000001';")
    first_fingerprint = fingerprint(pg, options.name, PROJECT)
    second_fingerprint = fingerprint(pg, options.name, SECOND_PROJECT)

    stale_copy = hold_and_compete(
        pg, options.name,
        record(PROJECT, 0, first_fingerprint, "copy", "null", 0, "null",
               "18800000-0000-4000-f000-000000000301"),
        record(SECOND_PROJECT, 0, second_fingerprint, "copy", "null", 0, "null",
               "18800000-0000-4000-f000-000000000302"),
        writer_authenticated=True,
    )
    expect_error(stale_copy, "P1801", "WORK_LIBRARY_STALE_REVISION")
    print("OK library V1.8 two projects copy one organization model exactly once.", flush=True)

    fresh = fingerprint(pg, options.name, PROJECT)
    parameters_v2 = "'{\"mechanismCents\":456,\"minutes\":12,\"hourlyCents\":4600,\"saleCents\":2450,\"priceDate\":\"2026-12-04\",\"source\":\"Relevé atelier du 4 décembre\"}'::jsonb"

    revoked = hold_and_compete(
        pg, options.name,
        f"update private.beta_organization_access set revoked_at=clock_timestamp() "
        f"where feature_key='work_library' and organization_id='{ORGANIZATION}';",
        record(PROJECT, 1, fresh, "revise", parameters_v2, 1, "null",
               "18800000-0000-4000-f000-000000000303"),
        writer_authenticated=False,
    )
    expect_error(revoked, "42501", "WORK_LIBRARY_ACCESS_CLOSED")
    pg.run(options.name, f"update private.beta_organization_access set revoked_at=null "
                         f"where feature_key='work_library' and organization_id='{ORGANIZATION}';")
    print("OK library V1.8 waiting revision observes commercial revocation.", flush=True)

    stopped = hold_and_compete(
        pg, options.name,
        "update private.work_library_settings set write_enabled=false where id;",
        record(PROJECT, 1, fresh, "revise", parameters_v2, 1, "null",
               "18800000-0000-4000-f000-000000000304"),
        writer_authenticated=False,
    )
    expect_error(stopped, "42501", "WORK_LIBRARY_WRITE_CLOSED")
    pg.run(options.name, "update private.work_library_settings set write_enabled=true where id;")
    print("OK library V1.8 waiting revision observes write freeze.", flush=True)

    downgraded = hold_and_compete(
        pg, options.name,
        f"update public.organization_members set role='member' "
        f"where organization_id='{ORGANIZATION}' and user_id='{OWNER}';",
        record(PROJECT, 1, fresh, "revise", parameters_v2, 1, "null",
               "18800000-0000-4000-f000-000000000305"),
        writer_authenticated=False,
    )
    expect_error(downgraded, "42501")
    pg.run(options.name, f"update public.organization_members set role='owner' "
                         f"where organization_id='{ORGANIZATION}' and user_id='{OWNER}';")
    print("OK library V1.8 waiting revision observes responsibility removal.", flush=True)

    quote_drift = hold_and_compete(
        pg, options.name,
        "update private.work_library_workspaces "
        "set accepted_item_id='18800000-0000-4000-c000-000000000099' "
        "where id='18800000-0000-4000-a000-000000000001';",
        record(PROJECT, 1, fresh, "revise", parameters_v2, 1, "null",
               "18800000-0000-4000-f000-000000000306"),
        writer_authenticated=False,
    )
    expect_error(quote_drift, "P1803", "WORK_LIBRARY_SOURCE_INVALID")
    pg.run(options.name, "update private.work_library_workspaces "
                         "set accepted_item_id='16800000-0000-4000-c000-000000000004' "
                         "where id='18800000-0000-4000-a000-000000000001';")
    print("OK library V1.8 waiting revision rereads accepted quote line link.", flush=True)

    fresh = fingerprint(pg, options.name, PROJECT)
    second_fresh = fingerprint(pg, options.name, SECOND_PROJECT)
    parameters_other = "'{\"mechanismCents\":500,\"minutes\":10,\"hourlyCents\":4700,\"saleCents\":2600,\"priceDate\":\"2026-12-10\",\"source\":\"Contrôle atelier du 10 décembre\"}'::jsonb"
    stale_revision = hold_and_compete(
        pg, options.name,
        record(PROJECT, 1, fresh, "revise", parameters_v2, 1, "null",
               "18800000-0000-4000-f000-000000000307"),
        record(SECOND_PROJECT, 1, second_fresh, "revise", parameters_other, 1, "null",
               "18800000-0000-4000-f000-000000000308"),
        writer_authenticated=True,
    )
    expect_error(stale_revision, "P1801", "WORK_LIBRARY_STALE_REVISION")
    print("OK library V1.8 concurrent revisions across projects admit exactly one.", flush=True)

    final = one_line(pg, options.name, f"""
      select (select current_version=2 from private.work_library_organization_states
          where organization_id='{ORGANIZATION}'),
        (select count(*)=2 from private.work_library_versions where organization_id='{ORGANIZATION}'),
        (select count(*)=0 from private.work_library_applications),
        (select count(*)=2 from private.work_library_requests),
        (select count(*)=0 from public.job_cost_entries),
        (select md5(to_jsonb(estimate)::text)='{quote_hash}' from public.estimates estimate
          where id='16800000-0000-4000-b000-000000000001'),
        (select mode='closed' from private.beta_features where feature_key='supplier_analysis');
    """)
    if final != "t|t|t|t|t|t|t":
        raise RuntimeError(f"Concurrent library tests stored an invalid state: {final}")
    print("OK library V1.8 failed races store no draft estimate, cost or parent access.", flush=True)


if __name__ == "__main__":
    main()
