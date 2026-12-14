"""Exercise BIM revision, revocation and suspension locks on PostgreSQL 17."""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
import re
import subprocess
import time


OWNER = "13700000-0000-4000-8000-000000000002"
MEMBER = "13700000-0000-4000-8000-000000000005"
ORGANIZATION = "13700000-0000-4000-8000-000000000002"
PROJECT = "13700000-0000-4000-9000-000000000002"
PLAN_SOURCE = "15800000-0000-4000-d000-000000000001"
FACADE_SOURCE = "15800000-0000-4000-d000-000000000002"
PLAN_VERSION = "14800000-0000-4000-c000-000000000001"
FACADE_DOCUMENT = "14800000-0000-4000-b000-000000000002"


class PostgreSQL:
    def __init__(self, psql: str, port: int, user: str):
        self.args = [
            psql, "-X", "-qAt", "-w", "-h", "127.0.0.1", "-p", str(port),
            "-U", user, "-v", "ON_ERROR_STOP=1",
        ]
        self.environment = {**os.environ, "PGCLIENTENCODING": "UTF8", "PGSSLMODE": "disable"}

    def run(self, database: str, sql: str, *, application: str = "bim-race", check: bool = True):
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


def confirmation(revision: int, key: str, measurement: int = 6400) -> str:
    return (
        "select public.confirm_bim_control_measurement("
        f"'{PROJECT}'::uuid,{revision},"
        f"array['{PLAN_SOURCE}'::uuid,'{FACADE_SOURCE}'::uuid],"
        f"{measurement},'{key}'::uuid);"
    )


def one_line(pg: PostgreSQL, database: str, sql: str) -> str:
    return pg.run(database, sql).stdout.strip()


def wait_for_lock(pg: PostgreSQL, database: str, contender) -> bool:
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline and not contender.done():
        blocked = one_line(pg, database, """
          select exists(
            select from pg_stat_activity waiter
            join pg_stat_activity holder on holder.pid=any(pg_blocking_pids(waiter.pid))
            where waiter.application_name='bim-race-contender'
              and holder.application_name='bim-race-writer'
              and waiter.wait_event_type='Lock'
          );
        """)
        if blocked == "t":
            return True
        time.sleep(0.05)
    return False


def hold_and_compete(
    pg: PostgreSQL, database: str, writer_sql: str, contender_sql: str,
    *, writer_authenticated: bool, contender_actor: str = OWNER,
):
    command = [*pg.args, "-d", database, "-f", "-"]
    with subprocess.Popen(
        command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        encoding="utf-8", env={**pg.environment, "PGAPPNAME": "bim-race-writer"},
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
                pg.run, database,
                f"\\set VERBOSITY verbose\n{authenticated(contender_sql, contender_actor)}",
                application="bim-race-contender", check=False,
            )
            if not wait_for_lock(pg, database, contender):
                writer.communicate("rollback;\n", timeout=10)
                raise RuntimeError("The competing BIM session did not wait on the expected lock")
            _, writer_error = writer.communicate("commit;\n", timeout=10)
            if writer.returncode:
                raise RuntimeError(f"BIM writer failed: {writer_error}")
            return contender.result(timeout=15)


