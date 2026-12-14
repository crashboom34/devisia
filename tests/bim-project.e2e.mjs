import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as browserExpect } from '@playwright/test';
import { projectHarness } from './helpers/isolated-project.mjs';

const expect = browserExpect.configure({ timeout: 45000 });
const { origin, projectId, sheets, evidence, read, mount } = await projectHarness('BIM');
const baseline = read();
assert(baseline.accessEnabled && !baseline.importEnabled && !baseline.exportEnabled);
assert.equal(baseline.corrections.length, 0, 'Use a fresh disposable BIM database');
assert.equal(baseline.sources.length, 2);
for (const source of baseline.sources) assert.equal(source.sha256Hex, sheets[source.role].sha256Hex);

async function check(browser, width) {
  const { context, errors, writes, unexpected, blockedFonts, before, page, deny } = await mount(browser, width);
  const study = page.getByRole('region', { name: 'Maquette BIM' });
  const button = name => study.getByRole('button', { name, exact: true });
  const model = study.getByRole('group', { name: 'Maquette du niveau' });
  const open = async () => {
    await page.goto(origin + '/project/' + projectId, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.getByRole('tab', { name: 'Plans' }).click({ timeout: 60000 });
    await study.getByRole('button', { name: /Maquette BIM/ }).click({ timeout: 60000 });
  };
  const capture = async state => {
    const overflow = await study.evaluate(el => Math.max(el.scrollWidth - el.clientWidth,
      document.documentElement.scrollWidth - innerWidth));
    assert(overflow <= 1, 'BIM déborde de ' + overflow + ' pixels');
    if (!evidence) return;
    await page.evaluate(() => window.scrollTo(0, 0));
    const bounds = await study.boundingBox();
    assert(bounds && bounds.y > 55);
    assert.deepEqual(errors, []);
    await page.screenshot({ path: join(evidence, width + '-' + state + '.png'), fullPage: true,
      clip: bounds, animations: 'disabled', style: 'nextjs-portal { visibility: hidden !important }' });
  };
  try {
    await open();
    if (before.corrections.length) await button('Revoir la cote').click();
    await expect(study.getByText('Empreinte vérifiée')).toBeVisible();
    const depth = study.getByLabel('Profondeur relevée en mètres');
    const submit = button(before.corrections.length ? 'Enregistrer la correction' : 'Confirmer la cote');
    await expect(model).toHaveCount(0);
    await expect(submit).toBeDisabled();
    await depth.fill('6,411');
    await expect(study.getByRole('alert')).toContainText('Cote incompatible');
    await expect(submit).toBeDisabled();
    await expect(model).toHaveCount(0);
    await capture('controle');
    assert.equal(writes.length, 0);
    const mm = before.corrections.length ? 6405 : 6400;
    await depth.fill(mm === 6400 ? '6,400' : '6,405');
    const started = Date.now();
    await submit.click();
    await button('Vérifier la confirmation').click();
    await expect(model).toBeVisible();
    const elapsed = Date.now() - started;
    assert.equal(writes.length, 2);
    assert.equal(writes[0], writes[1]);
    const current = read();
    assert.equal(current.corrections.length, before.corrections.length + 1);
    assert.equal(current.controlMeasurement.latestMeasurementMm, mm);
    assert.equal(current.workspaceRevision, before.workspaceRevision + 1);
    await expect(study.getByText('14,3432 m²', { exact: true })).toBeVisible();
    await expect(study.getByText('80,4232 m²', { exact: true })).toBeVisible();
    if (mm !== 6400) await expect(study.getByText(/Écart de 5 mm/)).toBeVisible();
    await capture('maquette');
    await button('Pivoter à droite').click();
    await expect(study.getByText('45° · Vue 3D')).toBeVisible();
    await button('Toiture').click();
    const item = study.getByLabel('Élément inspecté');
    await expect(item).toHaveValue('toit');
    await expect(button('Inspecter Toit-terrasse')).toHaveAttribute('aria-pressed', 'true');
    await item.selectOption('sud');
    await expect(button('Inspecter Toit-terrasse')).toHaveCount(0);
    await item.selectOption('toit');
    await expect(button('Inspecter Toit-terrasse')).toBeVisible();
    await button('Plan').click();
    await expect(item).toHaveValue('sud');
    await expect(button('Inspecter Toit-terrasse')).toHaveCount(0);
    await button('Inspecter Baie B02').press('Enter');
    await expect(study.getByLabel('Élément inspecté')).toHaveValue('B02');
    await expect(study.getByText('0,60 m', { exact: true })).toBeVisible();
    await button('Voir la façade · p. 1').click();
    await expect(study.getByText('Empreinte vérifiée')).toBeVisible();
    await expect(study.locator('canvas')).toBeVisible();
    await expect(study.getByRole('group', { name: 'Pièce du dossier' })).toBeFocused();
    await expect(study.locator('canvas')).toBeInViewport({ ratio: .85 });
    await button('Agrandir').click();
    await button('Ajuster').click();
    await capture('source');
    await button('Retour à la maquette').click();
    await expect(model).toBeVisible();
    await expect(study.getByRole('group', { name: 'Vue du bâtiment' })).toBeFocused();
    await study.getByText('Sources, échelle et hypothèses').click();
    await expect(study.getByText('SHA-256 ' + sheets.facade.sha256Hex)).toBeVisible();
    await open();
    await expect(model).toBeVisible();
    await study.getByText(/Historique des contrôles/).click();
    await expect(study.getByRole('listitem')).toHaveCount(current.corrections.length);
    const perf = await page.evaluate(() => ({
      heapBytes: performance.memory?.usedJSHeapSize ?? null,
      domReadyMs: Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd),
    }));
    deny();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(study).toHaveCount(0);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    return { width, controls: current.corrections.length, revisedMm: mm, unauthorizedHidden: true,
      attempts: writes.length, deduplicated: true, externalRequestsSent: 0,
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
