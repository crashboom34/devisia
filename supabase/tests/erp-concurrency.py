"""Deterministic ERP locking: project conflict, revocation, freeze and source drift."""
from __future__ import annotations
import argparse
from concurrent.futures import ThreadPoolExecutor
import json, os, re, subprocess, time

OWNER="13700000-0000-4000-8000-000000000002"
ORG=OWNER
MAIN="13700000-0000-4000-9000-000000000002"
AUX="18800000-0000-4000-9000-000000000002"

class PG:
    def __init__(self, psql, port, user):
        self.args=[psql,"-X","-qAt","-w","-h","127.0.0.1","-p",str(port),"-U",user,"-v","ON_ERROR_STOP=1"]
        self.env={**os.environ,"PGCLIENTENCODING":"UTF8","PGSSLMODE":"disable"}
    def run(self,db,sql,app="erp-race",check=True):
        return subprocess.run([*self.args,"-d",db,"-f","-"],input=sql,encoding="utf-8",
          capture_output=True,check=check,timeout=30,env={**self.env,"PGAPPNAME":app})

def auth(sql):
    claims=json.dumps({"sub":OWNER,"role":"authenticated"},separators=(",",":"))
    return f"set role authenticated; set request.jwt.claims to '{claims}'; set statement_timeout='12s';\n{sql}\n"
def line(pg,db,sql): return pg.run(db,sql).stdout.strip()
def fp(pg,db,project): return line(pg,db,auth(f"select public.get_erp_workspace('{project}')->>'fingerprint';"))
def rec(project,rev,fingerprint,action,payload,request):
    return f"select public.record_erp_event('{project}',{rev},'{fingerprint}','{action}','{payload}'::jsonb,'{request}');"

def race(pg,db,writer_sql,contender_sql,writer_auth=False):
    cmd=[*pg.args,"-d",db,"-f","-"]
    with subprocess.Popen(cmd,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,
      encoding="utf-8",env={**pg.env,"PGAPPNAME":"erp-race-writer"}) as writer:
        body=auth(writer_sql) if writer_auth else writer_sql
        writer.stdin.write("begin; set statement_timeout='12s';\n"+body+"\n\\echo LOCK_HELD\n"); writer.stdin.flush()
        while True:
            value=writer.stdout.readline()
            if value.strip()=="LOCK_HELD": break
            if not value: raise RuntimeError("writer failed before lock: "+writer.stderr.read())
        with ThreadPoolExecutor(max_workers=1) as pool:
            future=pool.submit(pg.run,db,"\\set VERBOSITY verbose\n"+auth(contender_sql),"erp-race-contender",False)
            deadline=time.monotonic()+8; blocked=False
            while time.monotonic()<deadline and not future.done():
                blocked=line(pg,db,"select exists(select from pg_stat_activity w where w.application_name='erp-race-contender' and cardinality(pg_blocking_pids(w.pid))>0);")=="t"
                if blocked: break
                time.sleep(.05)
            if not blocked:
                writer.communicate("rollback;\n",timeout=10); raise RuntimeError("contender did not wait")
            _,err=writer.communicate("commit;\n",timeout=10)
            if writer.returncode: raise RuntimeError(err)
            return future.result(timeout=15)
def expect(result,state,marker=None):
    if result.returncode==0 or state not in result.stderr or (marker and marker not in result.stderr):
        raise RuntimeError(f"expected {state} {marker}: {result.stderr}")

