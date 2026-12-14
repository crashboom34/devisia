import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { exportVision } from '../scripts/vision/build-vision.mjs';

const root = process.env.PLAYWRIGHT_PATH;
const { chromium } = root ? await import(pathToFileURL(join(root, 'index.mjs')).href) : await import('playwright');
const target = resolve(process.argv[2] || join('out', 'vision-' + Date.now() + '.html'));
if (!target.toLowerCase().endsWith('.html')) throw new Error('Fichier HTML attendu.');
if (!process.argv[2]) await exportVision(target);
const shots = process.argv[3] && resolve(process.argv[3]);
if (shots) await mkdir(shots, { recursive: false });
const html = await readFile(target, 'utf8');
assert.match(html, /connect-src 'none'/);
assert.match(html, /script-src 'sha256-/);
assert.doesNotMatch(html, /SUPABASE_SERVICE_ROLE_KEY|OPENAI_API_KEY|OPENROUTER_API_KEY|https:\/\/[a-z0-9]+\.supabase\.co/);
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
const report = { sha256: createHash('sha256').update(html).digest('hex'), timings: [], checked: [], network: [], errors: [] };
const url = pathToFileURL(target).href;
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 }, serviceWorkers: 'block', offline: true });
  page.setDefaultTimeout(12000);
  page.on('pageerror', e => report.errors.push(e.message.slice(0, 160)));
  page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text().slice(0, 160)); });
  page.on('request', request => { if (request.url() !== url) report.network.push(new URL(request.url()).protocol); });
  await page.addInitScript(() => {
    window.blockedActions = [];
    document.addEventListener('securitypolicyviolation', event => window.blockedActions.push(event.violatedDirective));
  });
  const button = name => page.getByRole('button', { name, exact: true });
  const press = name => button(name).click();
  const status = page.locator('.receipt');
  async function photo(name) {
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))));
    const invalid = await page.evaluate(() => {
      const bad = [];
      if (document.documentElement.scrollWidth > window.innerWidth) bad.push('document');
      for (const e of document.querySelectorAll('button,fieldset,.choices,.preview,.looks,.card,nav,h1,h2,.desc')) {
        if (e.scrollWidth > e.clientWidth + 2 && e.clientWidth) bad.push(e.tagName + '.' + e.className);
      }
      return bad;
    });
    assert.deepEqual(invalid, [], name);
    if (shots) await page.screenshot({ path: join(shots, name + '.png'), fullPage: true, animations: 'disabled' });
    report.checked.push(name);
  }
  async function checkScene(view) {
    const svg = page.locator('[data-testid=stage] > svg');
    assert.equal(await svg.getAttribute('data-scene'), view);
    assert.deepEqual(await svg.locator('[data-opening]').evaluateAll(items => items.map(e => [e.dataset.opening, e.dataset.width])),
      [['B01', '3.6'], ['P01', '1.06'], ['B02', '2.7']]);
    assert.equal(await svg.locator('[points*="NaN"],[points*="Infinity"]').count(), 0);
  }
  await page.goto(url);
  await button('Créer une variante').waitFor();
  const timing = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0];
    return { domMs: Math.round(n.domContentLoadedEventEnd), loadMs: Math.round(n.loadEventEnd) };
  });
  report.timings.push(timing);
  await checkScene('exterior');
  await photo('exterieur');
  await press('Créer une variante');
  assert.match(await status.innerText(), /Variante 01/);
  await press('Bois et sauge');
  await press('Intérieur');
  await checkScene('interior');
  await photo('interieur');
  await press('Créer une variante');
  await press('Comparer');
  await page.getByLabel('À gauche', { exact: true }).selectOption('1');
  const range = page.getByRole('slider');
  await range.focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await range.inputValue(), '49');
  assert.equal(await page.locator('[data-scene=interior]').count(), 2);
  await photo('comparaison');
  await press('Extérieur');
  await photo('facades');
  await press('Comparer');
  await press('Dossier');
  await photo('plan');
  await press('Façade sud');
  assert.equal(await page.locator('[data-ref]').count(), 3);
  await photo('elevation');
  await press('Vue témoin');
  await photo('temoin');
  await press('Voir la projection');
  await press('Historique 2');
  await photo('historique');
  await press('Reprendre Variante 01');
  await checkScene('exterior');
  assert.equal(await button('Enduit').getAttribute('aria-pressed'), 'true');
  await press('Historique 2');
  await press('Comparer Variante 02');
  assert.equal(await page.locator('.before svg').first().getAttribute('data-scene'), 'exterior');
  await press('Comparer');
  await press('Pierre');
  await press('Argile');
  await press('Ivoire');
  await page.locator('.disclose').click();
  await page.getByLabel('Référence de calcul').selectOption('gemini');
  await photo('budget');
  for (const width of [1024, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 860 });
    await photo('atelier-' + width);
  }
  await press('Dossier');
  await photo('dossier-320');
  await press('Historique 2');
  await photo('historique-320');
  await press('Retour à l’atelier');
  await page.setViewportSize({ width: 1366, height: 900 });
  for (let i = 0; i < 8; i++) await press('Créer une variante');
  await press('Créer une variante');
  assert.match(await status.innerText(), /Plafond fictif insuffisant/);
  assert.equal(await page.locator('meter').getAttribute('value'), '372248');
  assert.equal(await button('Historique 10').count(), 1);
  await photo('plafond');
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie, window.blockedActions]), [0, 0, '', []]);
  await page.reload();
  await button('Historique 0').waitFor();
  assert.equal(await page.locator('input[type=file]').count(), 0);
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie, window.blockedActions]), [0, 0, '', []]);
  assert.deepEqual(report.network, []);
  assert.deepEqual(report.errors, []);
  report.pass = true;
} finally {
  await browser.close();
  if (shots) await writeFile(join(shots, 'validation.json'), JSON.stringify(report, null, 2), { flag: 'wx' });
  console.log(JSON.stringify(report));
}
