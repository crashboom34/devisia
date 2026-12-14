import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as browserExpect } from '@playwright/test';
import { projectHarness } from './helpers/isolated-project.mjs';

const expect = browserExpect.configure({ timeout: 35000 });
const { origin, projectId, sheets, evidence, read, mount } = await projectHarness('VISION');
const baseline = read();
assert(baseline.accessEnabled && baseline.aiStopped && !baseline.providerCallsAllowed);
assert.equal(baseline.sources.length, 2);
assert.equal(baseline.variants.length, 0, 'Use a fresh disposable Vision database');
for (const s of baseline.sources) assert.equal(s.sha256Hex, sheets[s.compatibleRoles[0]].sha256Hex);

async function check(browser, width) {
  const { context, errors, writes, unexpected, blockedFonts, before, page, deny } = await mount(browser, width);
  const studio = page.getByRole('region', { name: 'Devisia Vision' });
  const button = name => studio.getByRole('button', { name, exact: true });
  const open = async () => {
    await page.goto(origin + '/project/' + projectId, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.getByRole('tab', { name: 'Plans' }).click({ timeout: 60000 });
    await studio.getByRole('button', { name: /Devisia Vision/ }).click({ timeout: 45000 });
  };
  const capture = async state => {
    const overflow = await studio.evaluate(el => el.scrollWidth - el.clientWidth);
    assert(overflow <= 1, 'Vision déborde de ' + overflow + ' pixels');
    if (evidence) {
      await page.evaluate(() => window.scrollTo(0, 0));
      const bounds = await studio.boundingBox();
      assert(bounds && bounds.y > 70);
      assert.deepEqual(errors, []);
      await page.screenshot({ path: join(evidence, width + '-' + state + '.png'), fullPage: true,
        clip: bounds, animations: 'disabled', style: 'nextjs-portal { visibility: hidden !important }' });
    }
  };
  try {
    await open();
    await expect(button('Enregistrer la variante')).toHaveCount(0);
    await studio.getByLabel('Plan du séjour').selectOption({ index: 1 });
    await expect(studio.locator('[data-scene]')).toHaveCount(0);
    await studio.getByLabel('Façade sud').selectOption({ index: 1 });
    await expect(studio.locator('[data-scene=exterior]')).toBeVisible();
    await button('Cotes').click();
    await expect(studio.getByRole('img', { name: 'Plan coté du rez-de-chaussée' })).toBeVisible();
    await studio.getByRole('group', { name: 'Feuille cotée' }).getByRole('button', { name: 'Façade sud' }).click();
    await expect(studio.getByRole('img', { name: 'Élévation cotée de la façade sud' })).toBeVisible();
    await button('Extérieur').click();
    await button('Bardage').click();
    await button('Chêne').click();
    await button('Sauge').click();
    const label = 'Bois ' + width;
    await studio.getByLabel('Nom de la variante').fill(label);
    await button('Enregistrer la variante').click();
    await expect(button('Vérifier et réessayer')).toBeVisible();
    await button('Vérifier et réessayer').click();
    await expect(button('Reprendre ' + label)).toBeVisible();
    assert.equal(writes.length, 2);
    assert.equal(writes[0], writes[1]);
    assert.equal(read().variants.length, before.variants.length + 1);
    await open();
    await button('Reprendre ' + label).click();
    await expect(button('Chêne')).toHaveAttribute('aria-pressed', 'true');
    await button('Pierre').click();
    await button('Comparer').click();
    await studio.getByRole('slider').press('ArrowRight');
    await expect(studio.getByRole('slider')).toHaveValue('51');
    await capture('comparaison');
    await button('Intérieur').click();
    await expect(studio.locator('[data-scene=interior]')).toBeVisible();
    await expect(studio.getByRole('slider')).toHaveCount(0);
    await button('Cuir cognac').click();
    await studio.getByLabel('Nom de la variante').fill('Séjour ' + width);
    await studio.getByText(/^Coût théorique/).click();
    await studio.getByLabel('Barème de comparaison').selectOption('gemini');
    await button('Enregistrer la variante').click();
    await expect(button('Reprendre Séjour ' + width)).toBeVisible();
    const after = read();
    assert.equal(after.quota.used, before.quota.used + 2);
    assert.equal(after.simulatedBudget.usedMicros, before.simulatedBudget.usedMicros + 39508 + 36654);
    assert(after.variants.every(v => v.mode === 'simulation' && v.cost.actualMicros === null));
    await studio.getByText('Sources et paramètres enregistrés', { exact: true }).first().click();
    await expect(studio.getByText('SHA-256 ' + sheets.plan.sha256Hex, { exact: true }).first()).toBeVisible();
    await capture('interieur');
    deny();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(studio).toHaveCount(0);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    return { width, variants: 2, retryDeduplicated: true, simulatedMicros: 76162, accessRefused: true,
      externalRequestsSent: 0, inheritedFontRequestsBlocked: blockedFonts.length };
  } catch (error) {
    if (evidence) await page.screenshot({ path: join(evidence, width + '-failure.png') }).catch(() => undefined);
    console.error({ errors, unexpected, width, attempts: writes.length });
    throw error;
  } finally { await context.close(); }
}

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const browser = await chromium.launch({ executablePath, channel: !executablePath && process.platform === 'win32' ? 'msedge' : undefined });
try {
  const runs = [await check(browser, 1440), await check(browser, 390)];
  const report = JSON.stringify({ runs, PostgreSQL: 17, simulation: true });
  if (evidence) await writeFile(join(evidence, 'result.json'), report);
  console.log(report);
} finally { await browser.close(); }
