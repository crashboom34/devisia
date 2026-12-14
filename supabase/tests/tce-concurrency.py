"""Exercise TCE revision, access, membership and BIM source locks on PostgreSQL 17."""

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
PLAN_SOURCE = "15800000-0000-4000-d000-000000000001"
FACADE_SOURCE = "15800000-0000-4000-d000-000000000002"
FACADE_DOCUMENT = "14800000-0000-4000-b000-000000000002"
SOURCE_FINGERPRINT = "401a58e070a5a7fcb96a931df0e1e8a08edc2dee3bbc25a63715d0ecff8776f7"


class PostgreSQL:
    def __init__(self, psql: str, port: int, user: str):
        self.args = [
            psql, "-X", "-qAt", "-w", "-h", "127.0.0.1", "-p", str(port),
            "-U", user, "-v", "ON_ERROR_STOP=1",
        ]
        self.environment = {**os.environ, "PGCLIENTENCODING": "UTF8", "PGSSLMODE": "disable"}

    def run(self, database: str, sql: str, *, application: str = "tce-race", check: bool = True):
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


def lines() -> str:
    return json.dumps([
        {"code": "GO-01", "manualQuantity": None, "manualReason": "", "wastePercent": 5,
         "wasteReason": "Recouvrement des lés", "packSize": 25, "packCostCents": 3840,
         "unitsPerHour": 24, "hourlyCostCents": 4200},
        {"code": "DB-01", "manualQuantity": None, "manualReason": "", "wastePercent": 8,
         "wasteReason": "Découpes autour des baies", "packSize": 3, "packCostCents": 2490,
         "unitsPerHour": 2, "hourlyCostCents": 4200},
        {"code": "PE-01", "manualQuantity": None, "manualReason": "", "wastePercent": 5,
         "wasteReason": "Raccords et reprises", "packSize": 25, "packCostCents": 6250,
         "unitsPerHour": 5, "hourlyCostCents": 4000},
        {"code": "EL-01", "manualQuantity": 21,
         "manualReason": "Relevé de 21 points sur la fiche de visite", "wastePercent": 0,
         "wasteReason": "", "packSize": 10, "packCostCents": 4800,
         "unitsPerHour": 4, "hourlyCostCents": 4600},
    ], ensure_ascii=False, separators=(",", ":"))


