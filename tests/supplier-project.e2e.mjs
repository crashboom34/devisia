import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as browserExpect } from '@playwright/test';
import { projectHarness } from './helpers/isolated-project.mjs';

const expect = browserExpect.configure({ timeout: 45000 });
const { origin, projectId, evidence, read, mount } = await projectHarness('SUPPLIER');
const initial = read();
assert(initial.canSave && initial.revision === 0 && initial.sources.length === 5, 'Use a fresh supplier demo');
assert.deepEqual(initial.need, { code: 'EL-01', quantity: 21, quote: 'DEV-TCE-001', version: 1 });

async function check(browser, width) {
  const { context, errors, writes, unexpected, blockedFonts, before, page, deny } = await mount(browser, width);
  const study = page.getByRole('region', { name: 'Fournisseurs', exact: true });
  const button = name => study.getByRole('button', { name, exact: true });
  const visible = pattern => expect(study.getByText(pattern).first()).toBeVisible();
  const open = async () => {
    await page.goto(origin + '/project/' + projectId, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.getByRole('tab', { name: 'Chiffrage' }).click({ timeout: 60000 });
    await study.getByRole('button', { name: /Fournisseurs/ }).click({ timeout: 60000 });
    await visible('Achats du lot électrique');
  };
  const capture = async state => {
    const overflow = await study.evaluate(el => Math.max(el.scrollWidth - el.clientWidth,
      document.documentElement.scrollWidth - innerWidth));
    assert(overflow <= 1, 'Fournisseurs déborde de ' + overflow + ' pixels');
    if (!evidence) return;
    await page.evaluate(() => window.scrollTo(0, 0));
    const bounds = await study.boundingBox();
    assert(bounds && bounds.y > 55);
    await page.screenshot({ path: join(evidence, width + '-' + state + '.png'), fullPage: true,
      clip: bounds, animations: 'disabled', style: 'nextjs-portal { visibility: hidden !important }' });
  };
  const ready = async number => {
    await expect(button('Agrandir')).toBeEnabled();
    await expect(study.getByRole('img', { name: new RegExp(number) })).toBeVisible();
  };
  const submit = async (number, lost) => {
    const start = Date.now();
    const save = button('Valider ' + number);
    await expect(save).toBeEnabled();
    await save.click();
    if (lost) {
      await visible(/Réponse interrompue/);
      await expect(button('Offres')).toBeDisabled();
      await button('Vérifier l’enregistrement').click();
    }
    await visible(/Validation n° .* consignée/);
    await expect(save).toHaveCount(0);
    return Date.now() - start;
  };
  const receipt = study.getByRole('checkbox', { name: /vérifié la pièce/ });
  try {
    await open();
    await visible(/139,56\s?€ HT/);
    await visible(/142,80\s?€ HT/);
    await visible(/3,24\s?€/);
    await visible(/9 en surplus/);
    await visible(/Hors comparaison · SA-IP55/);
    await capture('offres');
    await button('Réception').click();
    let elapsed;
    if (width === 1440) {
      await visible('En attente');
      await visible(/Validez une première offre/);
      await button('Offres').click();
      await button('Vérifier SA-804').click();
      await ready('SA-804');
      await study.locator('summary').click();
      await visible(initial.sources.find(x => x.code === 'B').sha256);
      await expect(study.locator('li')).toHaveCount(20);
      await study.locator('summary').click();
      await button('Agrandir').click();
      await expect(button('Ajuster')).toHaveAttribute('aria-pressed', 'true');
      await button('Ajuster').click();
      const price = study.getByLabel(/Prix unitaire HT à relire/);
      await receipt.check();
      await price.fill('6,44');
      await expect(button('Valider SA-804')).toBeDisabled();
      await expect(study.getByRole('alert')).toBeVisible();
      assert.equal(read().revision, 0);
      await price.fill('6,45');
      await capture('relecture');
      elapsed = await submit('SA-804', true);
      await button('Avoir NE-A47').click();
      await ready('NE-A47');
      await visible(/Validez d’abord la facture/);
      await expect(button('Valider NE-A47')).toHaveCount(0);
      await button('Voir la facture').click();
      await ready('NE-F312');
      await receipt.check();
      const units = study.getByLabel(/Unités réceptionnées/);
      await units.fill('19');
      await expect(button('Valider NE-F312')).toBeDisabled();
      await units.fill('20');
      await submit('NE-F312', false);
      await button('Réception').click();
      await visible(/20 \/ 21/);
      await visible(/97,20\s?€/);
    } else {
      await visible(/20 \/ 21/);
      await button('Pièces').click();
      await button('Avoir NE-A47').click();
      await ready('NE-A47');
      await receipt.check();
      const units = study.getByLabel(/Unités retournées/);
      await units.fill('11');
      await expect(button('Valider NE-A47')).toBeDisabled();
      await units.fill('10');
      await capture('retour');
      elapsed = await submit('NE-A47', true);
      for (const number of ['NE-2601', 'SA-809']) {
        await button('Offre ' + number).click();
        await ready(number);
        await receipt.check();
        await submit(number, false);
      }
    }
    const current = read();
    assert.equal(writes.length, width === 1440 ? 3 : 4);
    assert.equal(writes[0], writes[1]);
    assert.equal(new Set(writes).size, writes.length - 1);
    assert.equal(current.revision, before.revision + writes.length - 1);
    assert.equal(current.history.length, current.revision);
    assert.deepEqual(current.history.slice(0, before.revision), before.history);
    assert.deepEqual(current.sources, initial.sources);
    assert.deepEqual(current.need, initial.need);
    assert.equal(current.fingerprint, initial.fingerprint);
    await open();
    await button('Réception').click();
    if (width === 390) {
      await visible(/10 \/ 21/);
      await visible(/11 unités manquantes/);
      await visible(/51,60\s?€/);
      await visible(/61,92\s?€ TTC/);
      assert.deepEqual(current.history.map(row => row.code), ['B', 'F', 'C', 'A', 'X']);
      assert.deepEqual(current.history.map(row => row.received), [0, 20, -10, 0, 0]);
    } else {
      await visible(/20 \/ 21/);
      await visible(/97,20\s?€/);
    }
    await capture('reception');
    await study.getByRole('combobox', { name: 'Fournisseur', exact: true }).selectOption({ label: 'Nord Elec' });
    await expect(study.getByText(/Sud Appareillage · SA-U/)).toHaveCount(0);
    await visible(/Nord Elec · NE10/);
    const perf = await page.evaluate(() => ({
      heapBytes: performance.memory?.usedJSHeapSize ?? null,
      domReadyMs: Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd),
    }));
    deny();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(study).toHaveCount(0);
    await page.getByRole('tab', { name: 'Devis', exact: true }).click();
    await expect(page.getByText(/SA-804|NE-F312|NE-A47|Nord Elec|SA-IP55/)).toHaveCount(0);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    return { width, revisions: current.revision, attempts: writes.length, deduplicated: true, sourceCount: current.sources.length,
      verified: current.history.map(h => h.code), netReceived: current.history.reduce((acc, h) => acc + h.received, 0),
      netInvoiceCents: width === 1440 ? 9720 : 5160, unauthorizedHidden: true, externalRequestsSent: 0,
      inheritedFontRequestsBlocked: blockedFonts.length, confirmAndRetryMs: elapsed, ...perf };
  } catch (error) {
    if (evidence) await page.screenshot({ path: join(evidence, width + '-failure.png'), fullPage: true }).catch(() => undefined);
    console.error({ errors, unexpected, width, attempts: writes.length });
    throw error;
  } finally { await context.close(); }
}

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const browser = await chromium.launch({ executablePath, channel: !executablePath && process.platform === 'win32' ? 'msedge' : undefined });
try {
  const runs = [await check(browser, 1440), await check(browser, 390)];
  const report = JSON.stringify({ runs, PostgreSQL: 17, simulation: true, fileBytes: initial.sources.map(s => s.bytes) });
  if (evidence) await writeFile(join(evidence, 'result.json'), report);
  console.log(report);
} finally { await browser.close(); }
