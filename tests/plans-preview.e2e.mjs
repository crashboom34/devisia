import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const origin = new URL(process.argv[2]).origin;
const directory = process.argv[3];
if (!directory) throw new Error('Dossier de preuves requis.');
if (!(new URL(origin).hostname === 'localhost' || new URL(origin).hostname === '127.0.0.1' ||
    (/^devisia-.*\.vercel\.app$/.test(new URL(origin).hostname)))) throw new Error('Preview de qualification requise.');
await mkdir(directory,{recursive:true});
const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined});
const timings = [];
try {
  for (const width of [1440,390]) {
    const page = await browser.newPage({viewport:{width,height:960},deviceScaleFactor:1,hasTouch:width===390});
  if (process.env.DEVIZIA_PREVIEW_ENTRY) {
    const entry=new URL(process.env.DEVIZIA_PREVIEW_ENTRY);
    if(entry.origin!==origin) throw Error('Cible de recette incorrecte.');
    const auth=await page.goto(entry.href,{waitUntil:'domcontentloaded'});
    if (!auth?.ok() || new URL(page.url()).origin!==origin) throw Error('Accès à la Preview refusé.');
  }
    const backendRequests=[];
    const pageErrors=[];
    page.on('pageerror', e => pageErrors.push(e.message));
    await page.route('**/*',async route=>{
      const url = new URL(route.request().url());
      if (url.protocol==='blob:' || url.protocol==='data:') return route.continue();
      if (url.origin!==origin || /\/api\/|\/rest\/v1\/|\/functions\/v1\/|\/auth\/v1\//.test(url.pathname)) {
        if (!['fonts.googleapis.com','fonts.gstatic.com','vercel.live'].includes(url.hostname) && !url.pathname.startsWith('/_vercel/insights')) backendRequests.push(url.hostname+url.pathname);
        return route.abort();
      }
      return route.continue();
    });
    const start=Date.now();
    await page.goto(origin+'/demo/plans',{waitUntil:'domcontentloaded',timeout:90000});
    const canvas=page.getByTestId('plan-canvas');
    await canvas.waitFor({timeout:45000});
    await page.waitForFunction(()=>{const el=document.querySelector('[data-testid="plan-canvas"] canvas'); return el && el.width>450 && el.width/el.height>1.45 && el.width/el.height<1.55;},{},{timeout:45000});
    const openMs=Date.now()-start;
    if (width === 390) {
      await page.getByRole('button',{name:'Déplacer',exact:true}).first().tap();
      await canvas.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      const box=await canvas.boundingBox();
      const session=await page.context().newCDPSession(page);
      const touch=(type,span)=>session.send('Input.dispatchTouchEvent',{
        type, touchPoints:span ? [-1,1].map((sign,i)=>({
          x:box.x+box.width/2+sign*span, y:box.y+box.height/2, id:i+1,
        })) : [],
      });
      await touch('touchStart',30);
      for (let span=36;span<=60;span+=6) await touch('touchMove',span);
      await touch('touchEnd',0);
      await page.waitForFunction(w=>document.querySelector('[data-testid="plan-canvas"]').getBoundingClientRect().width > w*1.7,box.width);
      await page.getByRole('button',{name:'Recentrer',exact:true}).first().tap();
      await page.waitForFunction(w=>Math.abs(document.querySelector('[data-testid="plan-canvas"]').getBoundingClientRect().width-w)<1,box.width);
      await session.detach();
    }
    const useQuote=page.getByRole('button',{name:'Utiliser dans mon devis'});
    assert(await useQuote.isDisabled());
    await page.getByRole('button',{name:'Calibrer',exact:true}).click();
    async function point(x,y) {
      await canvas.scrollIntoViewIfNeeded();
      const bounds=await canvas.boundingBox();
      assert(bounds && bounds.width>100);
      await canvas.click({position:{x:x/600*bounds.width,y:y/400*bounds.height}});
    }
    await point(110,118); await point(410,118);
    await page.getByLabel('Cote réelle connue (m)').fill('6');
    await page.getByRole('button',{name:'Valider l’échelle'}).click();
    await page.getByRole('button',{name:'Surface',exact:true}).click();
    await page.getByLabel('Ouvrage',{exact:true}).fill('Sol de l’atelier');
    await page.getByLabel('Lot',{exact:true}).fill('Revêtements de sol');
    await point(110,118); await point(410,118); await point(410,318); await point(110,318);
    await page.getByRole('button',{name:'Ajouter le métré'}).click();
    const area=page.getByRole('button').filter({hasText:/m²/}).filter({hasText:/[vV]érifier/}).last();
    await area.waitFor(); const row=await area.innerText();
    const value=Number(row.match(/(\d+(?:[,.]\d+)?)\s*m²/)?.[1].replace(',','.'));
    assert(Math.abs(value-24)<.4,'Aire affichée '+value);
    assert(await useQuote.isDisabled());
    await area.click();
    await page.getByRole('button',{name:'Valider ce métré'}).click();
    await useQuote.click();
    await page.getByRole('button',{name:/Créer (?:le|un) brouillon/i}).click();
    await page.getByText('Brouillon synthétique créé localement.',{exact:true}).waitFor();
    assert(await page.getByText('Sol de l’atelier',{exact:false}).count() >= 2);
    await page.screenshot({path:join(directory,'plans-devis-'+width+'.png'),fullPage:true});
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
    assert.equal(overflow,false,'débordement horizontal');
    assert.deepEqual(backendRequests,[]);
    assert.deepEqual(pageErrors,[]);
    timings.push({width,openMs,area_m2:value,absolute_error_m2:Math.abs(value-24),relative_error:Math.abs(value-24)/24,
      backendRequests:backendRequests.length,providerCalls:0,total_ms:Date.now()-start});
    await page.close();
  }
  await writeFile(join(directory,'browser.json'),JSON.stringify({origin,measures:timings},null,2));
  console.log(JSON.stringify(timings));
} finally { await browser.close(); }
