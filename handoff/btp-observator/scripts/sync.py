"""One scheduled tick. Private operator configuration only, no user supplied URLs."""
import csv, io, json, os, sqlite3, sys
from pathlib import Path
from datetime import datetime, timezone, timedelta
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request
from observe import compare, date, num

LIMIT = 5_000_000

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

def read_feed(c):
    if 'url' not in c:
        with open(c['file'], 'rb') as f:
            return f.read(LIMIT+1)
    url = c['url']
    u = urlsplit(url)
    if (u.scheme != 'https' or u.netloc != c['host'] or u.hostname != c['host']
            or u.username or u.password or u.fragment):
        raise ValueError('destination non autorisée')
    headers = {}
    if c.get('token_env'):
        headers['Authorization'] = 'Bearer '+os.environ[c['token_env']]
    with build_opener(NoRedirect).open(Request(url,headers=headers),timeout=15) as f:
        return f.read(LIMIT+1)

def parse(raw, fmt):
    if len(raw)>LIMIT:
        raise ValueError('flux trop volumineux')
    if fmt=='json':
        rows=json.loads(raw.decode('utf-8-sig'),parse_float=str)
        return rows['records'] if isinstance(rows,dict) else rows
    if fmt=='csv':
        table=list(csv.reader(io.StringIO(raw.decode('utf-8-sig')),delimiter=';'))
    elif fmt=='xlsx':
        import openpyxl, zipfile
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            if sum(x.file_size for x in z.infolist())>30_000_000:
                raise ValueError('classeur trop grand')
        book=openpyxl.load_workbook(io.BytesIO(raw),read_only=True,data_only=False)
        try:
            if len(book.worksheets)!=1:
                raise ValueError('une feuille attendue')
            table=[]
            for row in book.active.rows:
                if len(table)>10000 or len(row)>60 or any(x.data_type=='f' for x in row):
                    raise ValueError('classeur hors contrat')
                table.append([x.value for x in row])
        finally:
            book.close()
    elif fmt=='pdf':
        from pypdf import PdfReader
        pdf=PdfReader(io.BytesIO(raw))
        if len(pdf.pages)>50:
            raise ValueError('document trop long')
        return {'review_required':True,'pages':[p.extract_text() or '' for p in pdf.pages]}
    else:
        raise ValueError('format inconnu')
    head=table[0]
    if len(head)!=len(set(head)) or not all(head):
        raise ValueError('colonnes ambiguës')
    rows=[]
    for cells in table[1:]:
        if len(cells)!=len(head):
            raise ValueError('largeur incohérente')
        row=dict(zip(head,cells))
        for k in ('available','approved'):
            if k in row:
                row[k]={'true':True,'false':False}[str(row[k]).lower()]
        rows.append(row)
    return rows

def tick(db,c,now,fetch=read_feed):
    org,vendor=c['org'],c['supplier']
    hours=int(c['every_hours'])
    if hours<1 or not org or not vendor:
        raise ValueError('configuration invalide')
    db.executescript("""
    CREATE TABLE IF NOT EXISTS runs(org TEXT,vendor TEXT,last TEXT,PRIMARY KEY(org,vendor));
    CREATE TABLE IF NOT EXISTS prices(org TEXT,vendor TEXT,source TEXT,observed TEXT,payload TEXT,
        PRIMARY KEY(org,vendor,source));
    """)
    with db:
        db.execute('BEGIN IMMEDIATE')
        last=db.execute('SELECT last FROM runs WHERE org=? AND vendor=?',(org,vendor)).fetchone()
        if last and now<datetime.fromisoformat(last[0])+timedelta(hours=hours):
            return 'not_due'
        rows=parse(fetch(c),c['format'])
        if not isinstance(rows,list) or not 1<=len(rows)<=10000:
            raise ValueError('flux vide ou non tarifaire')
        occupied=set()
        def series(r):
            return tuple(r[k] for k in ('site','spec','unit','terms','date'))
        for (p,) in db.execute('SELECT payload FROM prices WHERE org=? AND vendor=?',(org,vendor)):
            previous=json.loads(p)
            if previous['approved']:
                occupied.add(series(previous))
        inserted=0
        for r in rows:
            if r['org']!=org or r['supplier']!=vendor or r.get('kind','offer')!='offer':
                raise ValueError('périmètre incorrect')
            r['approved']=c.get('trusted') is True and [r[k] for k in ('site','spec','unit','terms')] in c.get('approved_keys',[])
            if not isinstance(r['available'],bool) or not r['source']:
                raise ValueError('statut ou source invalide')
            start=date.fromisoformat(r['date'])
            if date.fromisoformat(r['valid_until'])<start:
                raise ValueError('validité incohérente')
            check=dict(r,approved=True)
            result=compare({'request':dict(r,as_of=r['date'],needed_by=r['date'],quantity=1),'records':[check]})
            if not result['history']:
                raise ValueError('tarif invalide')
            payload=json.dumps(r,sort_keys=True,ensure_ascii=False)
            key=org,vendor,r['source']
            old=db.execute('SELECT payload FROM prices WHERE org=? AND vendor=? AND source=?',key).fetchone()
            if old:
                if old[0]!=payload:
                    raise ValueError('source déjà utilisée, nouvelle version requise')
                continue
            if r['approved']:
                if series(r) in occupied:
                    raise ValueError('conflit de versions le même jour')
                occupied.add(series(r))
            db.execute('INSERT INTO prices VALUES(?,?,?,?,?)',(*key,now.isoformat(),payload))
            inserted+=1
        db.execute('INSERT OR REPLACE INTO runs VALUES(?,?,?)',(org,vendor,now.isoformat()))
        return inserted

def report(db,q):
    rows=[dict(json.loads(p),source=json.dumps([v,s],ensure_ascii=False)) for v,s,p in
          db.execute('SELECT vendor,source,payload FROM prices WHERE org=? AND substr(observed,1,10)<=?',(q['org'],q['as_of']))]
    return compare({'request':q,'records':rows})

if __name__=='__main__':
    config=json.loads(Path(sys.argv[1]).read_text(encoding='utf-8-sig'))
    db=sqlite3.connect(sys.argv[2])
    failed=False
    for i,c in enumerate(config):
        try:
            print(i,tick(db,c,datetime.now(timezone.utc)),file=sys.stderr)
        except Exception as e:
            print(i,'échec',type(e).__name__,file=sys.stderr)
            failed=True
    if len(sys.argv)>3:
        from analysis_btp import windows
        q=json.loads(Path(sys.argv[3]).read_text(encoding='utf-8-sig'))['request']
        result=report(db,q)
        result['windows']=windows(result)
        result['sync_failed']=failed
        print(json.dumps(result,indent=2))
    db.close()
    sys.exit(int(failed))
