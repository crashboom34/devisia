import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const target = process.env.DEVIZIA_TAKEOFF_PREVIEW_URL;
const output = process.env.DEVIZIA_TAKEOFF_EVIDENCE_DIR || process.argv[2];
if (!target || !output) throw new Error('URL Preview et dossier de preuves requis via les variables dédiées.');
const origin = new URL(target).origin;
const hostname = new URL(origin).hostname;
if (!['localhost', '127.0.0.1'].includes(hostname) && !/^devisia-.*\.vercel\.app$/.test(hostname)) {
  throw new Error('Preview de qualification requise.');
}
await mkdir(output, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  channel: process.env.PLAYWRIGHT_CHROMIUM_PATH ? undefined : process.platform === 'win32' ? 'msedge' : undefined,
});
const checks = [];
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 1000 }, deviceScaleFactor: 1 });
    if (process.env.DEVIZIA_PREVIEW_ENTRY) {
      const entry = new URL(process.env.DEVIZIA_PREVIEW_ENTRY);
      if (entry.origin !== origin) throw new Error('Cible de recette incorrecte.');
      const access = await page.goto(entry.href, { waitUntil: 'domcontentloaded', timeout: 90_000 });
      if (!access?.ok() || new URL(page.url()).origin !== origin) throw new Error('Accès à la Preview refusé.');
    }
    const businessRequests = [];
    const ocrAssetRequests = [];
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
      const localOcrAsset = url.origin === origin && url.pathname.startsWith('/plans-ocr/');
      if (localOcrAsset) {
        ocrAssetRequests.push(url.pathname);
        return route.continue();
      }
      if (url.origin !== origin || /\/api\/|\/rest\/v1\/|\/functions\/v1\/|\/auth\/v1\//.test(url.pathname)) {
        if (!['fonts.googleapis.com', 'fonts.gstatic.com', 'vercel.live'].includes(url.hostname) && !url.pathname.startsWith('/_vercel/insights')) {
          businessRequests.push(`${url.hostname}${url.pathname}`);
        }
        return route.abort();
      }
      return route.continue();
    });

    await page.goto(`${origin}/demo/plans`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    await page.getByRole('heading', { name: 'atelier-cote.pdf' }).waitFor({ timeout: 45_000 });
    if (width === 1440) {
      await page.locator('input[type="file"][multiple]').setInputFiles({
        name: 'maison-plain-pied-importe.pdf',
        mimeType: 'application/pdf',
        buffer: await readFile(new URL('../public/plans-takeoff-corpus/maison-plain-pied.pdf', import.meta.url)),
      });
      await page.getByRole('button', { name: /^maison-plain-pied-importe\.pdf v1/ }).click();
      await page.getByRole('heading', { name: 'maison-plain-pied-importe.pdf' }).waitFor();
    } else {
      await page.getByRole('button', { name: /^maison-plain-pied\.pdf v1/ }).click();
      await page.getByRole('heading', { name: 'maison-plain-pied.pdf' }).waitFor();
    }
    await page.getByRole('button', { name: 'Analyser automatiquement' }).click();
    const results = page.getByTestId('takeoff-results');
    await results.waitFor({ timeout: 45_000 });
    const factsDisclosure = results.locator('details').filter({ hasText: 'Cotes et annotations' });
    assert.equal(await factsDisclosure.getAttribute('open'), null, 'Le panneau des cotes doit être fermé au chargement.');
    const factsSummary = factsDisclosure.locator('summary');
    await factsSummary.focus();
    await factsSummary.press('Enter');
    assert.notEqual(await factsDisclosure.getAttribute('open'), null, 'Le panneau des cotes ne s’ouvre pas au clavier.');
    const writtenWidth = factsDisclosure.getByRole('button', { name: 'Afficher la source de largeur · 5.00 x 4.00 m' });
    await writtenWidth.waitFor();
    assert.match(await writtenWidth.innerText(), /5 m[\s\S]*Source : 5\.00 x 4\.00 m/, 'La cote écrite ou son extrait source est absent.');
    await writtenWidth.focus();
    await writtenWidth.press('Enter');
    assert.equal(await writtenWidth.getAttribute('aria-pressed'), 'true', 'La cote n’est pas sélectionnée au clavier.');
    await page.getByTestId('takeoff-fact-source').waitFor();
    await factsSummary.click();
    const floor = results.locator('[data-testid^="takeoff-proposal-"]').filter({ hasText: 'Sol · Séjour' });
    await floor.getByRole('button', { name: /Sol · Séjour/ }).click();
    assert(await page.locator('svg[aria-label="Annotations du plan"] polygon').count() >= 1, 'Source automatique absente du plan.');
    await floor.getByRole('button', { name: 'Ajouter aux métrés' }).click();
    await page.getByLabel('Corriger la quantité').fill('21');
    await page.getByRole('button', { name: 'Corriger', exact: true }).click();
    await page.getByRole('button', { name: 'Valider le lot' }).click();
    const pricing = page.getByRole('region', { name: 'Base de préchiffrage' });
    await pricing.getByLabel('Pertes (%)').fill('10');
    await pricing.getByLabel(/Conditionnement/).fill('5');
    await pricing.getByLabel(/Rendement/).fill('4');
    await pricing.getByText('25 m²', { exact: true }).waitFor();
    await pricing.getByText('5,25 h', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Utiliser dans mon devis' }).click();
    await page.getByRole('button', { name: 'Créer le brouillon' }).click();
    await page.getByText('Brouillon synthétique créé localement.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Voir la lecture OpenAI enregistrée' }).click();
    await page.getByText(/Lecture enregistrée · modèle/).waitFor();
    assert(await page.locator('svg[aria-label="Annotations du plan"] rect').count() >= 1, 'Zones de relecture enregistrée absentes.');
    const horizontalOverflow = await page.evaluate(() => {
      const viewportWidth = document.documentElement.clientWidth;
      const overflow = document.documentElement.scrollWidth - viewportWidth;
      const selectorFor = (element) => {
        if (element.id) return `#${element.id}`;
        const testId = element.getAttribute('data-testid');
        if (testId) return `[data-testid="${testId}"]`;
        const classes = Array.from(element.classList).slice(0, 3).map((name) => `.${CSS.escape(name)}`).join('');
        return `${element.tagName.toLowerCase()}${classes}`;
      };
      const offenders = Array.from(document.body.querySelectorAll('*')).flatMap((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.right <= viewportWidth + 1 && rect.left >= -1) return [];
        const style = getComputedStyle(element);
        if (style.position === 'fixed' || element.closest('[data-nextjs-toast], [data-next-badge-root]')) return [];
        return [{ selector: selectorFor(element), left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width) }];
      }).slice(0, 12);
      return { viewportWidth, scrollWidth: document.documentElement.scrollWidth, overflow, offenders };
    });
    assert(horizontalOverflow.overflow <= 1,
      `Débordement horizontal largeur ${width}: viewport=${horizontalOverflow.viewportWidth}, scroll=${horizontalOverflow.scrollWidth}, dépassement=${horizontalOverflow.overflow}, éléments=${JSON.stringify(horizontalOverflow.offenders)}`);
    assert.deepEqual(businessRequests, []);
    assert.deepEqual(pageErrors, []);
    const proposalCount = await results.locator('[data-testid^="takeoff-proposal-"]').count();
    await page.screenshot({ path: join(output, `takeoff-${width}.png`), fullPage: true });
    if (width === 1440) {
      await page.locator('input[type="file"][multiple]').setInputFiles({
        name: 'plan-scanne-ocr.pdf',
        mimeType: 'application/pdf',
        buffer: await readFile(new URL('../public/plans-takeoff-corpus/plan-scanne.pdf', import.meta.url)),
      });
      await page.getByRole('button', { name: /^plan-scanne-ocr\.pdf v1/ }).click();
      await page.getByRole('heading', { name: 'plan-scanne-ocr.pdf' }).waitFor();
      await page.getByRole('button', { name: 'Analyser automatiquement' }).click();
      await page.getByText(/proposition\(s\) à contrôler|Aucune quantité fiable proposée/).waitFor({ timeout: 45_000 });
      assert(ocrAssetRequests.some((request) => request.endsWith('/worker.min.js')), 'Worker OCR local non chargé.');
      assert(ocrAssetRequests.some((request) => request.endsWith('/fra.traineddata.gz')), 'Langue OCR locale non chargée.');
      assert(ocrAssetRequests.some((request) => /\/core\/tesseract-core-.*-lstm\.wasm\.js$/.test(request)), 'Moteur WASM OCR local non chargé.');
      assert.deepEqual(businessRequests, []);
      await page.screenshot({ path: join(output, 'takeoff-ocr-1440.png'), fullPage: true });
    }
    // Start from the same PDF on both devices, after testing whole-page OCR independently.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'atelier-cote.pdf' }).waitFor();
    await page.getByRole('button', { name: 'Sélectionner une zone', exact: true }).click();
    await page.getByRole('button', { name: 'Lire la zone en local' }).waitFor();
    const overlay = page.locator('svg[aria-label="Annotations du plan"]');
    await overlay.scrollIntoViewIfNeeded();
    const box = await overlay.boundingBox();
    assert(box && box.width > 0 && box.height > 0);
    for (const fraction of [.02, .98]) {
      await overlay.click({ position: { x: box.width * fraction, y: box.height * fraction } });
    }
    await page.getByRole('button', { name: 'Lire la zone en local' }).click();
    const hints = page.getByText(/Repères OCR à vérifier/);
    await hints.waitFor({ timeout: 45_000 });
    const firstLine = hints.locator('..').getByRole('button').first();
    await firstLine.click();
    assert.equal(await firstLine.getAttribute('aria-pressed'), 'true');
    assert.equal(await overlay.locator('rect[data-testid="ocr-zone-highlight"]').count(), 1);
    await page.getByRole('button', { name: 'Effacer la zone' }).click();
    await hints.waitFor({ state: 'detached' });
    assert.equal(await overlay.locator('rect[data-testid="ocr-zone-highlight"]').count(), 0);
    assert.deepEqual(businessRequests, []);
    assert.deepEqual(pageErrors, []);
    checks.push({ width, zoneOcr: true, proposals: proposalCount, ocrAssets: ocrAssetRequests.length, businessRequests: 0, providerCalls: 0 });
    await page.close();
  }
  await writeFile(join(output, 'takeoff-browser.json'), JSON.stringify({ checks }, null, 2));
  console.log(JSON.stringify({ status: 'passed', viewports: checks.length }));
} finally {
  await browser.close();
}
