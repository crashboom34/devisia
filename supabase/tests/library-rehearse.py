"""Qualify Library V1.8 on fresh clones of a sealed Supplier demonstration."""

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
MIGRATION = TESTS.parent / "migrations/20261214160000_work_library.sql"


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
    parser.add_argument("--source-suffix", default="ci")
    parser.add_argument("--suffix", default="ci")
    parser.add_argument("--evidence-dir", required=True)
    args = parser.parse_args()
    if args.port not in (55457, 55492) or args.user != "postgres" \
       or not re.fullmatch(r"[a-z0-9_]{1,20}", args.source_suffix) \
       or not re.fullmatch(r"[a-z0-9_]{1,20}", args.suffix):
        parser.error("Use named disposable local PostgreSQL 17 suffixes")
    try:
        evidence_dir = prepare_evidence_directory(args.evidence_dir)
    except (OSError, ValueError) as error:
        parser.error(str(error))
    source = "devisia137_sup17_demo_" + args.source_suffix
    pg = PostgreSQL(args.psql, args.port, args.user)

    source_check = pg.run(source, sql="""
      begin read only;
      select current_setting('server_version_num')::integer between 170000 and 179999,
        inet_server_addr()='127.0.0.1'::inet,
        to_regclass('private.supplier_settings') is not null,
        to_regclass('private.work_library_settings') is null,
        (select count(*)=1 from private.supplier_workspaces),
        (select count(*)=5 from private.supplier_sources),
        (select count(*)=0 from private.supplier_approvals),
        (select current_revision=0 from private.tce_workspaces
          where id='16800000-0000-4000-a000-000000000001'),
        (select quote_status='accepted' and revision=1 and estimate_number='DEV-TCE-001'
          from public.estimates where id='16800000-0000-4000-b000-000000000001'),
        (select count(*)=0 from public.job_cost_entries),
        not exists(select from private.beta_features where feature_key='work_library');
      rollback;
    """, capture=True).stdout.strip()
    if source_check != "t|t|t|t|t|t|t|t|t|t|t":
        raise RuntimeError(f"Unsafe or incomplete Supplier source template: {source_check}")

    profiles = json.loads((REPO / "scripts/backup/migration_profiles.json").read_bytes())["profiles"]
    supplier = profiles["candidate_supplier_v1_7_analysis"]["versions"]
    expected = [*supplier, "20261214160000"]
    if len(expected) != 76 or profiles["candidate_work_library_v1_8"]["versions"] != expected:
        raise RuntimeError("Unexpected work library migration profile")

    study = "devisia137_lib18_study_" + args.suffix
    demo = "devisia137_lib18_demo_" + args.suffix
    race = "devisia137_lib18_race_" + args.suffix
    pg.clone(study, source)
    migration_digest = sha256(MIGRATION)
    pg.run(study, path=MIGRATION)
    if sha256(MIGRATION) != migration_digest:
        raise RuntimeError("Library migration changed during qualification")
    pg.run(study, path=TESTS / "library-closed.sql")

    pg.clone(demo, study)
    pg.run(demo, path=TESTS / "library-fixture.sql")
    pg.run(demo, path=TESTS / "library-workspace.sql")

    pg.clone(race, demo)
    subprocess.run([
        sys.executable, "-B", str(TESTS / "library-concurrency.py"),
        "--psql", args.psql, "--port", str(args.port), "--user", args.user, "--name", race,
    ], check=True, timeout=180)

    source_post = pg.run(source, sql="""
      begin read only;
      select to_regclass('private.work_library_settings') is null,
        (select count(*)=0 from private.supplier_approvals),
        (select current_revision=0 from private.supplier_workspaces
          where id='17800000-0000-4000-a000-000000000001'),
        (select quote_status='accepted' and revision=1 from public.estimates
          where id='16800000-0000-4000-b000-000000000001'),
        (select count(*)=0 from public.job_cost_entries);
      rollback;
    """, capture=True).stdout.strip()
    if source_post != "t|t|t|t|t":
        raise RuntimeError(f"Source Supplier template changed: {source_post}")

    demo_state = json.loads(pg.run(demo, sql="""
      select jsonb_build_object(
        'organizationStateCount',(select count(*) from private.work_library_organization_states),
        'workspaceCount',(select count(*) from private.work_library_workspaces),
        'versionCount',(select count(*) from private.work_library_versions),
        'applicationCount',(select count(*) from private.work_library_applications),
        'requestCount',(select count(*) from private.work_library_requests),
        'mainRevision',(select current_version from private.work_library_organization_states
          where organization_id='13700000-0000-4000-8000-000000000002'),
        'fingerprint',private.work_library_fingerprint('18800000-0000-4000-a000-000000000001'),
        'readEnabled',(select read_enabled from private.work_library_settings where id),
        'writeEnabled',(select write_enabled from private.work_library_settings where id),
        'featureMode',(select mode from private.beta_features where feature_key='work_library'),
        'supplierMode',(select mode from private.beta_features where feature_key='supplier_analysis'),
        'tceMode',(select mode from private.beta_features where feature_key='tce_costing'),
        'acceptedStatus',(select quote_status from public.estimates
          where id='16800000-0000-4000-b000-000000000001'),
        'acceptedVersion',(select revision from public.estimates
          where id='16800000-0000-4000-b000-000000000001'),
        'jobCostCount',(select count(*) from public.job_cost_entries),
        'publicDraftCount',(select count(*) from public.estimates where estimate_number='DEV-OUV-002')
      );
    """, capture=True).stdout.strip())
    if demo_state != {
        "organizationStateCount": 2, "workspaceCount": 2, "versionCount": 0,
        "applicationCount": 0, "requestCount": 0, "mainRevision": 0,
        "fingerprint": demo_state.get("fingerprint"), "readEnabled": True, "writeEnabled": True,
        "featureMode": "beta", "supplierMode": "closed", "tceMode": "closed",
        "acceptedStatus": "accepted", "acceptedVersion": 1, "jobCostCount": 0,
        "publicDraftCount": 0,
    } or not re.fullmatch(r"[0-9a-f]{64}", demo_state.get("fingerprint", "")):
        raise RuntimeError(f"Unexpected pristine library demonstration: {demo_state}")

    test_paths = (
        TESTS / "library-closed.sql", TESTS / "library-fixture.sql",
        TESTS / "library-workspace.sql", TESTS / "library-concurrency.py",
    )
    result = {
        "status": "PASS", "port": args.port, "sourceDatabase": source, "sourceReadOnly": True,
        "studyDatabase": study, "demoDatabase": demo, "raceDatabase": race,
        "profile": "candidate_work_library_v1_8", "profileCount": 76,
        "migrationSha256": migration_digest, "runnerSha256": sha256(Path(__file__)),
        "testSha256": {path.name: sha256(path) for path in test_paths},
        "rpc": {
            "read": "get_work_library(p_project_id uuid)",
            "record": "record_work_library(p_project_id uuid,p_expected_revision integer,p_fingerprint text,p_action text,p_parameters jsonb,p_version integer,p_draft text,p_request_id uuid)",
        },
        "fixtures": {
            "ownerId": "13700000-0000-4000-8000-000000000002",
            "employeeId": "13700000-0000-4000-8000-000000000005",
            "organizationId": "13700000-0000-4000-8000-000000000002",
            "secondOrganizationId": "13700000-0000-4000-8000-000000000005",
            "projectId": "13700000-0000-4000-9000-000000000002",
            "secondProjectId": "18800000-0000-4000-9000-000000000002",
            "workspaceId": "18800000-0000-4000-a000-000000000001",
            "secondWorkspaceId": "18800000-0000-4000-a000-000000000002",
            "acceptedEstimateId": "16800000-0000-4000-b000-000000000001",
            "acceptedItemId": "16800000-0000-4000-c000-000000000004",
        },
        "demoState": demo_state, "networkCalls": 0, "providerCalls": 0, "productionChanges": 0,
    }
    receipt_name = f"library-rehearsal-{args.port}-{args.suffix}.json"
    if not re.fullmatch(r"library-rehearsal-(55457|55492)-[a-z0-9_]{1,20}\.json", receipt_name):
        raise RuntimeError("Unexpected library receipt name")
    receipt = evidence_dir / receipt_name
    if is_reparse_point(evidence_dir) or receipt.parent.resolve(strict=True) != evidence_dir:
        raise RuntimeError("Evidence directory changed before receipt creation")
    result["receipt"] = str(receipt)
    with receipt.open("x", encoding="utf-8", newline="\n") as stream:
        stream.write(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
