"""Qualify BIM V1.5 on fresh clones of the sealed Vision demonstration."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import stat
import subprocess
import sys


TESTS = Path(__file__).resolve().parent
REPO = TESTS.parents[1]
PostgreSQL = runpy.run_path(str(TESTS / "commercial-rehearse.py"))["PostgreSQL"]
MIGRATION = TESTS.parent / "migrations/20261214130000_bim_workspace.sql"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def is_reparse_point(path: Path) -> bool:
    attributes = getattr(os.lstat(path), "st_file_attributes", 0)
    return path.is_symlink() or bool(attributes & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0))


def prepare_evidence_directory(raw_path: str) -> Path:
    requested = Path(raw_path)
    if not requested.is_absolute():
        raise ValueError("--evidence-dir must be an absolute external path")
    parent = requested.parent
    if not parent.is_dir():
        raise ValueError("--evidence-dir parent must already exist")
    for existing in (parent, *parent.parents):
        if existing.exists() and is_reparse_point(existing):
            raise ValueError("--evidence-dir must not traverse a link or junction")
    resolved = requested.resolve(strict=False)
    repository = REPO.resolve(strict=True)
    if resolved == repository or repository in resolved.parents:
        raise ValueError("--evidence-dir must be outside the repository")
    if requested.exists() or requested.is_symlink():
        raise FileExistsError("--evidence-dir must be new and must not be reused")
    requested.mkdir(parents=False, exist_ok=False)
    if is_reparse_point(requested):
        raise ValueError("created evidence directory is a link or junction")
    return requested.resolve(strict=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--user", default="postgres")
    parser.add_argument("--psql", default="psql")
    parser.add_argument("--base", default="devisia137_vision14_demo_ci")
    parser.add_argument("--suffix", default="ci")
    parser.add_argument("--evidence-dir")
    args = parser.parse_args()
    if args.port not in (55457, 55492) or args.user != "postgres" \
       or not re.fullmatch(r"devisia137_vision14_demo_[a-z0-9_]{1,28}", args.base) \
       or not re.fullmatch(r"[a-z0-9_]{1,20}", args.suffix):
        parser.error("Use a sealed Vision demonstration and named local PostgreSQL 17 target")

    try:
        evidence_dir = prepare_evidence_directory(args.evidence_dir) if args.evidence_dir else None
    except (OSError, ValueError) as error:
        parser.error(str(error))

    pg = PostgreSQL(args.psql, args.port, args.user)
    check = pg.run(args.base, sql="""
      begin read only;
      select current_setting('server_version_num')::integer between 170000 and 179999,
        inet_server_addr()='127.0.0.1'::inet,
        to_regclass('private.vision_settings') is not null,
        to_regclass('private.bim_settings') is null,
        (select count(*)=2 from public.plan_document_versions
          where id in ('14800000-0000-4000-c000-000000000001','14800000-0000-4000-c000-000000000002')
            and validation_status='validated' and deleted_at is null),
        exists(select from private.beta_features where feature_key='plan_bim_import'
          and mode='closed' and not available and not editable),
        not exists(select from private.beta_features where feature_key='plan_bim_export');
      rollback;
    """, capture=True).stdout.strip()
    if check != "t|t|t|t|t|t|t":
        raise RuntimeError(f"Unsafe or incomplete Vision template: {check}")

    profiles = json.loads((REPO / "scripts/backup/migration_profiles.json").read_bytes())["profiles"]
    vision = profiles["candidate_vision_v1_4_simulation"]["versions"]
    expected = [*vision, "20261214130000"]
    if len(expected) != 73 or profiles["candidate_bim_v1_5_reconstruction"]["versions"] != expected:
        raise RuntimeError("Unexpected BIM migration profile")

    study = "devisia137_bim15_study_" + args.suffix
    demo = "devisia137_bim15_demo_" + args.suffix
    race = "devisia137_bim15_race_" + args.suffix
    pg.clone(study, args.base)
    migration_digest = sha256(MIGRATION)
    pg.run(study, path=MIGRATION)
    if sha256(MIGRATION) != migration_digest:
        raise RuntimeError("BIM migration changed during qualification")
    pg.run(study, path=TESTS / "bim-closed.sql")

    pg.clone(demo, study)
    pg.run(demo, path=TESTS / "bim-fixture.sql")
    pg.run(demo, path=TESTS / "bim-workspace.sql")

    pg.clone(race, demo)
    subprocess.run([
        sys.executable, "-B", str(TESTS / "bim-concurrency.py"),
        "--psql", args.psql, "--port", str(args.port), "--user", args.user,
        "--name", race,
    ], check=True, timeout=180)

    demo_state = pg.run(demo, sql="""
      select jsonb_build_object(
        'workspaceCount',(select count(*) from private.bim_workspaces),
        'confirmationCount',(select count(*) from private.bim_control_confirmations),
        'workspaceRevision',(select lock_version from private.bim_workspaces
          where id='15800000-0000-4000-a000-000000000001'),
        'sourceFingerprint',(select source_fingerprint from private.bim_workspace_revisions
          where workspace_id='15800000-0000-4000-a000-000000000001' and revision=1),
        'importClosed',(select mode='closed' and not available and not editable
          from private.beta_features where feature_key='plan_bim_import'),
        'exportAbsent',not exists(select from private.beta_features where feature_key='plan_bim_export'),
        'visionStopped',(select ai_stopped and not provider_calls_allowed from private.vision_settings where id)
      );
    """, capture=True).stdout.strip()
    expected_state = {
        "workspaceCount": 1,
        "confirmationCount": 0,
        "workspaceRevision": 1,
        "sourceFingerprint": "401a58e070a5a7fcb96a931df0e1e8a08edc2dee3bbc25a63715d0ecff8776f7",
        "importClosed": True,
        "exportAbsent": True,
        "visionStopped": True,
    }
    if json.loads(demo_state) != expected_state:
        raise RuntimeError(f"Unexpected pristine BIM demonstration: {demo_state}")

    result = {
        "status": "PASS",
        "port": args.port,
        "sourceDatabase": args.base,
        "sourceReadOnly": True,
        "studyDatabase": study,
        "demoDatabase": demo,
        "raceDatabase": race,
        "profile": "candidate_bim_v1_5_reconstruction",
        "profileCount": 73,
        "migrationSha256": migration_digest,
        "testSha256": {
            path.name: sha256(path) for path in (
                TESTS / "bim-closed.sql", TESTS / "bim-fixture.sql",
                TESTS / "bim-workspace.sql", TESTS / "bim-concurrency.py",
            )
        },
        "rpc": {
            "read": "get_bim_workspace(p_project_id uuid)",
            "confirm": "confirm_bim_control_measurement(p_project_id uuid,p_expected_revision bigint,p_source_ids uuid[],p_measurement_mm integer,p_idempotency_key uuid)",
        },
        "fixtures": {
            "ownerId": "13700000-0000-4000-8000-000000000002",
            "memberId": "13700000-0000-4000-8000-000000000005",
            "organizationId": "13700000-0000-4000-8000-000000000002",
            "projectId": "13700000-0000-4000-9000-000000000002",
            "workspaceId": "15800000-0000-4000-a000-000000000001",
            "sourceIds": [
                "15800000-0000-4000-d000-000000000001",
                "15800000-0000-4000-d000-000000000002",
            ],
            "expectedMm": 6400,
            "toleranceMm": 10,
        },
        "demoState": expected_state,
        "networkCalls": 0,
        "providerCalls": 0,
        "productionChanges": 0,
    }
    if evidence_dir:
        receipt_name = f"bim-rehearsal-{args.port}-{args.suffix}.json"
        if not re.fullmatch(r"bim-rehearsal-(55457|55492)-[a-z0-9_]{1,20}\.json", receipt_name):
            raise RuntimeError("Unexpected evidence receipt name")
        receipt = evidence_dir / receipt_name
        if is_reparse_point(evidence_dir) or receipt.parent.resolve(strict=True) != evidence_dir:
            raise RuntimeError("Evidence directory changed before receipt creation")
        result["receipt"] = str(receipt)
        with receipt.open("x", encoding="utf-8", newline="\n") as stream:
            stream.write(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
