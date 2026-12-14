"""Exercise supplier approval, access and source locks on local PostgreSQL 17."""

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
FINGERPRINT = "eeee03d2f988edad58078ef7deb40eea2a0957e011d7a1a40b6b87a0732f2b60"
VERSIONS = {
    "A": ("17800000-0000-4000-c000-000000000001", "3b4bc48ec2340edaf0328a3ba61fd21c095613df529ce44b73bdf101cd168fe2", 4800, 0),
    "B": ("17800000-0000-4000-c000-000000000002", "165724e4399ed1521d942082fb2173172bdac5c3e79abc006fdb1f9a3aa0e0ed", 645, 0),
}


class PostgreSQL:
    def __init__(self, psql: str, port: int, user: str):
        self.args = [
            psql, "-X", "-qAt", "-w", "-h", "127.0.0.1", "-p", str(port),
            "-U", user, "-v", "ON_ERROR_STOP=1",
        ]
        self.environment = {**os.environ, "PGCLIENTENCODING": "UTF8", "PGSSLMODE": "disable"}

    def run(self, database: str, sql: str, *, application: str = "supplier-race", check: bool = True):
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


def approve(code: str, revision: int, request_id: str) -> str:
    version, digest, price, received = VERSIONS[code]
    return (
        "select public.approve_supplier_document("
        f"'{PROJECT}'::uuid,{revision},'{FINGERPRINT}','{version}'::uuid,"
        f"'{digest}',{price},{received},'{request_id}'::uuid);"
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
            where waiter.application_name='supplier-race-contender'
              and holder.application_name='supplier-race-writer'
              and waiter.wait_event_type='Lock'
          );
        """)
        if blocked == "t":
            return True
        time.sleep(0.05)
    return False


def hold_and_compete(
    pg: PostgreSQL, database: str, writer_sql: str, contender_sql: str,
    *, writer_authenticated: bool,
):
    command = [*pg.args, "-d", database, "-f", "-"]
    with subprocess.Popen(
        command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        encoding="utf-8", env={**pg.environment, "PGAPPNAME": "supplier-race-writer"},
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
                application="supplier-race-contender", check=False,
            )
            if not wait_for_lock(pg, database, contender):
                writer.communicate("rollback;\n", timeout=10)
                raise RuntimeError("The supplier contender did not wait on the expected lock")
            _, writer_error = writer.communicate("commit;\n", timeout=10)
            if writer.returncode:
                raise RuntimeError(f"Supplier writer failed: {writer_error}")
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
       or not re.fullmatch(r"devisia137_sup17_race_[a-z0-9_]+", options.name):
        parser.error("Use a named disposable supplier PostgreSQL 17 database on loopback")

    pg = PostgreSQL(options.psql, options.port, options.user)
    identity = one_line(pg, options.name, f"""
      select current_setting('server_version_num')::integer between 170000 and 179999,
        inet_server_addr()='127.0.0.1'::inet,
        (select read_enabled and write_enabled from private.supplier_settings where id),
        private.supplier_sources_valid('17800000-0000-4000-a000-000000000001'),
        (select current_revision=0 from private.supplier_workspaces
          where id='17800000-0000-4000-a000-000000000001'),
        (select current_revision=0 from private.tce_workspaces
          where id='16800000-0000-4000-a000-000000000001'),
        (select count(*)=0 from public.job_cost_entries);
    """)
    if identity != "t|t|t|t|t|t|t":
        raise RuntimeError(f"Unsafe or incomplete supplier race database: {identity}")
    quote_hash = one_line(pg, options.name,
        "select md5(to_jsonb(estimate)::text) from public.estimates estimate "
        "where id='16800000-0000-4000-b000-000000000001';")

    stale = hold_and_compete(
        pg, options.name,
        approve("A", 0, "17800000-0000-4000-f000-000000000301"),
        approve("B", 0, "17800000-0000-4000-f000-000000000302"),
        writer_authenticated=True,
    )
    expect_error(stale, "P1701", "SUPPLIER_STALE")
    print("OK supplier V1.7 two approvals at one revision admit exactly one.", flush=True)

    revoked = hold_and_compete(
        pg, options.name,
        f"update private.beta_organization_access set revoked_at=clock_timestamp() "
        f"where feature_key='supplier_analysis' and organization_id='{ORGANIZATION}';",
        approve("B", 1, "17800000-0000-4000-f000-000000000303"),
        writer_authenticated=False,
    )
    expect_error(revoked, "42501", "SUPPLIER_ACCESS_CLOSED")
    pg.run(options.name, f"update private.beta_organization_access set revoked_at=null "
                         f"where feature_key='supplier_analysis' and organization_id='{ORGANIZATION}';")
    print("OK supplier V1.7 waiting approval observes commercial revocation.", flush=True)

    stopped = hold_and_compete(
        pg, options.name,
        "update private.supplier_settings set write_enabled=false where id;",
        approve("B", 1, "17800000-0000-4000-f000-000000000304"),
        writer_authenticated=False,
    )
    expect_error(stopped, "42501", "SUPPLIER_WRITE_CLOSED")
    pg.run(options.name, "update private.supplier_settings set write_enabled=true where id;")
    print("OK supplier V1.7 waiting approval observes write stop.", flush=True)

    downgraded = hold_and_compete(
        pg, options.name,
        f"update public.organization_members set role='member' "
        f"where organization_id='{ORGANIZATION}' and user_id='{OWNER}';",
        approve("B", 1, "17800000-0000-4000-f000-000000000305"),
        writer_authenticated=False,
    )
    expect_error(downgraded, "42501")
    pg.run(options.name, f"update public.organization_members set role='owner' "
                         f"where organization_id='{ORGANIZATION}' and user_id='{OWNER}';")
    print("OK supplier V1.7 waiting approval observes responsibility removal.", flush=True)

    parent_stopped = hold_and_compete(
        pg, options.name,
        "update private.tce_settings set read_enabled=false where id;",
        approve("B", 1, "17800000-0000-4000-f000-000000000306"),
        writer_authenticated=False,
    )
    expect_error(parent_stopped, "P1703", "SUPPLIER_SOURCE_INVALID")
    pg.run(options.name, "update private.tce_settings set read_enabled=true where id;")
    print("OK supplier V1.7 waiting approval observes TCE parent stop.", flush=True)

    scan_invalid = hold_and_compete(
        pg, options.name,
        "update private.plan_scan_jobs set status='retry' "
        "where version_id='17800000-0000-4000-c000-000000000002';",
        approve("B", 1, "17800000-0000-4000-f000-000000000307"),
        writer_authenticated=False,
    )
    expect_error(scan_invalid, "P1703", "SUPPLIER_SOURCE_INVALID")
    pg.run(options.name, "update private.plan_scan_jobs set status='clean' "
                         "where version_id='17800000-0000-4000-c000-000000000002';")
    print("OK supplier V1.7 waiting approval rereads scan validity.", flush=True)

    document_invalid = hold_and_compete(
        pg, options.name,
        "update public.plan_documents set deleted_at=clock_timestamp() "
        "where id='17800000-0000-4000-b000-000000000002';",
        approve("B", 1, "17800000-0000-4000-f000-000000000308"),
        writer_authenticated=False,
    )
    expect_error(document_invalid, "P1703", "SUPPLIER_SOURCE_INVALID")
    print("OK supplier V1.7 waiting approval rereads document validity.", flush=True)

    final = one_line(pg, options.name, f"""
      select (select count(*)=1 from private.supplier_approvals),
        (select current_revision=1 from private.supplier_workspaces
          where id='17800000-0000-4000-a000-000000000001'),
        (select current_revision=0 from private.tce_workspaces
          where id='16800000-0000-4000-a000-000000000001'),
        (select count(*)=0 from public.job_cost_entries),
        (select bool_and(payment_status='none') from private.supplier_approvals),
        (select md5(to_jsonb(estimate)::text)='{quote_hash}' from public.estimates estimate
          where id='16800000-0000-4000-b000-000000000001');
    """)
    if final != "t|t|t|t|t|t":
        raise RuntimeError(f"Concurrent supplier tests stored an invalid state: {final}")
    print("OK supplier V1.7 failed races store no TCE, quote, payment or accounting mutation.", flush=True)


if __name__ == "__main__":
    main()
