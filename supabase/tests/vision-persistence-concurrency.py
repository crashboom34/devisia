"""Exercise Vision quota and idempotency on independent PostgreSQL sessions."""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
import re
import subprocess
import time


OWNER = "13700000-0000-4000-8000-000000000002"
PROJECT = "13700000-0000-4000-9000-000000000002"
PLAN = "14800000-0000-4000-c000-000000000001"
ALT_PLAN = "14900000-0000-4000-c000-000000000001"
FACADE = "14800000-0000-4000-c000-000000000002"
PARAMETERS = {
    "schemaVersion": 1,
    "model": "gemini",
    "imageCount": 1,
    "finish": {"facade": "stone", "tone": "chalk", "frame": "white", "decor": "amber"},
}


class PostgreSQL:
    def __init__(self, psql: str, port: int, user: str):
        self.args = [
            psql, "-X", "-qAt", "-w", "-h", "127.0.0.1", "-p", str(port),
            "-U", user, "-v", "ON_ERROR_STOP=1",
        ]
        self.environment = {**os.environ, "PGCLIENTENCODING": "UTF8", "PGSSLMODE": "disable"}

    def run(self, database: str, sql: str, *, application: str = "vision-race", check: bool = True):
        return subprocess.run(
            [*self.args, "-d", database, "-f", "-"], input=sql, encoding="utf-8",
            capture_output=True, check=check, timeout=30,
            env={**self.environment, "PGAPPNAME": application},
        )


def session_sql(call: str) -> str:
    claims = json.dumps({"sub": OWNER, "role": "authenticated"}, separators=(",", ":"))
    return (
        "set role authenticated;\n"
        f"set request.jwt.claims to '{claims}';\n"
        "set statement_timeout to '12s';\n"
        f"{call}\n"
    )


def save_call(operation: str, label: str, plan_version: str = PLAN) -> str:
    sources = json.dumps([
        {"documentVersionId": plan_version, "page": 1, "role": "plan"},
        {"documentVersionId": FACADE, "page": 1, "role": "facade"},
    ], separators=(",", ":")).replace("'", "''")
    parameters = json.dumps(PARAMETERS, separators=(",", ":")).replace("'", "''")
    return (
        "select public.save_vision_variant("
        f"'{PROJECT}'::uuid,'{operation}'::uuid,'{label}','exterior',"
        f"'{sources}'::jsonb,'{parameters}'::jsonb);"
    )


def one_line(pg: PostgreSQL, database: str, sql: str) -> str:
    return pg.run(database, sql).stdout.strip()


def wait_for_lock(pg: PostgreSQL, database: str, contender) -> bool:
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline and not contender.done():
        blocked = one_line(pg, database, """
          select exists(
            select from pg_stat_activity waiter
            join pg_stat_activity holder on holder.pid = any(pg_blocking_pids(waiter.pid))
            where waiter.application_name = 'vision-race-contender'
              and holder.application_name = 'vision-race-writer'
              and waiter.wait_event_type = 'Lock'
          );
        """)
        if blocked == "t":
            return True
        time.sleep(0.05)
    return False