def expect_error(result, state: str, marker: str | None = None) -> None:
    if result.returncode == 0 or state not in result.stderr \
       or (marker is not None and marker not in result.stderr):
        expected = f"{state} {marker}" if marker is not None else state
        raise RuntimeError(f"Expected {expected}, received: {result.stderr}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--psql", default="psql")
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--user", default="postgres")
    parser.add_argument("--name", required=True)
    options = parser.parse_args()
    if options.port not in (55457, 55492) or options.user != "postgres" \
       or not re.fullmatch(r"devisia137_bim15_[a-z0-9_]+", options.name):
        parser.error("Use a named disposable BIM PostgreSQL 17 database on loopback")

    pg = PostgreSQL(options.psql, options.port, options.user)
    identity = one_line(pg, options.name, """
      select current_setting('server_version_num')::integer between 170000 and 179999,
        inet_server_addr()='127.0.0.1'::inet,
        exists(select from private.bim_settings where id and reconstruction_enabled and confirmation_enabled),
        private.bim_sources_valid('15800000-0000-4000-a000-000000000001'),
        (select mode='closed' and not available from private.beta_features where feature_key='plan_bim_import'),
        not exists(select from private.beta_features where feature_key='plan_bim_export');
    """)
    if identity != "t|t|t|t|t|t":
        raise RuntimeError(f"Unsafe or incomplete BIM race database: {identity}")

    stale = hold_and_compete(
        pg, options.name,
        confirmation(1, "15800000-0000-4000-f000-000000000001", 6399),
        confirmation(1, "15800000-0000-4000-f000-000000000002", 6400),
        writer_authenticated=True,
    )
    expect_error(stale, "P1501", "BIM_WORKSPACE_STALE")
    state = one_line(pg, options.name, """
      select (select count(*) from private.bim_control_confirmations),
        (select lock_version from private.bim_workspaces where id='15800000-0000-4000-a000-000000000001');
    """)
    if state != "1|2":
        raise RuntimeError(f"Concurrent confirmation stored an invalid state: {state}")
    print("OK BIM V1.5 two confirmations at one revision admit exactly one.", flush=True)

    revoked = hold_and_compete(
        pg, options.name,
        f"update private.beta_organization_access set revoked_at=clock_timestamp() "
        f"where feature_key='plan_bim_reconstruction' and organization_id='{ORGANIZATION}';",
        confirmation(2, "15800000-0000-4000-f000-000000000003"),
        writer_authenticated=False,
    )
    expect_error(revoked, "42501", "BIM_WORKSPACE_CLOSED")
    pg.run(options.name, f"update private.beta_organization_access set revoked_at=null "
                         f"where feature_key='plan_bim_reconstruction' and organization_id='{ORGANIZATION}';")
    print("OK BIM V1.5 a waiting confirmation observes commercial revocation.", flush=True)

    suspended = hold_and_compete(
        pg, options.name,
        "update private.bim_settings set confirmation_enabled=false where id;",
        confirmation(2, "15800000-0000-4000-f000-000000000004"),
        writer_authenticated=False,
    )
    expect_error(suspended, "42501", "BIM_WORKSPACE_CLOSED")
    pg.run(options.name, "update private.bim_settings set confirmation_enabled=true where id;")
    print("OK BIM V1.5 a waiting confirmation observes the independent technical stop.", flush=True)

    document_invalidated = hold_and_compete(
        pg, options.name,
        f"update public.plan_documents set deleted_at=clock_timestamp() "
        f"where id='{FACADE_DOCUMENT}';",
        confirmation(2, "15800000-0000-4000-f000-000000000005"),
        writer_authenticated=False,
    )
    expect_error(document_invalidated, "P1502", "BIM_SOURCE_INVALID")
    print("OK BIM V1.5 confirmation waits for document invalidation and rereads it.", flush=True)

    version_invalidated = hold_and_compete(
        pg, options.name,
        f"update public.plan_document_versions set deleted_at=clock_timestamp() "
        f"where id='{PLAN_VERSION}';",
        confirmation(2, "15800000-0000-4000-f000-000000000006"),
        writer_authenticated=False,
    )
    expect_error(version_invalidated, "P1502", "BIM_SOURCE_INVALID")
    print("OK BIM V1.5 confirmation waits for version invalidation and rereads it.", flush=True)

    membership_revoked = hold_and_compete(
        pg, options.name,
        f"delete from public.organization_members where organization_id='{ORGANIZATION}' "
        f"and user_id='{MEMBER}';",
        confirmation(2, "15800000-0000-4000-f000-000000000007"),
        writer_authenticated=False, contender_actor=MEMBER,
    )
    expect_error(membership_revoked, "42501")
    final = one_line(pg, options.name, """
      select (select count(*) from private.bim_control_confirmations),
        (select lock_version from private.bim_workspaces where id='15800000-0000-4000-a000-000000000001'),
        (select confirmation_enabled from private.bim_settings where id),
        (select deleted_at is not null from public.plan_documents
          where id='14800000-0000-4000-b000-000000000002'),
        (select deleted_at is not null from public.plan_document_versions
          where id='14800000-0000-4000-c000-000000000001'),
        not exists(select from public.organization_members
          where organization_id='13700000-0000-4000-8000-000000000002'
            and user_id='13700000-0000-4000-8000-000000000005'),
        (select mode='closed' and not available from private.beta_features where feature_key='plan_bim_import'),
        not exists(select from private.beta_features where feature_key='plan_bim_export');
    """)
    if final != "1|2|t|t|t|t|t|t":
        raise RuntimeError(f"Concurrent invalidation stored an invalid state: {final}")
    print("OK BIM V1.5 membership revocation waits and all invalidations store no confirmation.", flush=True)


if __name__ == "__main__":
    main()
