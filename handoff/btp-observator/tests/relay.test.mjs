import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {scan} from '../extension/relay.mjs';
function folder(){
 const files=new Map();
 return {files,resolve:async()=>null,isSameEntry:async other=>other.files===files,
 async *entries(){for(const [name,file] of files)yield [name,{kind:'file',getFile:async()=>file}]},
 async getFileHandle(name,opt){
 if(!opt?.create&&!files.has(name))throw new DOMException('missing','NotFoundError');
 return {getFile:async()=>files.get(name),createWritable:async()=>({
 write:async bytes=>files.set(name,new File([bytes],name)),close:async()=>{}
 })};
 }};
}
test('Deux relevés, filtrage, dédoublonnage, dépôt puis import SQLite',async()=>{
 const src=folder(),dest=folder();
 const csv=await readFile('references/TarifAgence-demo.csv');
 for(const name of ['TarifAgence-demo.csv','TarifAgence-demo.csv.crdownload','prive.csv'])
   src.files.set(name,new File([csv],name));
 const run=prev=>scan(src,dest,'TarifAgence-',prev);
 const a=await run(new Map());
 assert.equal(a.pending,1);
 assert.equal(a.copied,0);
 const b=await run(a.next);
 assert.equal(b.copied,1);
 assert.equal((await run(b.next)).copied,0);
 assert.equal((await run(a.next)).copied,0);
 assert.equal(dest.files.size,1);
 const dir=await mkdtemp(join(tmpdir(),'connect-'));
 try{
   for(const [name,file] of dest.files)await writeFile(join(dir,name),new Uint8Array(await file.arrayBuffer()));
   const cfg=JSON.parse(await readFile('references/connect-local.json','utf8'));
   cfg[0].inbox=dir;
   await writeFile(join(dir,'cfg.json'),JSON.stringify(cfg));
   const agent=()=>execFileSync(process.env.PYTHON||'python',['scripts/connect.py',join(dir,'cfg.json'),join(dir,'db')],{encoding:'utf8'});
   assert.match(agent(),/nouveaux lots 1 rejets 0/);
   assert.match(agent(),/nouveaux lots 0 rejets 0/);
 }finally{await rm(dir,{recursive:true,force:true})}
});
test('Dossiers confondus ou préfixe vide refusés',async()=>{
 const f=folder();
 await assert.rejects(scan(f,f,'X',new Map()));
 await assert.rejects(scan(f,folder(),' ',new Map()));
});
test('Remplacement du fichier et arrêt',async()=>{
 const a=folder(),b=folder(),name='X.json';
 a.files.set(name,new File(['a'],name));
 const r=await scan(a,b,'X',new Map());
 a.files.set(name,new File(['aa'],name));
 assert.equal((await scan(a,b,'X',r.next)).pending,1);
 assert.equal((await scan(a,b,'X',r.next,()=>false)).copied,0);
});