def hold_and_compete(pg: PostgreSQL, database: str, writer_call: str, contender_call: str):
    command = [*pg.args, "-d", database, "-f", "-"]
    with subprocess.Popen(
        command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        encoding="utf-8", env={**pg.environment, "PGAPPNAME": "vision-race-writer"},
    ) as writer:
        assert writer.stdin is not None and writer.stdout is not None and writer.stderr is not None
        writer.stdin.write(f"begin;\n{session_sql(writer_call)}\n\\echo LOCK_HELD\n")
        writer.stdin.flush()
        while True:
            line = writer.stdout.readline()
            if line.strip() == "LOCK_HELD":
                break
            if not line:
                raise RuntimeError(f"Writer exited before the lock: {writer.stderr.read()}")
        with ThreadPoolExecutor(max_workers=1) as pool:
            contender = pool.submit(
                pg.run, database, f"\\set VERBOSITY verbose\n{session_sql(contender_call)}",
                application="vision-race-contender", check=False,
            )
            if not wait_for_lock(pg, database, contender):
                writer.communicate("rollback;\n", timeout=10)
                raise RuntimeError("The competing Vision session did not wait on the project lock")
            _, writer_error = writer.communicate("commit;\n", timeout=10)
            if writer.returncode:
                raise RuntimeError(f"Vision writer failed: {writer_error}")
            return contender.result(timeout=15)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--psql", default="psql")
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--user", default="postgres")
    parser.add_argument("--name", required=True)
    options = parser.parse_args()
    if not re.fullmatch(r"devisia137_vision14_race[a-z0-9_]*", options.name):
        parser.error("Use a dedicated database beginning with devisia137_vision14_race")

    pg = PostgreSQL(options.psql, options.port, options.user)
    identity = one_line(pg, options.name, """
      select current_setting('server_version_num')::integer between 170000 and 179999,
        inet_server_addr() = '127.0.0.1'::inet,
        exists(select from private.vision_settings where id and ai_stopped and not provider_calls_allowed),
        exists(select from private.beta_features where feature_key='architectural_render'
          and mode='closed' and not available and not editable);
    """)
    if identity != "t|t|t|t":
        raise RuntimeError(f"Unsafe or incomplete Vision race database: {identity}")

    untouched_sql = """
      select coalesce(md5(string_agg(to_jsonb(row)::text,'' order by row.id)),'NULL') from public.ai_budget_limits row;
      select coalesce(md5(string_agg(to_jsonb(row)::text,'' order by row.id)),'NULL') from public.ai_budget_reservations row;
      select coalesce(md5(string_agg(to_jsonb(row)::text,'' order by row.id)),'NULL') from public.ai_usage_events row;
    """
    untouched = one_line(pg, options.name, untouched_sql)

    # A second database identity for the same deterministic plan bytes lets the
    # race vary selected sources without introducing another synthetic hash.
    pg.run(options.name, f"""
      insert into public.plan_documents(
        id,organization_id,project_id,original_file_name,media_type,classification,created_by
      ) values (
        '14900000-0000-4000-b000-000000000001','{OWNER}','{PROJECT}',
        'Vision race - same deterministic plan.pdf','application/pdf','floor_plan','{OWNER}'
      );
      insert into public.plan_document_versions(
        id,document_id,organization_id,project_id,version_number,storage_path,file_size_bytes,
        sha256_hex,page_count,validation_status,created_by,validated_at
      )
      select '{ALT_PLAN}','14900000-0000-4000-b000-000000000001','{OWNER}','{PROJECT}',1,
        '{OWNER}/{PROJECT}/14900000-0000-4000-b000-000000000001/{ALT_PLAN}',
        source.file_size_bytes,source.sha256_hex,1,'validated','{OWNER}',now()
      from public.plan_document_versions source where source.id='{PLAN}';
    """)

    pg.run(options.name, """
      delete from public.vision_variants;
      update private.vision_settings
        set monthly_variant_limit=1, monthly_simulated_budget_micros=1000000 where id;
    """)
    quota_result = hold_and_compete(
        pg, options.name,
        save_call("14800000-0000-4000-d000-000000000001", "Concurrent quota A"),
        save_call("14800000-0000-4000-d000-000000000002", "Concurrent quota B"),
    )
    if quota_result.returncode == 0 or "23514" not in quota_result.stderr or "quota" not in quota_result.stderr.lower():
        raise RuntimeError(f"Expected the second quota writer to fail: {quota_result.stderr}")
    quota_state = one_line(pg, options.name, """
      select count(*),sum(simulated_cost_micros),bool_and(actual_cost_micros is null)
      from public.vision_variants;
    """)
    if quota_state != "1|36654|t":
        raise RuntimeError(f"Concurrent quota admitted an invalid state: {quota_state}")
    print("OK V1.4 DB one project slot, two sessions, one simulated variant and one cost.", flush=True)

    pg.run(options.name, """
      delete from public.vision_variants;
      update private.vision_settings
        set monthly_variant_limit=12, monthly_simulated_budget_micros=400000 where id;
    """)
    operation = "14800000-0000-4000-d100-000000000001"
    replay_result = hold_and_compete(
        pg, options.name,
        save_call(operation, "Concurrent source A", plan_version=PLAN),
        save_call(operation, "Concurrent source A", plan_version=ALT_PLAN),
    )
    if replay_result.returncode == 0 or "23505" not in replay_result.stderr or "conflict" not in replay_result.stderr.lower():
        raise RuntimeError(f"Expected a source-changing operation-key conflict: {replay_result.stderr}")
    replay_state = one_line(pg, options.name, """
      select (select count(*) from public.vision_variants),
        (select count(*) from public.vision_variant_sources),
        (select sum(simulated_cost_micros) from public.vision_variants);
    """)
    if replay_state != "1|2|36654":
        raise RuntimeError(f"Concurrent idempotency stored an invalid state: {replay_state}")
    print("OK V1.4 DB same operation key with different sources is rejected after lock wait.", flush=True)

    if one_line(pg, options.name, untouched_sql) != untouched:
        raise RuntimeError("Vision concurrency changed real AI limits, reservations, or usage")
    print("OK V1.4 DB concurrency leaves real AI controls and usage untouched.", flush=True)


if __name__ == "__main__":
    main()