def main():
    p=argparse.ArgumentParser(); p.add_argument("--psql",default="psql"); p.add_argument("--port",type=int,required=True); p.add_argument("--user",default="postgres"); p.add_argument("--name",required=True); a=p.parse_args()
    if a.port not in (55457,55492) or a.user!="postgres" or not re.fullmatch(r"devisia137_erp20_race_[a-z0-9_]+",a.name): p.error("disposable local ERP database required")
    pg=PG(a.psql,a.port,a.user)
    if line(pg,a.name,"select current_setting('server_version_num')::int between 170000 and 179999,inet_server_addr()='127.0.0.1'::inet,(select count(*)=0 from private.erp_events);")!="t|t|t": raise RuntimeError("unsafe race fixture")
    f1,f2=fp(pg,a.name,MAIN),fp(pg,a.name,AUX)
    result=race(pg,a.name,rec(MAIN,0,f1,"schedule",'{"day":"2026-12-11","start":480}',"20800000-0000-4000-9010-000000000001"),rec(AUX,0,f2,"schedule",'{"day":"2026-12-11","start":480}',"20800000-0000-4000-9010-000000000002"),True)
    expect(result,"P2007","ERP_SCHEDULE_CONFLICT")
    print("OK ERP concurrent project schedule conflict",flush=True)
    fresh=fp(pg,a.name,MAIN)
    result=race(pg,a.name,f"update private.beta_organization_access set revoked_at=clock_timestamp() where feature_key='erp_site' and organization_id='{ORG}';",rec(MAIN,1,fresh,"approve",'{"document":"AV-01"}',"20800000-0000-4000-9010-000000000003"))
    expect(result,"42501","ERP_ACCESS_CLOSED")
    pg.run(a.name,f"update private.beta_organization_access set revoked_at=null where feature_key='erp_site' and organization_id='{ORG}';")
    fresh=fp(pg,a.name,MAIN)
    result=race(pg,a.name,"update private.erp_settings set write_enabled=false where id;",rec(MAIN,1,fresh,"approve",'{"document":"AV-01"}',"20800000-0000-4000-9010-000000000004"))
    expect(result,"42501","ERP_WRITE_CLOSED")
    pg.run(a.name,"update private.erp_settings set write_enabled=true where id;")
    fresh=fp(pg,a.name,MAIN)
    result=race(pg,a.name,"update public.jobs set status='paused' where id='20800000-0000-4000-a000-000000000001';",rec(MAIN,1,fresh,"approve",'{"document":"AV-01"}',"20800000-0000-4000-9010-000000000005"))
    expect(result,"P2003","ERP_SOURCE_INVALID")
    pg.run(a.name,"update public.jobs set status='active' where id='20800000-0000-4000-a000-000000000001';")
    fresh=fp(pg,a.name,MAIN)
    result=race(pg,a.name,f"update public.organization_members set role='member' where organization_id='{ORG}' and user_id='{OWNER}';",rec(MAIN,1,fresh,"approve",'{"document":"AV-01"}',"20800000-0000-4000-9010-000000000008"))
    expect(result,"42501")
    pg.run(a.name,f"update public.organization_members set role='owner' where organization_id='{ORG}' and user_id='{OWNER}';")
    print("OK ERP role downgrade is reread after wait",flush=True)
    final=line(pg,a.name,"select (select count(*)=1 from private.erp_events),(select current_revision=1 from private.erp_workspaces where project_id='13700000-0000-4000-9000-000000000002'),(select current_revision=0 from private.erp_workspaces where project_id='18800000-0000-4000-9000-000000000002'),(select status='active' from public.jobs where id='20800000-0000-4000-a000-000000000001');")
    if final!="t|t|t|t": raise RuntimeError("race left invalid state: "+final)
    print("OK ERP revocation, freeze and source drift reread after wait",flush=True)

    fresh=fp(pg,a.name,MAIN)
    line(pg,a.name,auth(rec(MAIN,1,fresh,"order",'{"quantity":30}',"20800000-0000-4000-9010-000000000009")))
    fresh=fp(pg,a.name,MAIN)
    line(pg,a.name,auth(rec(MAIN,2,fresh,"receive",'{"quantity":30}',"20800000-0000-4000-9010-000000000010")))
    f1,f2=fp(pg,a.name,MAIN),fp(pg,a.name,AUX)
    result=race(pg,a.name,rec(MAIN,3,f1,"reserve",'{"quantity":20}',"20800000-0000-4000-9010-000000000011"),rec(AUX,0,f2,"reserve",'{"quantity":20}',"20800000-0000-4000-9010-000000000012"),True)
    expect(result,"P2004","ERP_STALE_FINGERPRINT")
    stock=line(pg,a.name,"select physical,reserved_total,(select current_revision from private.erp_workspaces where project_id='13700000-0000-4000-9000-000000000002'),(select current_revision from private.erp_workspaces where project_id='18800000-0000-4000-9000-000000000002') from private.erp_stock_states where organization_id='13700000-0000-4000-8000-000000000002';")
    if stock!="30|20|4|0": raise RuntimeError("concurrent reserve invalid: "+stock)
    print("OK ERP shared stock admits exactly one concurrent reservation",flush=True)

    # Public time wins first: ERP waits on the canonical employee/day advisory lock and refuses.
    insert_b="insert into public.time_entries(id,organization_id,employee_id,job_id,work_date,minutes,hourly_cost_cents_snapshot,source,created_by) values('20800000-0000-4000-d100-000000000001','13700000-0000-4000-8000-000000000002','20800000-0000-4000-c000-000000000002','20800000-0000-4000-a000-000000000002','2026-12-11',1300,4200,'manual','13700000-0000-4000-8000-000000000002');"
    fresh=fp(pg,a.name,MAIN)
    result=race(pg,a.name,insert_b,rec(MAIN,4,fresh,"time",'{"worker":"B","day":"2026-12-11","minutes":180}',"20800000-0000-4000-9010-000000000006"))
    expect(result,"P2007","ERP_DAILY_TIME_EXCEEDED")
    print("OK public time committed first makes waiting ERP time fail",flush=True)

    # ERP wins first: the real public insert is not penalized; subsequent ERP reads fail closed.
    insert_a="insert into public.time_entries(id,organization_id,employee_id,job_id,work_date,minutes,hourly_cost_cents_snapshot,source,created_by) values('20800000-0000-4000-d100-000000000002','13700000-0000-4000-8000-000000000002','20800000-0000-4000-c000-000000000001','20800000-0000-4000-a000-000000000002','2026-12-11',1300,4800,'manual','13700000-0000-4000-8000-000000000002');"
    fresh=fp(pg,a.name,MAIN)
    result=race(pg,a.name,rec(MAIN,4,fresh,"time",'{"worker":"A","day":"2026-12-11","minutes":180}',"20800000-0000-4000-9010-000000000007"),insert_a,True)
    if result.returncode!=0: raise RuntimeError("public time was penalized by ERP simulation: "+result.stderr)
    invalid=line(pg,a.name,auth(f"select public.get_erp_workspace('{MAIN}') is null;"))
    if invalid!="t": raise RuntimeError("late public time did not invalidate ERP read")
    print("OK ERP first never blocks real time; later read fails closed",flush=True)

    # Restore only the two deliberate cross-project probes, then prove a same-job
    # insertion is reread after the advisory wait and invalidates the immutable source.
    pg.run(a.name,"delete from public.time_entries where id in ('20800000-0000-4000-d100-000000000001','20800000-0000-4000-d100-000000000002');")
    fresh=fp(pg,a.name,MAIN)
    insert_source="insert into public.time_entries(id,organization_id,employee_id,job_id,work_date,minutes,hourly_cost_cents_snapshot,source,created_by) values('20800000-0000-4000-d100-000000000003','13700000-0000-4000-8000-000000000002','20800000-0000-4000-c000-000000000002','20800000-0000-4000-a000-000000000001','2026-12-11',1,4200,'manual','13700000-0000-4000-8000-000000000002');"
    result=race(pg,a.name,insert_source,rec(MAIN,5,fresh,"time",'{"worker":"B","day":"2026-12-11","minutes":180}',"20800000-0000-4000-9010-000000000013"))
    expect(result,"P2003","ERP_TIME_SOURCE_INVALID")
    print("OK same-job public time drift is reread after advisory wait",flush=True)
if __name__=="__main__": main()
