import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as browserExpect } from '@playwright/test';
import { projectHarness } from './helpers/isolated-project.mjs';

const expect = browserExpect.configure({ timeout: 45000 });
const { origin, projectId, sheets, evidence, read, mount } = await projectHarness('TCE');
const initial = read();
assert(initial.accessEnabled && initial.canSave && initial.revision === 0, 'Use a fresh disposable TCE database');
assert.equal(initial.quote.status, 'accepted');
assert.equal(initial.quote.items.length, 3);

async function check(browser, width) {
  const { context, errors, writes, unexpected, blockedFonts, before, page, deny } = await mount(browser, width);
  const study = page.getByRole('region', { name: 'Chiffrage TCE' });
  const button = name => study.getByRole('button', { name, exact: true });
  const save = button('Figer cette étude');
  const chosenDate = width === 1440 ? '2026-12-13' : '2026-12-14';
  const open = async () => {
    await page.goto(origin + '/project/' + projectId, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.getByRole('tab', { name: 'Chiffrage' }).click({ timeout: 60000 });
    await study.getByRole('button', { name: /Chiffrage TCE/ }).click({ timeout: 60000 });
    await expect(study.getByText('Déboursé par lot', { exact: true })).toBeVisible();
  };
  const capture = async state => {
    const overflow = await study.evaluate(el => Math.max(el.scrollWidth - el.clientWidth,
      document.documentElement.scrollWidth - innerWidth));
    assert(overflow <= 1, 'TCE déborde de ' + overflow + ' pixels');
    if (!evidence) return;
    await page.evaluate(() => window.scrollTo(0, 0));
    const bounds = await study.boundingBox();
    assert(bounds && bounds.y > 55);
    await page.screenshot({ path: join(evidence, width + '-' + state + '.png'), fullPage: true,
      clip: bounds, animations: 'disabled', style: 'nextjs-portal { visibility: hidden !important }' });
  };
  try {
    await open();
    await expect(study.getByText(/1\s?965,66\s?€/).first()).toBeVisible();
    await expect(study.getByText(/30,24 − 15,8968 = 14,3432 m²/)).toBeVisible();
    await study.getByText('Vérifier le métré').click();
    await expect(study.getByText(/B02 · 2,7 × 1,78 = 4,806/)).toBeVisible();
    await expect(study.getByText(sheets.facade.sha256Hex, { exact: true })).toBeVisible();
    await study.getByText('Vérifier le métré').click();
    await capture('lots');
    await study.getByLabel('Corriger la quantité à poser').check();
    await expect(save).toBeDisabled();
    await study.getByLabel(/Quantité à poser/).fill('16');
    await study.getByLabel('Motif de la saisie manuelle').fill('Relevé de contrôle');
    await expect(study.getByRole('button', { name: /Écarts 1/ })).toBeVisible();
    await study.getByLabel('Corriger la quantité à poser').uncheck();
    await button('Électricité').click();
    await expect(study.getByText('3 boîtes · 30 u')).toBeVisible();
    await expect(study.getByText('Pose · 5,25 h')).toBeVisible();
    await study.getByLabel(/Quantité à poser/).fill('21,5');
    await expect(save).toBeDisabled();
    await expect(study.getByRole('alert')).toBeVisible();
    await study.getByLabel(/Quantité à poser/).fill('21');
    await study.getByLabel('Prix du colis HT (€)').fill('48,009');
    await expect(save).toBeDisabled();
    await study.getByLabel('Prix du colis HT (€)').fill('48,00');
    await capture('achats');
    await study.getByRole('button', { name: /Écarts 2/ }).click();
    await expect(study.getByText('Absent du devis')).toBeVisible();
    await expect(study.getByText('-1,6568 m²')).toBeVisible();
    await expect(study.getByText('Concordant')).toHaveCount(2);
    await capture('ecarts');
    await button('Examiner Peinture').click();
    await expect(study.getByText(/96,32 − 15,8968 = 80,4232 m²/)).toBeVisible();
    await study.getByLabel('Prix du', { exact: true }).fill(chosenDate);
    await expect(save).toBeEnabled();
    const start = Date.now();
    await save.click();
    await expect(study.getByText(/Réponse interrompue/)).toBeVisible();
    await expect(study.getByLabel('Prix du', { exact: true })).toBeDisabled();
    await button('Vérifier l’enregistrement').click();
    await expect(study.getByText(/Étude enregistrée/)).toBeVisible();
    const elapsed = Date.now() - start;
    assert.equal(writes.length, 2);
    assert.equal(writes[0], writes[1]);
    const current = read();
    assert.equal(current.revision, before.revision + 1);
    assert.deepEqual(current.quote, initial.quote, 'Accepted quote changed');
    assert.deepEqual(current.history.slice(0, -1), before.history);
    const latest = current.history.at(-1);
    assert.equal(latest.priceDate, chosenDate);
    assert.equal(latest.lines.length, 4);
    assert.equal(latest.lines[3].manualQuantity, 21);
    await open();
    await expect(study.getByLabel('Prix du', { exact: true })).toHaveValue(chosenDate);
    await expect(save).toBeDisabled();
    await button('Révisions').click();
    await study.locator('summary').first().click();
    await expect(study.locator('details[open]')).toHaveCount(1);
    await expect(study.locator('details[open]').getByText(/Relevé de 21 points/)).toBeVisible();
    await expect(study.locator('details[open] summary')).toContainText('Révision ' + current.revision + ' ·');
    await capture('historique');
    const perf = await page.evaluate(() => ({
      heapBytes: performance.memory?.usedJSHeapSize ?? null,
      domReadyMs: Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd),
    }));
    deny();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(study).toHaveCount(0);
    await page.getByRole('tab', { name: 'Devis', exact: true }).click();
    await expect(page.getByText('Déboursé total HT')).toHaveCount(0);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    return { width, revisions: current.revision, savedPriceDate: chosenDate, acceptedQuoteUnchanged: true,
      packsFor21: 3, labourHoursFor21: 5.25, comparisonDifferences: 2, forecastCents: 196566,
      attempts: writes.length, deduplicated: true, unauthorizedHidden: true, externalRequestsSent: 0,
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
  const report = JSON.stringify({ runs, PostgreSQL: 17, simulation: true, fileBytes: [sheets.plan.size, sheets.facade.size] });
  if (evidence) await writeFile(join(evidence, 'result.json'), report);
  console.log(report);
} finally { await browser.close(); }
