"""Devisia Connect 2.1. Operator-only local agent. No inbound port or SaaS writes."""
import argparse, csv, hashlib, io, json, os, re, sqlite3, sys, time
from datetime import datetime, timezone, timedelta, date
from pathlib import Path
from sync import parse, read_feed, LIMIT
from observe import num

def init(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS batches(
      org TEXT, agency TEXT, digest TEXT, received TEXT, payload TEXT,
      PRIMARY KEY(org,agency,digest));
    CREATE TABLE IF NOT EXISTS polls(
      org TEXT,agency TEXT,last_ok TEXT,PRIMARY KEY(org,agency));
    """)

def text(v):
    if not isinstance(v,str) or not v.strip() or len(v)>240:
        raise ValueError('texte manquant')
    return v.strip()

def normalize(raw,fmt,c):
    if not raw or len(raw)>LIMIT or fmt not in ('json','csv','xlsx'):
        raise ValueError('format ou taille')
    fields=c['columns']
    if fmt=='csv' and c.get('separator',';')!=';':
        inp=csv.reader(io.StringIO(raw.decode('utf-8-sig')),delimiter=c['separator'],strict=True)
        out=io.StringIO()
        csv.writer(out,delimiter=';').writerows(inp)
        raw=out.getvalue().encode()
    rows=parse(raw,fmt)
    if not isinstance(rows,list) or not 1<=len(rows)<=10000:
        raise ValueError('lot vide ou trop long')
    if c['basis']!='NET_HT' or c['currency']!='EUR' or c['eco'] not in ('included','excluded','unknown'):
        raise ValueError('conditions non prises en charge')
    if len(set(fields.values()))!=len(fields):
        raise ValueError('colonnes ambiguës')
    seen=set()
    result=[]
    for r in rows:
        if r.get('org',c['org'])!=c['org'] or r.get('supplier',c['agency'])!=c['agency']:
            raise ValueError('périmètre')
        if r.get('currency','EUR')!='EUR' or r.get('basis','HT') not in ('HT','NET_HT'):
            raise ValueError('base incompatible')
        sku=text(r[fields['sku']])
        unit=text(r[fields['unit']])
        price=num(r[fields['net']])
        effective=date.fromisoformat(text(r[fields['date']])).isoformat() if 'date' in fields else None
        key=sku,unit,effective
        if key in seen or not price:
            raise ValueError('prix nul ou ligne ambiguë')
        seen.add(key)
        result.append(dict(sku=sku,unit=unit,net_ht_eur=str(price),effective=effective,
                           eco=c['eco'],status='review_required'))
    return result

def stage(db,c,raw,fmt,now,expected=None):
    digest=hashlib.sha256(raw).hexdigest()
    if expected and expected!=digest:
        raise ValueError('empreinte incorrecte')
    scope=(text(c['org']),text(c['agency']),digest)
    if db.execute('SELECT 1 FROM batches WHERE org=? AND agency=? AND digest=?',scope).fetchone():
        return 0
    payload=json.dumps(normalize(raw,fmt,c),ensure_ascii=False)
    with db:
        return db.execute('INSERT OR IGNORE INTO batches VALUES(?,?,?,?,?)',
                          (*scope,now.isoformat(),payload)).rowcount

def cycle(db,c,now,fetch=read_feed):
    key=text(c['org']),text(c['agency'])
    if ('inbox' in c)==('url' in c):
        raise ValueError('source ambiguë')
    if 'url' in c:
        period=timedelta(hours=max(1,int(c['every_hours'])))
        last=db.execute('SELECT last_ok FROM polls WHERE org=? AND agency=?',key).fetchone()
        if last and now<datetime.fromisoformat(last[0])+period:
            return 0,0
        count=stage(db,c,fetch(c),c['format'],now)
        with db:
            db.execute('INSERT OR REPLACE INTO polls VALUES(?,?,?)',(*key,now.isoformat()))
        return count,0
    count=bad=0
    for p in Path(c['inbox']).iterdir():
        m=re.fullmatch(r'dc-([0-9a-f]{64})\.(csv|xlsx|json)',p.name)
        if not m or p.is_symlink() or not p.is_file():
            continue
        if db.execute('SELECT 1 FROM batches WHERE org=? AND agency=? AND digest=?',(*key,m[1])).fetchone():
            continue
        try:
            with p.open('rb') as f:
                count+=stage(db,c,f.read(LIMIT+1),m[2],now,m[1])
        except Exception as e:
            bad+=1
            print('Lot refusé',m[1][:10],type(e).__name__,file=sys.stderr)
    return count,bad

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('config')
    parser.add_argument('db')
    parser.add_argument('--watch',action='store_true')
    args=parser.parse_args()
    os.umask(0o077)
    cfg=json.loads(Path(args.config).read_text(encoding='utf-8-sig'))
    if len({c['org'] for c in cfg})!=1 or len({c['agency'] for c in cfg})!=len(cfg):
        raise ValueError('une entreprise, une source par agence')
    dirs=[Path(c['inbox']).resolve() for c in cfg if 'inbox' in c]
    if len(set(dirs))!=len(dirs):
        raise ValueError('dossier partagé')
    db=sqlite3.connect(args.db)
    init(db)
    if db.execute('SELECT 1 FROM batches WHERE org<>?',(cfg[0]['org'],)).fetchone():
        raise ValueError('base réservée à une autre entreprise')
    retries={}
    while True:
        failed=False
        for i,c in enumerate(cfg):
            attempts,after=retries.get(i,(0,0))
            if time.monotonic()<after:
                continue
            try:
                added,bad=cycle(db,c,datetime.now(timezone.utc))
                if added or bad or not args.watch:
                    print(i,'nouveaux lots',added,'rejets',bad,flush=True)
                failed |= bool(bad)
                retries.pop(i,None)
            except Exception as e:
                failed=True
                if 'url' in c:
                    wait=min(3600,60*2**min(attempts,6))
                    hint=getattr(e,'headers',None)
                    seconds=hint.get('Retry-After','') if hint else ''
                    if seconds.isdigit() and len(seconds)<10:
                        wait=max(wait,int(seconds))
                    retries[i]=(attempts+1,time.monotonic()+wait)
                print(i,'échec',type(e).__name__,file=sys.stderr)
        if not args.watch:
            db.close()
            return int(failed)
        time.sleep(30)

if __name__=='__main__':
    sys.exit(main())