def save(revision: int, bim_revision: int, quote_fingerprint: str, key: str) -> str:
    payload = lines().replace("'", "''")
    return (
        "select public.save_project_tce_revision("
        f"'{PROJECT}'::uuid,{revision},{bim_revision},'{SOURCE_FINGERPRINT}',"
        f"'{quote_fingerprint}','{key}'::uuid,date '2026-12-14','{payload}'::jsonb);"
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
            where waiter.application_name='tce-race-contender'
              and holder.application_name='tce-race-writer'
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
        encoding="utf-8", env={**pg.environment, "PGAPPNAME": "tce-race-writer"},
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
                application="tce-race-contender", check=False,
            )
            if not wait_for_lock(pg, database, contender):
                writer.communicate("rollback;\n", timeout=10)
                raise RuntimeError("The competing TCE session did not wait on the expected lock")
            _, writer_error = writer.communicate("commit;\n", timeout=10)
            if writer.returncode:
                raise RuntimeError(f"TCE writer failed: {writer_error}")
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
       or not re.fullmatch(r"devisia137_tce16_[a-z0-9_]+", options.name):
        parser.error("Use a named disposable TCE PostgreSQL 17 database on loopback")

    pg = PostgreSQL(options.psql, options.port, options.user)
    identity = one_line(pg, options.name, """
      select current_setting('server_version_num')::integer between 170000 and 179999,
        inet_server_addr()='127.0.0.1'::inet,
        exists(select from private.tce_settings where id and read_enabled and write_enabled),
        private.bim_sources_valid('15800000-0000-4000-a000-000000000001'),
        (select lock_version=2 and last_confirmation_id is not null from private.bim_workspaces
          where id='15800000-0000-4000-a000-000000000001'),
        (select current_revision=0 from private.tce_workspaces
          where id='16800000-0000-4000-a000-000000000001'),
        (select quote_status='accepted' and revision=1 from public.estimates
          where id='16800000-0000-4000-b000-000000000001');
    """)
    if identity != "t|t|t|t|t|t|t":
        raise RuntimeError(f"Unsafe or incomplete TCE race database: {identity}")
    quote_fingerprint = one_line(
        pg, options.name,
        "select private.tce_quote_snapshot('16800000-0000-4000-b000-000000000001')->>'fingerprint';",
    )
    quote_hash = one_line(
        pg, options.name,
        "select md5(to_jsonb(estimate)::text) from public.estimates estimate "
        "where id='16800000-0000-4000-b000-000000000001';",
    )

    stale = hold_and_compete(
        pg, options.name,
        save(0, 2, quote_fingerprint, "16800000-0000-4000-f000-000000000201"),
        save(0, 2, quote_fingerprint, "16800000-0000-4000-f000-000000000202"),
        writer_authenticated=True,
    )
    expect_error(stale, "P1601", "TCE_STALE")
    print("OK TCE V1.6 two saves at one revision admit exactly one.", flush=True)

    revoked = hold_and_compete(
        pg, options.name,
        f"update private.beta_organization_access set revoked_at=clock_timestamp() "
        f"where feature_key='tce_costing' and organization_id='{ORGANIZATION}';",
        save(1, 2, quote_fingerprint, "16800000-0000-4000-f000-000000000203"),
        writer_authenticated=False,
    )
    expect_error(revoked, "42501", "TCE_ACCESS_CLOSED")
    pg.run(options.name, f"update private.beta_organization_access set revoked_at=null "
                         f"where feature_key='tce_costing' and organization_id='{ORGANIZATION}';")
    print("OK TCE V1.6 a waiting save observes commercial revocation.", flush=True)

    stopped = hold_and_compete(
        pg, options.name,
        "update private.tce_settings set write_enabled=false where id;",
        save(1, 2, quote_fingerprint, "16800000-0000-4000-f000-000000000204"),
        writer_authenticated=False,
    )
    expect_error(stopped, "42501", "TCE_WRITE_CLOSED")
    pg.run(options.name, "update private.tce_settings set write_enabled=true where id;")
    print("OK TCE V1.6 a waiting save observes the independent write stop.", flush=True)

    downgraded = hold_and_compete(
        pg, options.name,
        f"update public.organization_members set role='member' "
        f"where organization_id='{ORGANIZATION}' and user_id='{OWNER}';",
        save(1, 2, quote_fingerprint, "16800000-0000-4000-f000-000000000205"),
        writer_authenticated=False,
    )
    expect_error(downgraded, "42501")
    pg.run(options.name, f"update public.organization_members set role='owner' "
                         f"where organization_id='{ORGANIZATION}' and user_id='{OWNER}';")
    print("OK TCE V1.6 a waiting save observes organization responsibility removal.", flush=True)

    corrected = hold_and_compete(
        pg, options.name,
        "select public.confirm_bim_control_measurement("
        f"'{PROJECT}'::uuid,2,array['{PLAN_SOURCE}'::uuid,'{FACADE_SOURCE}'::uuid],"
        "6399,'16800000-0000-4000-f000-000000000206'::uuid);",
        save(1, 2, quote_fingerprint, "16800000-0000-4000-f000-000000000207"),
        writer_authenticated=True,
    )
    expect_error(corrected, "P1605", "TCE_SOURCE_STALE")
    print("OK TCE V1.6 a waiting save rereads the corrected BIM revision.", flush=True)

    invalidated = hold_and_compete(
        pg, options.name,
        f"update public.plan_documents set deleted_at=clock_timestamp() where id='{FACADE_DOCUMENT}';",
        save(1, 3, quote_fingerprint, "16800000-0000-4000-f000-000000000208"),
        writer_authenticated=False,
    )
    expect_error(invalidated, "P1603", "TCE_BIM_SOURCE_INVALID")
    print("OK TCE V1.6 a waiting save observes plan document invalidation.", flush=True)

    final = one_line(pg, options.name, f"""
      select (select count(*)=1 from private.tce_revisions),
        (select current_revision=1 from private.tce_workspaces
          where id='16800000-0000-4000-a000-000000000001'),
        (select lock_version=3 from private.bim_workspaces
          where id='15800000-0000-4000-a000-000000000001'),
        (select count(*)=2 from private.bim_control_confirmations),
        (select read_enabled and write_enabled from private.tce_settings where id),
        (select role='owner' from public.organization_members
          where organization_id='{ORGANIZATION}' and user_id='{OWNER}'),
        (select deleted_at is not null from public.plan_documents where id='{FACADE_DOCUMENT}'),
        (select md5(to_jsonb(estimate)::text)='{quote_hash}' from public.estimates estimate
          where id='16800000-0000-4000-b000-000000000001');
    """)
    if final != "t|t|t|t|t|t|t|t":
        raise RuntimeError(f"Concurrent TCE invalidation stored an invalid state: {final}")
    print("OK TCE V1.6 all failed races store no TCE or quote mutation.", flush=True)


if __name__ == "__main__":
    main()
