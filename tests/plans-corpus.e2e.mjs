import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve,join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir,writeFile } from 'node:fs/promises';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'playwright');
const origin=new URL(process.argv[2]).origin;
const output=process.argv[3];
if(!output || !['localhost','127.0.0.1'].includes(new URL(origin).hostname) && !/^devisia-.*\.vercel\.app$/.test(new URL(origin).hostname)) throw Error('Preview de qualification requise.');
const root=fileURLToPath(new URL('../public/plans-corpus/',import.meta.url));
const names=['deux-niveaux.pdf','sans-echelle.pdf','contradiction.pdf','ouvertures.pdf','atelier-scan.pdf','atelier-scan.png','atelier-scan.jpg'];
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH||undefined});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  if (process.env.DEVIZIA_PREVIEW_ENTRY) {
    const entry=new URL(process.env.DEVIZIA_PREVIEW_ENTRY);
    if(entry.origin!==origin) throw Error('Cible de recette incorrecte.');
    const auth=await page.goto(entry.href,{waitUntil:'domcontentloaded'});
    if (!auth?.ok() || new URL(page.url()).origin!==origin) throw Error('Accès à la Preview refusé.');
  }
  const remote=[];
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(/^https?:$/.test(url.protocol) && (url.origin!==origin || /\/api\/|\/rest\/v1\/|\/auth\/v1\/|\/functions\/v1\//.test(url.pathname))){
      if(!['fonts.googleapis.com','fonts.gstatic.com','vercel.live'].includes(url.hostname))remote.push(url.hostname+url.pathname);
      return route.abort();
    }
    return route.continue();
  });
  await page.goto(origin+'/demo/plans');
  await page.getByText('Cotes explicites détectées').waitFor();
  await page.locator('input[type=file][multiple]').setInputFiles(names.map(n=>resolve(root,n)));
  const pick=async n=>{await page.getByRole('button',{name:new RegExp(n.replace('.','\\.'))}).filter({has:page.locator('span.truncate')}).first().click();};
  await pick('deux-niveaux.pdf');
  await page.getByText('Page 1 / 2',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Page suivante'}).click();
  await page.getByText('Page 2 / 2',{exact:true}).waitFor();
  await page.getByText('3 m',{exact:true}).waitFor();
  await pick('contradiction.pdf');
  await page.getByText(/Plusieurs valeurs pour/).waitFor();
  assert.equal(await page.getByRole('button',{name:'Conflit',exact:true}).count(),2);
  assert(await page.getByRole('button',{name:'Conflit',exact:true}).first().isDisabled());
  await pick('ouvertures.pdf');
  await page.getByText('2 u',{exact:true}).waitFor();
  for(const name of ['sans-echelle.pdf','atelier-scan.pdf','atelier-scan.png','atelier-scan.jpg']){
    await pick(name);
    await page.waitForFunction(()=>{const canvas=document.querySelector('[data-testid=plan-canvas] canvas');return canvas?.getContext('2d') && !document.querySelector('.animate-spin') && !Array.from(document.querySelectorAll('p')).some(x=>x.textContent==='Cotes explicites détectées');});
    assert(await page.getByRole('button',{name:'Utiliser dans mon devis'}).isDisabled());
  }
  assert.deepEqual(remote,[]);
  await mkdir(output,{recursive:true});
  await writeFile(join(output,'corpus-navigateur.json'),JSON.stringify({origin,imports:names.length,multilevel:true,explicitDoorCount:2,
    conflictingDimensionsRefused:2,filesWithoutAutomaticMetric:4,businessRequests:0,providerCalls:0},null,2));
}finally{await browser.close();}
