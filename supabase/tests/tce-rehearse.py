"""Qualify TCE V1.6 on fresh clones of the sealed BIM demonstration."""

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
MIGRATION = TESTS.parent / "migrations/20261214140000_tce_workspace.sql"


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
    parser.add_argument("--base", default="devisia137_bim15_demo_ci")
    parser.add_argument("--suffix", default="ci")
    parser.add_argument("--evidence-dir", required=True)
    args = parser.parse_args()
    if args.port not in (55457, 55492) or args.user != "postgres" \
       or not re.fullmatch(r"devisia137_bim15_demo_[a-z0-9_]{1,28}", args.base) \
       or not re.fullmatch(r"[a-z0-9_]{1,20}", args.suffix):
        parser.error("Use a sealed BIM demonstration and named local PostgreSQL 17 target")
    try:
        evidence_dir = prepare_evidence_directory(args.evidence_dir)
    except (OSError, ValueError) as error:
        parser.error(str(error))

    pg = PostgreSQL(args.psql, args.port, args.user)
    check = pg.run(args.base, sql="""
      begin read only;
      select current_setting('server_version_num')::integer between 170000 and 179999,
        inet_server_addr()='127.0.0.1'::inet,
        to_regclass('private.bim_settings') is not null,
        to_regclass('private.tce_settings') is null,
        (select count(*)=1 from private.bim_workspaces),
        (select count(*)=0 from private.bim_control_confirmations),
        (select lock_version=1 from private.bim_workspaces
          where id='15800000-0000-4000-a000-000000000001'),
        private.bim_sources_valid('15800000-0000-4000-a000-000000000001'),
        not exists(select from private.beta_features where feature_key='tce_costing'),
        exists(select from private.beta_features where feature_key='plan_bim_import'
          and mode='closed' and not available and not editable),
        not exists(select from private.beta_features where feature_key='plan_bim_export');
      rollback;
    """, capture=True).stdout.strip()
    if check != "t|t|t|t|t|t|t|t|t|t|t":
        raise RuntimeError(f"Unsafe or incomplete BIM template: {check}")

    profiles = json.loads((REPO / "scripts/backup/migration_profiles.json").read_bytes())["profiles"]
    bim = profiles["candidate_bim_v1_5_reconstruction"]["versions"]
    expected = [*bim, "20261214140000"]
    if len(expected) != 74 or profiles["candidate_tce_v1_6_costing"]["versions"] != expected:
        raise RuntimeError("Unexpected TCE migration profile")

    study = "devisia137_tce16_study_" + args.suffix
    demo = "devisia137_tce16_demo_" + args.suffix
    race = "devisia137_tce16_race_" + args.suffix
    pg.clone(study, args.base)
    migration_digest = sha256(MIGRATION)
    pg.run(study, path=MIGRATION)
    if sha256(MIGRATION) != migration_digest:
        raise RuntimeError("TCE migration changed during qualification")
    pg.run(study, path=TESTS / "tce-closed.sql")

    pg.clone(demo, study)
    pg.run(demo, path=TESTS / "tce-fixture.sql")
    pg.run(demo, path=TESTS / "tce-workspace.sql")

    pg.clone(race, demo)
    subprocess.run([
        sys.executable, "-B", str(TESTS / "tce-concurrency.py"),
        "--psql", args.psql, "--port", str(args.port), "--user", args.user,
        "--name", race,
    ], check=True, timeout=180)

    demo_state = json.loads(pg.run(demo, sql="""
      select jsonb_build_object(
        'workspaceCount',(select count(*) from private.tce_workspaces),
        'revisionCount',(select count(*) from private.tce_revisions),
        'workspaceRevision',(select current_revision from private.tce_workspaces
          where id='16800000-0000-4000-a000-000000000001'),
        'bimConfirmationCount',(select count(*) from private.bim_control_confirmations),
        'bimWorkspaceRevision',(select lock_version from private.bim_workspaces
          where id='15800000-0000-4000-a000-000000000001'),
        'sourceFingerprint',(select source_fingerprint from private.bim_workspace_revisions
          where workspace_id='15800000-0000-4000-a000-000000000001' and revision=1),
        'quoteId',(select quote_id from private.tce_workspaces
          where id='16800000-0000-4000-a000-000000000001'),
        'quoteNumber',(select estimate_number from public.estimates
          where id='16800000-0000-4000-b000-000000000001'),
        'quoteStatus',(select quote_status from public.estimates
          where id='16800000-0000-4000-b000-000000000001'),
        'quoteVersion',(select revision from public.estimates
          where id='16800000-0000-4000-b000-000000000001'),
        'quoteFingerprint',(private.tce_quote_snapshot(
          '16800000-0000-4000-b000-000000000001')->>'fingerprint'),
        'readEnabled',(select read_enabled from private.tce_settings where id),
        'writeEnabled',(select write_enabled from private.tce_settings where id),
        'visionStopped',(select ai_stopped and not provider_calls_allowed from private.vision_settings where id)
      );
    """, capture=True).stdout.strip())
    expected_state = {
        "workspaceCount": 1,
        "revisionCount": 0,
        "workspaceRevision": 0,
        "bimConfirmationCount": 1,
        "bimWorkspaceRevision": 2,
        "sourceFingerprint": "401a58e070a5a7fcb96a931df0e1e8a08edc2dee3bbc25a63715d0ecff8776f7",
        "quoteId": "16800000-0000-4000-b000-000000000001",
        "quoteNumber": "DEV-TCE-001",
        "quoteStatus": "accepted",
        "quoteVersion": 1,
        "quoteFingerprint": demo_state.get("quoteFingerprint"),
        "readEnabled": True,
        "writeEnabled": True,
        "visionStopped": True,
    }
    if not re.fullmatch(r"[0-9a-f]{64}", demo_state.get("quoteFingerprint", "")) \
       or demo_state != expected_state:
        raise RuntimeError(f"Unexpected pristine TCE demonstration: {demo_state}")

    result = {
        "status": "PASS",
        "port": args.port,
        "sourceDatabase": args.base,
        "sourceReadOnly": True,
        "studyDatabase": study,
        "demoDatabase": demo,
        "raceDatabase": race,
        "profile": "candidate_tce_v1_6_costing",
        "profileCount": 74,
        "migrationSha256": migration_digest,
        "testSha256": {
            path.name: sha256(path) for path in (
                TESTS / "tce-closed.sql", TESTS / "tce-fixture.sql",
                TESTS / "tce-workspace.sql", TESTS / "tce-concurrency.py",
            )
        },
        "rpc": {
            "read": "get_project_tce_workspace(p_project_id uuid)",
            "save": "save_project_tce_revision(p_project_id uuid,p_expected_revision integer,p_bim_revision integer,p_source_fingerprint text,p_quote_fingerprint text,p_request_id uuid,p_price_date date,p_lines jsonb)",
        },
        "fixtures": {
            "ownerId": "13700000-0000-4000-8000-000000000002",
            "memberId": "13700000-0000-4000-8000-000000000005",
            "superAdminId": "13700000-0000-4000-8000-000000000001",
            "organizationId": "13700000-0000-4000-8000-000000000002",
            "projectId": "13700000-0000-4000-9000-000000000002",
            "workspaceId": "16800000-0000-4000-a000-000000000001",
            "quoteId": "16800000-0000-4000-b000-000000000001",
            "quoteItemIds": [
                "16800000-0000-4000-c000-000000000001",
                "16800000-0000-4000-c000-000000000002",
                "16800000-0000-4000-c000-000000000004",
            ],
        },
        "demoState": expected_state,
        "networkCalls": 0,
        "providerCalls": 0,
        "productionChanges": 0,
    }
    receipt_name = f"tce-rehearsal-{args.port}-{args.suffix}.json"
    if not re.fullmatch(r"tce-rehearsal-(55457|55492)-[a-z0-9_]{1,20}\.json", receipt_name):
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
