import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as browserExpect } from '@playwright/test';
import { projectHarness } from './helpers/isolated-project.mjs';

const expect = browserExpect.configure({ timeout: 45000 });
const { origin, projectId, evidence, read, mount } = await projectHarness('LIBRARY');
const initial = read();
assert(initial.canSave && initial.revision === 0 && !initial.versions.length, 'Use a fresh library demo');
assert.deepEqual(initial.accepted, { number: 'DEV-TCE-001', version: 1, quantity: 21, saleCents: 2500 });
assert.deepEqual(initial.draft, { number: 'DEV-OUV-002', version: null, quantity: 21, saleCents: 2500 });

async function check(browser, width) {
  const { context, errors, writes, unexpected, blockedFonts, before, page, deny } = await mount(browser, width);
  const study = page.getByRole('region', { name: 'Bibliothèque d’ouvrages', exact: true });
  const button = name => study.getByRole('button', { name, exact: true });
  const visible = pattern => expect(study.getByText(pattern).first()).toBeVisible();
  const open = async () => {
    await page.goto(origin + '/project/' + projectId, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.getByRole('tab', { name: 'Chiffrage' }).click({ timeout: 60000 });
    await study.getByRole('button', { name: /Bibliothèque d’ouvrages/ }).click({ timeout: 60000 });
    await visible('Interrupteur encastré posé');
  };
  const capture = async state => {
    const overflow = await study.evaluate(el => Math.max(el.scrollWidth - el.clientWidth,
      document.documentElement.scrollWidth - innerWidth));
    assert(overflow <= 1, 'Bibliothèque d’ouvrages déborde de ' + overflow + ' pixels');
    if (!evidence) return;
    await page.evaluate(() => window.scrollTo(0, 0));
    const bounds = await study.boundingBox();
    assert(bounds && bounds.y > 55);
    await page.screenshot({ path: join(evidence, width + '-' + state + '.png'), fullPage: true,
      clip: bounds, animations: 'disabled', style: 'nextjs-portal { visibility: hidden !important }' });
  };
  const desktop = width === 1440;
  const pick = study.getByRole('combobox', { name: 'Fiche affichée' });
  const approve = study.getByRole('checkbox', { name: /Je valide cette révision/ });
  const verify = study.getByRole('checkbox', { name: /J’ai vérifié le prix/ });
  const retry = async () => {
    await visible(/Réponse interrompue/);
    await button('Vérifier l’enregistrement').click();
    await expect(button('Vérifier l’enregistrement')).toHaveCount(0);
    await visible(/Décision vérifiée/);
  };
  const submit = async n => {
    const apply = button('Appliquer la v' + n + ' au brouillon');
    await expect(apply).toBeDisabled();
    await verify.check();
    await apply.click();
    await expect(apply).toHaveCount(0);
    await expect(study.getByText('DEV-OUV-002 · brouillon en v' + n)).toBeVisible();
  };
  const fields = {
    mech: study.getByLabel('Mécanisme HT (€ / u)', { exact: true }),
    minutes: study.getByLabel('Pose (min / u)', { exact: true }),
    sale: study.getByLabel('Vente HT (€ / u)', { exact: true }),
    date: study.getByLabel('Prix relevé le', { exact: true }),
    source: study.getByLabel('Source ou motif', { exact: true }),
  };
  try {
    await open();
    const start = Date.now();
    const copy = button('Copier dans mon entreprise');
    if (desktop) {
      await visible(/Prix de plus de 180 jours/);
      await visible(/352,80\s?€/);
      await visible('5 h 15');
      await study.getByText('Voir les composants').click();
      await visible(/Une fixation sur le support/);
      await capture('modele');
      await copy.click();
      await retry();
      await visible('Version privée 1');
      await expect(button('Prévisualiser la v1')).toHaveCount(0);
      await button('Actualiser les prix').click();
    } else {
      assert.equal(before.revision, 3);
      await visible('Version privée 2');
      await visible(/liée au brouillon/);
      await capture('fiche');
      await button('Réviser').click();
    }
    await expect(copy).toHaveCount(0);
    const version = desktop ? 2 : 3;
    const save = button('Enregistrer la v' + version);
    await expect(save).toBeDisabled();
    await fields.mech.fill('4,56');
    await fields.minutes.fill('0');
    await fields.sale.fill(desktop ? '24,50' : '25,20');
    await fields.source.fill(desktop ? 'Relevé atelier du 4 décembre' : 'Chronométrage sur site');
    await fields.date.fill('2026-01-15');
    await expect(approve).toBeDisabled();
    await fields.minutes.fill(desktop ? '12' : '14');
    await visible(/Prix trop ancien/);
    await fields.date.fill(desktop ? '2026-12-04' : '2026-12-08');
    await approve.check();
    await fields.mech.fill('4,55');
    await expect(approve).not.toBeChecked();
    await expect(save).toBeDisabled();
    await fields.mech.fill('4,56');
    await visible(desktop ? /299,46\s?€/ : /331,66\s?€/);
    await visible(desktop ? '-63 min' : '+42 min');
    await approve.check();
    await capture('revision');
    const beforeSave = Date.now();
    await save.click();
    if (!desktop) await retry();
    await visible('Version privée ' + version);
    const elapsed = Date.now() - (desktop ? start : beforeSave);
    const saved = read();
    assert.deepEqual(saved.draft, before.draft);
    assert.deepEqual(saved.accepted, initial.accepted);
    assert.equal(saved.versions.length, version);
    await button('Prévisualiser la v' + version).click();
    const customer = study.getByRole('group', { name: 'Ligne client' });
    await expect(customer).toContainText(desktop ? /617,40\s?€/ : /635,04\s?€/);
    await expect(customer).not.toContainText(/coût|source|horaire|chronométrage|relevé|fixation|pose|stock|marge|mécanisme|4,56/i);
    assert.equal(read().revision, saved.revision);
    await capture('apercu');
    await submit(version);
    if (!desktop) {
      await button('Historique').click();
      await button('Consulter la v2').click();
      await expect(pick).toHaveValue('2');
      await button('Prévisualiser la v2').click();
      await visible('-42 min');
      await visible(/-32,20\s?€/);
      await submit(2);
    }
    const current = read();
    assert.equal(writes.length, 4);
    assert.equal(writes[0], writes[1]);
    assert.equal(new Set(writes).size, 3);
    assert.equal(current.revision, before.revision + 3);
    assert.deepEqual(current.accepted, initial.accepted);
    assert.deepEqual(current.draft, { ...initial.draft, version: 2, saleCents: 2450 });
    assert.deepEqual(current.versions.slice(0, before.versions.length), before.versions);
    assert.deepEqual(current.applications.slice(0, before.applications.length), before.applications);
    assert.deepEqual(current.applications.map(a => a.version), desktop ? [2] : [2, 3, 2]);
    assert.deepEqual(current.applications.map(a => a.costCents), desktop ? [29946] : [29946, 33166, 29946]);
    assert.deepEqual(current.applications.map(a => a.saleCents), desktop ? [2450] : [2450, 2520, 2450]);
    await open();
    await visible('DEV-OUV-002 · brouillon en v2');
    await button('Historique').click();
    await visible('Relevé atelier du 4 décembre');
    await capture('historique');
    const perf = await page.evaluate(() => ({
      heapBytes: performance.memory?.usedJSHeapSize ?? null,
      domReadyMs: Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd),
      leaked: /EL-01@1|Relevé atelier|Chronométrage|DEV-OUV|mechanismCents|hourlyCents/.test(
        JSON.stringify([localStorage, sessionStorage])),
    }));
    assert.equal(perf.leaked, false);
    await button('Réviser').click();
    await fields.source.fill('BROUILLON PRIVE');
    deny();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(study).toHaveCount(0);
    await page.getByRole('tab', { name: 'Devis', exact: true }).click();
    await expect(page.getByText(/DEV-OUV-002|BROUILLON PRIVE|Relevé atelier|Chronométrage/)).toHaveCount(0);
    assert.deepEqual(read(), current);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    return { width, revisions: current.revision, attempts: writes.length, deduplicated: true, draft: current.draft,
      applied: current.applications.map(a => a.version), costs: current.applications.map(a => a.costCents),
      unauthorizedHidden: true, externalRequestsSent: 0, inheritedFontRequestsBlocked: blockedFonts.length,
      revisionJourneyMs: elapsed, ...perf };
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
  const report = JSON.stringify({ runs, PostgreSQL: 17, simulation: true, quoteUntouched: true });
  if (evidence) await writeFile(join(evidence, 'result.json'), report);
  console.log(report);
} finally { await browser.close(); }
