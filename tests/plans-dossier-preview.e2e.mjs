import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const target = new URL(process.argv[2] || 'http://127.0.0.1:3182/demo/plans');
assert(['127.0.0.1', 'localhost'].includes(target.hostname) || /^devisia-.*\.vercel\.app$/.test(target.hostname));
assert.equal(target.pathname, '/demo/plans');
const output = resolve(process.argv[3] || 'test-results/dossier');
const fixture = await readFile(new URL('../public/plans-takeoff-corpus/maison-irreguliere-tce.pdf', import.meta.url));
await mkdir(output, { recursive: true });

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const browser = await chromium.launch({
  executablePath,
  channel: !executablePath && process.platform === 'win32' ? 'msedge' : undefined,
});
const receipt = [];
try {
  for (const width of [1440, 820, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    const foreign = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route(/.*/, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== target.origin) {
        const passiveFont = process.env.PLANS_CI_BLOCK_STATIC_FONTS === 'true'
          && ['font', 'stylesheet'].includes(request.resourceType())
          && ['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname);
        if (!passiveFont) foreign.push(url.hostname);
        await route.abort();
      } else {
        await route.continue();
      }
    });
    await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    const dossier = page.getByRole('region', { name: 'Analyse du dossier' });
    await dossier.waitFor();
    await page.locator('input[type=file]').first().setInputFiles([
      { name: 'Maison TCE.pdf', mimeType: 'application/pdf', buffer: fixture },
      { name: 'Copie TCE.pdf', mimeType: 'application/pdf', buffer: fixture },
    ]);
    await dossier.getByText('Choisir les PDF', { exact: true }).click();
    await dossier.getByRole('checkbox', { name: 'Maison TCE.pdf · v1' }).waitFor();
    await dossier.getByRole('checkbox', { name: /maison-plain-pied/ }).uncheck();
    await dossier.getByRole('checkbox', { name: /atelier-cote/ }).uncheck();
    await dossier.getByText('Choisir les PDF', { exact: true }).click();
    const cancellation = page.evaluate(() => new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        const cancel = Array.from(document.querySelectorAll('button')).find((button) => button.textContent === 'Interrompre');
        if (!cancel) return;
        observer.disconnect();
        clearTimeout(deadline);
        cancel.click();
        resolve(true);
      });
      const deadline = setTimeout(() => { observer.disconnect(); resolve(false); }, 5000);
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    }));
    await dossier.getByRole('button', { name: 'Analyser le dossier', exact: true }).click();
    assert.equal(await cancellation, true);
    await dossier.getByRole('button', { name: 'Reprendre le dossier', exact: true }).click();
    await dossier.getByText('4 pages lues · voir par niveau').waitFor({ timeout: 45_000 });
    await dossier.getByText(/est identique à.*SHA-256/).waitFor();
    await dossier.getByRole('heading', { name: 'Tableau des ouvrages' }).waitFor();
    const toolbar = page.locator('[aria-label="Affichage du plan"]');
    await toolbar.getByRole('button', { name: 'Tourner de 90 degrés à droite' }).click();
    await toolbar.getByRole('button', { name: 'Agrandir le plan' }).click();
    await toolbar.getByText('90° · 125 %', { exact: true }).waitFor();
    await toolbar.getByRole('button', { name: 'Tourner de 90 degrés à gauche' }).click();
    await toolbar.getByRole('button', { name: 'Recentrer' }).click();
    await toolbar.getByText('0° · 100 %', { exact: true }).waitFor();
    const conflict = dossier.getByText(/Cotes incompatibles pour/);
    await conflict.waitFor();
    await dossier.getByRole('button', { name: /p\. 1 · 12 m/ }).click();
    const results = page.getByTestId('takeoff-results');
    await results.getByText(/Vérifiez les sources concurrentes/).waitFor();
    assert(await results.getByRole('button', { name: 'Ajouter aux métrés' }).first().isDisabled());
    await dossier.getByText('4 pages lues · voir par niveau').click();
    await dossier.getByText('Revêtements de sol · 1', { exact: true }).click();
    await dossier.getByRole('button', { name: /Sol · Bureau · 18 m²/ }).click();
    await results.getByText('Sol · Bureau', { exact: true }).waitFor();
    await page.screenshot({ path: resolve(output, `dossier-${width}.png`), fullPage: true });
    const proposal = results.getByTestId(/-bureau-floor$/);
    assert.match(await proposal.innerText(), /18\s*m²/u);
    await proposal.getByRole('button', { name: 'Ajouter aux métrés' }).click();
    await page.getByRole('button', { name: 'Valider ce métré' }).click();
    await page.getByRole('button', { name: 'Utiliser dans mon devis' }).click();
    await page.getByRole('button', { name: 'Créer le brouillon' }).click();
    await page.getByText('Brouillon synthétique créé localement.', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    assert.deepEqual(errors, []);
    assert.deepEqual(foreign, []);
    receipt.push({ width, pages: 4, resumed: true, exactDuplicate: true, conflictBlocked: true, sourcePage: 2, quantityM2: 18, draft: true, externalRequests: 0 });
    await page.close();
  }
} finally {
  await browser.close();
  await writeFile(resolve(output, 'dossier-navigateur.json'), JSON.stringify(receipt, null, 2));
}
