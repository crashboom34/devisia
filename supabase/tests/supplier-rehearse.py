"""Qualify supplier V1.7 on fresh clones of a sealed TCE demonstration."""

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
MIGRATION = TESTS.parent / "migrations/20261214150000_supplier_analysis.sql"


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
    requested.mkdir(parents=False,exist_ok=False)
    if is_reparse_point(requested):
        raise ValueError("created evidence directory is a link or junction")
    return requested.resolve(strict=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port",type=int,required=True)
    parser.add_argument("--user",default="postgres")
    parser.add_argument("--psql",default="psql")
    parser.add_argument("--source-suffix",default="ci")
    parser.add_argument("--suffix",default="ci")
    parser.add_argument("--evidence-dir",required=True)
    args = parser.parse_args()
    if args.port not in (55457,55492) or args.user!="postgres" \
       or not re.fullmatch(r"[a-z0-9_]{1,20}",args.source_suffix) \
       or not re.fullmatch(r"[a-z0-9_]{1,20}",args.suffix):
        parser.error("Use named disposable local PostgreSQL 17 suffixes")
    try:
        evidence_dir=prepare_evidence_directory(args.evidence_dir)
    except (OSError,ValueError) as error:
        parser.error(str(error))
    source="devisia137_tce16_demo_"+args.source_suffix
    pg=PostgreSQL(args.psql,args.port,args.user)

    source_check=pg.run(source,sql="""
      begin read only;
      select current_setting('server_version_num')::integer between 170000 and 179999,
        inet_server_addr()='127.0.0.1'::inet,
        to_regclass('private.tce_settings') is not null,
        to_regclass('private.supplier_settings') is null,
        (select count(*)=1 from private.tce_workspaces),
        (select current_revision=0 from private.tce_workspaces
          where id='16800000-0000-4000-a000-000000000001'),
        (select quote_status='accepted' and revision=1 and estimate_number='DEV-TCE-001'
          from public.estimates where id='16800000-0000-4000-b000-000000000001'),
        (select lock_version=2 and last_confirmation_id is not null
          from private.bim_workspaces where id='15800000-0000-4000-a000-000000000001'),
        (select count(*)=0 from public.job_cost_entries),
        not exists(select from private.beta_features where feature_key='supplier_analysis');
      rollback;
    """,capture=True).stdout.strip()
    if source_check!="t|t|t|t|t|t|t|t|t|t":
        raise RuntimeError(f"Unsafe or incomplete TCE source template: {source_check}")

    profiles=json.loads((REPO/"scripts/backup/migration_profiles.json").read_bytes())["profiles"]
    tce=profiles["candidate_tce_v1_6_costing"]["versions"]
    expected=[*tce,"20261214150000"]
    if len(expected)!=75 or profiles["candidate_supplier_v1_7_analysis"]["versions"]!=expected:
        raise RuntimeError("Unexpected supplier migration profile")

    study="devisia137_sup17_study_"+args.suffix
    demo="devisia137_sup17_demo_"+args.suffix
    race="devisia137_sup17_race_"+args.suffix
    pg.clone(study,source)
    migration_digest=sha256(MIGRATION)
    pg.run(study,path=MIGRATION)
    if sha256(MIGRATION)!=migration_digest:
        raise RuntimeError("Supplier migration changed during qualification")
    pg.run(study,path=TESTS/"supplier-closed.sql")

    pg.clone(demo,study)
    pg.run(demo,path=TESTS/"supplier-fixture.sql")
    pg.run(demo,path=TESTS/"supplier-workspace.sql")

    pg.clone(race,demo)
    subprocess.run([
        sys.executable,"-B",str(TESTS/"supplier-concurrency.py"),
        "--psql",args.psql,"--port",str(args.port),"--user",args.user,"--name",race,
    ],check=True,timeout=180)

    source_post=pg.run(source,sql="""
      begin read only;
      select to_regclass('private.supplier_settings') is null,
        (select current_revision=0 from private.tce_workspaces
          where id='16800000-0000-4000-a000-000000000001'),
        (select quote_status='accepted' and revision=1 from public.estimates
          where id='16800000-0000-4000-b000-000000000001'),
        (select count(*)=0 from public.job_cost_entries);
      rollback;
    """,capture=True).stdout.strip()
    if source_post!="t|t|t|t":
        raise RuntimeError(f"Source TCE template changed: {source_post}")

    demo_state=json.loads(pg.run(demo,sql="""
      select jsonb_build_object(
        'workspaceCount',(select count(*) from private.supplier_workspaces),
        'sourceCount',(select count(*) from private.supplier_sources),
        'approvalCount',(select count(*) from private.supplier_approvals),
        'workspaceRevision',(select current_revision from private.supplier_workspaces
          where id='17800000-0000-4000-a000-000000000001'),
        'fingerprint',private.supplier_source_fingerprint('17800000-0000-4000-a000-000000000001'),
        'cleanScanCount',(select count(*) from private.plan_scan_jobs where status='clean'
          and version_id between '17800000-0000-4000-c000-000000000001'
          and '17800000-0000-4000-c000-000000000005'),
        'storageMetadataCount',(select count(*) from storage.objects where bucket_id='project-plans'
          and name like '%/17800000-0000-4000-c000-%'),
        'readEnabled',(select read_enabled from private.supplier_settings where id),
        'writeEnabled',(select write_enabled from private.supplier_settings where id),
        'featureMode',(select mode from private.beta_features where feature_key='supplier_analysis'),
        'tceRevision',(select current_revision from private.tce_workspaces
          where id='16800000-0000-4000-a000-000000000001'),
        'quoteStatus',(select quote_status from public.estimates
          where id='16800000-0000-4000-b000-000000000001'),
        'quoteVersion',(select revision from public.estimates
          where id='16800000-0000-4000-b000-000000000001'),
        'jobCostCount',(select count(*) from public.job_cost_entries),
        'paymentsNone',(select bool_and(payment_status='none') from private.supplier_sources)
      );
    """,capture=True).stdout.strip())
    expected_state={
        "workspaceCount":1,"sourceCount":5,"approvalCount":0,"workspaceRevision":0,
        "fingerprint":"eeee03d2f988edad58078ef7deb40eea2a0957e011d7a1a40b6b87a0732f2b60",
        "cleanScanCount":5,"storageMetadataCount":5,"readEnabled":True,"writeEnabled":True,
        "featureMode":"beta","tceRevision":0,"quoteStatus":"accepted","quoteVersion":1,
        "jobCostCount":0,"paymentsNone":True,
    }
    if demo_state!=expected_state:
        raise RuntimeError(f"Unexpected pristine supplier demonstration: {demo_state}")

    test_paths=(
        TESTS/"supplier-closed.sql",TESTS/"supplier-fixture.sql",
        TESTS/"supplier-workspace.sql",TESTS/"supplier-concurrency.py",
    )
    result={
        "status":"PASS","port":args.port,"sourceDatabase":source,"sourceReadOnly":True,
        "studyDatabase":study,"demoDatabase":demo,"raceDatabase":race,
        "profile":"candidate_supplier_v1_7_analysis","profileCount":75,
        "migrationSha256":migration_digest,"runnerSha256":sha256(Path(__file__)),
        "testSha256":{path.name:sha256(path) for path in test_paths},
        "rpc":{
          "read":"get_supplier_workspace(p_project_id uuid)",
          "approve":"approve_supplier_document(p_project_id uuid,p_expected_revision integer,p_fingerprint text,p_document_version_id uuid,p_sha256 text,p_unit_cents integer,p_received integer,p_request_id uuid)",
        },
        "fixtures":{
          "ownerId":"13700000-0000-4000-8000-000000000002",
          "employeeId":"13700000-0000-4000-8000-000000000005",
          "organizationId":"13700000-0000-4000-8000-000000000002",
          "secondOrganizationId":"13700000-0000-4000-8000-000000000005",
          "projectId":"13700000-0000-4000-9000-000000000002",
          "secondProjectId":"15800000-0000-4000-9000-000000000005",
          "workspaceId":"17800000-0000-4000-a000-000000000001",
          "documentVersionIds":[
            "17800000-0000-4000-c000-000000000001","17800000-0000-4000-c000-000000000002",
            "17800000-0000-4000-c000-000000000003","17800000-0000-4000-c000-000000000004",
            "17800000-0000-4000-c000-000000000005",
          ],
        },
        "demoState":expected_state,"networkCalls":0,"providerCalls":0,"productionChanges":0,
    }
    receipt_name=f"supplier-rehearsal-{args.port}-{args.suffix}.json"
    if not re.fullmatch(r"supplier-rehearsal-(55457|55492)-[a-z0-9_]{1,20}\.json",receipt_name):
        raise RuntimeError("Unexpected supplier receipt name")
    receipt=evidence_dir/receipt_name
    if is_reparse_point(evidence_dir) or receipt.parent.resolve(strict=True)!=evidence_dir:
        raise RuntimeError("Evidence directory changed before receipt creation")
    result["receipt"]=str(receipt)
    with receipt.open("x",encoding="utf-8",newline="\n") as stream:
        stream.write(json.dumps(result,ensure_ascii=False,indent=2)+"\n")
    print(json.dumps(result,ensure_ascii=False))


if __name__=="__main__":
    main()
