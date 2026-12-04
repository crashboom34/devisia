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
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
      if (url.origin !== origin || /\/api\/projects\/|\/rest\/v1\/|\/functions\/v1\/|\/auth\/v1\//.test(url.pathname)) {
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
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'Débordement horizontal.');
    assert.deepEqual(businessRequests, []);
    assert.deepEqual(pageErrors, []);
    await page.screenshot({ path: join(output, `takeoff-${width}.png`), fullPage: true });
    checks.push({ width, proposals: await results.locator('[data-testid^="takeoff-proposal-"]').count(), businessRequests: 0, providerCalls: 0 });
    await page.close();
  }
  await writeFile(join(output, 'takeoff-browser.json'), JSON.stringify({ checks }, null, 2));
  console.log(JSON.stringify({ status: 'passed', viewports: checks.length }));
} finally {
  await browser.close();
}
