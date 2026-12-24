"""Offline cross-check, including rejected inputs and synthetic price variations."""
import hashlib, sys, json, subprocess, importlib, unittest, copy
from decimal import Decimal as D
from pathlib import Path

root=Path(__file__).resolve().parent
ref=root/'reference'
def check(ok, msg):
    if not ok:
        raise ValueError(msg)

manifest=(ref/'SHA256SUMS').read_text().splitlines()
check(len(manifest)==22, 'manifest')
for line in manifest:
    digest,name=line.split('  ')
    check(hashlib.sha256((ref/name).read_bytes()).hexdigest()==digest,name)
subprocess.run([sys.executable,'-B',str(ref/'verify.py')],check=True)
cases=[]
expected=[]
labels=[]
def record(key,label,data,run):
    cases.append(dict(key=key,data=copy.deepcopy(data)))
    labels.append(key+':'+label)
    try:
        result=run(data)
    except (ValueError,TypeError,KeyError,ArithmeticError):
        expected.append(dict(ok=False))
        raise
    expected.append(dict(ok=True,value=result))
    return result

for key in ('mat','obs','est','audit','profit'):
    script,=ref.glob(f'*/scripts/devisia_{key}.py')
    sys.path.insert(0,str(script.parent))
    module=importlib.import_module('test_'+script.stem)
    engine=module.run
    for name in unittest.defaultTestLoader.getTestCaseNames(module.Cases):
        module.run=lambda data:record(key,name,data,engine)
        result=module.Cases(name).run()
        check(result.wasSuccessful(),name)
    module.run=engine
    fixture=json.loads((script.parents[1]/'references'/(script.stem+'.json')).read_text())
    for i in range(1,101):
        data=copy.deepcopy(fixture)
        if key=='mat':
            data['items'][1].update(size=i,pack_ht='19.99')
        elif key=='obs':
            data['prices'][1].update(content=i,eco='0.11',freight='1.25')
            data['purchases'][0]['credit']=i
        elif key=='est':
            data['quantity']=i
            data['lines'][0]['pack']=7
        elif key=='audit':
            data['lines'][0]['unit_sale']=3000+12*i
        else:
            data['tasks'][0]['actual']+=i
            data['scenarios'][0]['discount_pct']=str(D(i)/10)
        record(key,str(i),data,engine)

actual=json.loads(subprocess.check_output(['node','tests/bridge.mjs'],cwd=root,input=json.dumps(cases).encode()))
def compare(a,b,path):
    if isinstance(a,dict):
        check(isinstance(b,dict) and set(a)==set(b),path+' keys')
        for k in a: compare(a[k],b[k],path+'.'+k)
    elif isinstance(a,list):
        check(isinstance(b,list) and len(a)==len(b),path+' length')
        for i,v in enumerate(a): compare(v,b[i],path+str(i))
    elif isinstance(a,D) or type(a)==int:
        check(isinstance(b,(int,str)) and abs(a-D(b))<=D('0.00000000005'),f'{path}: {a} vs {b}')
    else:
        check(a==b,f'{path}: {a} vs {b}')

check(len(actual)==len(expected)==553,'case count')
for a,b,path in zip(expected,actual,labels): compare(a,b,path)
print('Python / TS: 553 cases, including',sum(not c['ok'] for c in expected),'refusals')
subprocess.run(['node','--test','tests/flow.test.mjs'],cwd=root,check=True)
