"""Qualify ERP V2.0 on fresh local clones of the sealed Library demonstration."""
import argparse, hashlib, json, os, re, runpy, stat, subprocess, sys
from pathlib import Path
TESTS=Path(__file__).resolve().parent; REPO=TESTS.parents[1]
PostgreSQL=runpy.run_path(str(TESTS/"commercial-rehearse.py"))["PostgreSQL"]
MIGRATION=TESTS.parent/"migrations/20261214170000_erp_site.sql"
def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def reparse(path):
    attr=getattr(os.lstat(path),"st_file_attributes",0)
    return path.is_symlink() or bool(attr & getattr(stat,"FILE_ATTRIBUTE_REPARSE_POINT",0))
def evidence(raw):
    requested=Path(raw)
    if not requested.is_absolute() or not requested.parent.is_dir(): raise ValueError("--evidence-dir must be a new absolute path with existing parent")
    for item in (requested.parent,*requested.parent.parents):
        if item.exists() and reparse(item): raise ValueError("--evidence-dir must not traverse link or junction")
    resolved=requested.resolve(strict=False); repo=REPO.resolve(strict=True)
    if resolved==repo or repo in resolved.parents: raise ValueError("--evidence-dir must be outside repository")
    if requested.exists() or requested.is_symlink(): raise FileExistsError("--evidence-dir must be new")
    requested.mkdir(parents=False,exist_ok=False)
    if reparse(requested): raise ValueError("created evidence directory is a link or junction")
    return requested.resolve(strict=True)
def main():
    p=argparse.ArgumentParser(description=__doc__); p.add_argument("--port",type=int,required=True); p.add_argument("--user",default="postgres"); p.add_argument("--psql",default="psql"); p.add_argument("--source-suffix",default="ci"); p.add_argument("--suffix",default="ci"); p.add_argument("--evidence-dir",required=True); a=p.parse_args()
    if a.port not in (55457,55492) or a.user!="postgres" or not re.fullmatch(r"[a-z0-9_]{1,20}",a.source_suffix) or not re.fullmatch(r"[a-z0-9_]{1,20}",a.suffix): p.error("named disposable local PG17 suffixes required")
    try: out=evidence(a.evidence_dir)
    except (OSError,ValueError) as err: p.error(str(err))
    source="devisia137_lib18_demo_"+a.source_suffix; study="devisia137_erp20_study_"+a.suffix; demo="devisia137_erp20_demo_"+a.suffix; race="devisia137_erp20_race_"+a.suffix
    pg=PostgreSQL(a.psql,a.port,a.user)
    source_before=pg.run(source,sql="""begin read only; select current_setting('server_version_num')::int between 170000 and 179999,inet_server_addr()='127.0.0.1'::inet,to_regclass('private.work_library_settings') is not null,to_regclass('private.erp_settings') is null,(select count(*)=0 from public.jobs),(select count(*)=0 from public.time_entries),(select count(*)=0 from public.job_cost_entries); rollback;""",capture=True).stdout.strip()
    if source_before!="t|t|t|t|t|t|t": raise RuntimeError("unsafe Library source: "+source_before)
    profiles=json.loads((REPO/"scripts/backup/migration_profiles.json").read_bytes())["profiles"]
    expected=[*profiles["candidate_work_library_v1_8"]["versions"],"20261214170000"]
    if len(expected)!=77 or profiles["candidate_erp_site_v2_0"]["versions"]!=expected: raise RuntimeError("unexpected ERP migration profile")
    pg.clone(study,source); migration_sha=sha(MIGRATION); pg.run(study,path=MIGRATION)
    if sha(MIGRATION)!=migration_sha: raise RuntimeError("migration changed during qualification")
    pg.run(study,path=TESTS/"erp-closed.sql")
    pg.clone(demo,study); pg.run(demo,path=TESTS/"erp-fixture.sql"); pg.run(demo,path=TESTS/"erp-workspace.sql")
    pg.clone(race,demo); subprocess.run([sys.executable,"-B",str(TESTS/"erp-concurrency.py"),"--psql",a.psql,"--port",str(a.port),"--user",a.user,"--name",race],check=True,timeout=180)
    source_after=pg.run(source,sql="""begin read only; select to_regclass('private.erp_settings') is null,(select count(*)=0 from public.jobs),(select count(*)=0 from public.time_entries),(select count(*)=0 from public.job_cost_entries); rollback;""",capture=True).stdout.strip()
    if source_after!="t|t|t|t": raise RuntimeError("Library source changed: "+source_after)
    state=json.loads(pg.run(demo,sql="""
        select jsonb_build_object(
            'workspaceCount',(select count(*) from private.erp_workspaces),
            'eventCount',(select count(*) from private.erp_events),
            'mainRevision',(select current_revision from private.erp_workspaces where project_id='13700000-0000-4000-9000-000000000002'),
            'readEnabled',(select read_enabled from private.erp_settings where id),
            'writeEnabled',(select write_enabled from private.erp_settings where id),
            'erpMode',(select mode from private.beta_features where feature_key='erp_site'),
            'centralMode',(select mode from private.beta_features where feature_key='central_btp_simulation'));
    """,capture=True).stdout.strip())
    state["fingerprint"]=pg.run(demo,sql="""
        begin read only;
        set local role authenticated;
        set local request.jwt.claims='{"sub":"13700000-0000-4000-8000-000000000002","role":"authenticated"}';
        select public.get_erp_workspace('13700000-0000-4000-9000-000000000002')->>'fingerprint';
        rollback;
    """,capture=True).stdout.strip()
    if state.get("workspaceCount")!=2 or state.get("eventCount")!=0 or state.get("mainRevision")!=0 or not state.get("readEnabled") or not state.get("writeEnabled") or state.get("erpMode")!="beta" or state.get("centralMode")!="beta" or not re.fullmatch(r"[0-9a-f]{64}",state.get("fingerprint", "")): raise RuntimeError("unexpected pristine ERP demo: "+repr(state))
    paths=[TESTS/name for name in ("erp-closed.sql","erp-fixture.sql","erp-workspace.sql","erp-concurrency.py")]
    result={"status":"PASS","port":a.port,"sourceDatabase":source,"sourceReadOnly":True,"studyDatabase":study,"demoDatabase":demo,"raceDatabase":race,"profile":"candidate_erp_site_v2_0","profileCount":77,"migrationSha256":migration_sha,"runnerSha256":sha(Path(__file__)),"testSha256":{x.name:sha(x) for x in paths},"rpc":{"read":"get_erp_workspace(p_project_id uuid)","record":"record_erp_event(p_project_id uuid,p_expected_revision integer,p_fingerprint text,p_action text,p_payload jsonb,p_request_id uuid)"},"privateClose":{"table":"private.erp_workspaces","revisionColumn":"closed_revision","snapshotColumn":"close_snapshot"},"demoState":state,"networkCalls":0,"productionChanges":0}
    name=f"erp-rehearsal-{a.port}-{a.suffix}.json"
    if not re.fullmatch(r"erp-rehearsal-(55457|55492)-[a-z0-9_]{1,20}\.json",name): raise RuntimeError("unexpected receipt name")
    receipt=out/name
    if reparse(out) or receipt.parent.resolve(strict=True)!=out: raise RuntimeError("evidence directory changed")
    result["receipt"]=str(receipt)
    with receipt.open("x",encoding="utf-8",newline="\n") as stream: stream.write(json.dumps(result,ensure_ascii=False,indent=2)+"\n")
    print(json.dumps(result,ensure_ascii=False))
if __name__=="__main__": main()
