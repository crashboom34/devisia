"""Qualify Vision on fresh, named loopback clones of the tested workspace."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import runpy
import subprocess
import sys


TESTS = Path(__file__).resolve().parent
REPO = TESTS.parents[1]
PostgreSQL = runpy.run_path(str(TESTS / "commercial-rehearse.py"))["PostgreSQL"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--user", default="postgres")
    parser.add_argument("--psql", default="psql")
    parser.add_argument("--base", default="devisia137_ci_workspace")
    parser.add_argument("--suffix", default="ci")
    args = parser.parse_args()
    if (args.port not in (55457, 55492) or args.user != "postgres"
            or not re.fullmatch(r"devisia137_[a-z][a-z0-9_]{0,40}_workspace", args.base)
            or not re.fullmatch(r"[a-z0-9_]{1,24}", args.suffix)):
        parser.error("Use a named disposable PostgreSQL 17 workspace on loopback")
    pg = PostgreSQL(args.psql, args.port, args.user)
    check = pg.run(args.base, sql="""
      select current_setting('server_version_num')::int between 170000 and 179999,
        inet_server_addr() = '127.0.0.1'::inet,
        to_regprocedure('private.workspace_project_usage(uuid,timestamp with time zone,integer)') is not null,
        to_regclass('private.vision_settings') is null,
        exists(select from private.beta_features where feature_key='plan_vision' and mode='closed' and not available),
        exists(select from public.projects where id='13700000-0000-4000-9000-000000000002');
    """, capture=True).stdout.strip()
    if check != "t|t|t|t|t|t":
        raise RuntimeError("The workspace must include the quota correction and closed Vision gates")
    profiles = json.loads((REPO / "scripts/backup/migration_profiles.json").read_bytes())["profiles"]
    expected = profiles["candidate_workspace_v1_3_8_quota_separated"]["versions"] + ["20261214120000"]
    if len(expected) != 72 or expected != profiles["candidate_vision_v1_4_simulation"]["versions"]:
        raise RuntimeError("Unexpected Vision profile")
    base = "devisia137_vision14_study_" + args.suffix + "_workspace"
    demo = "devisia137_vision14_demo_" + args.suffix
    race = "devisia137_vision14_race_" + args.suffix
    pg.clone(base, args.base)
    source = TESTS.parent / "migrations/20261214120000_vision_persistence.sql"
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    pg.run(base, path=source)
    if hashlib.sha256(source.read_bytes()).hexdigest() != digest:
        raise RuntimeError("Migration changed during the test")
    pg.run(base, path=TESTS / "vision-closed.sql")
    pg.run(base, path=TESTS / "vision-persistence.sql")
    pg.clone(demo, base)
    pg.run(demo, path=TESTS / "vision-persistence-fixture.sql")
    pg.clone(race, demo)
    subprocess.run([sys.executable, "-B", str(TESTS / "vision-persistence-concurrency.py"),
                    "--psql", args.psql, "--port", str(args.port), "--user", args.user,
                    "--name", race], check=True, timeout=180)
    print(json.dumps({"migration_sha256": digest, "profile_count": 72, "database": demo}))


if __name__ == "__main__":
    main()
