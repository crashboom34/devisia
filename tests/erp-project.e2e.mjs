import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as browserExpect } from '@playwright/test';
import { projectHarness } from './helpers/isolated-project.mjs';

const expect = browserExpect.configure({ timeout: 45000 });
const { origin, projectId, evidence, read, mount } = await projectHarness('ERP');
const initial = read();
assert(initial.canSave && initial.revision === 0, 'Use a fresh ERP demo');
assert.deepEqual(initial.controls, { plan: true, time: false, stock: true, review: true, central: false });
assert.deepEqual(initial.stock, { physical: 0, reserved: 0 });
assert.deepEqual(initial.base, { soldCents: 839700, budgetCents: 107436, actualCents: 76860 });
assert.equal(initial.quote.fingerprint, '40f325b88168b98331c7b5f6ecf6a6f237d830fdf009d42ff6d95c61bf0b1935');

async function visit(browser, width, phase) {
  const { context, errors, writes, unexpected, blockedFonts, before, page, deny, loseNextReply } = await mount(browser, width);
  const study = page.getByRole('region', { name: 'Suivi d’exécution', exact: true });
  const button = name => study.getByRole('button', { name, exact: true });
  const click = async name => button(name).click();
  const text = pattern => expect(study.getByText(pattern).first()).toBeVisible();
  const absent = pattern => expect(study.getByText(pattern)).toHaveCount(0);
  const minutes = study.getByRole('textbox', { name: 'Durée en minutes' });
  const open = async () => {
    await page.goto(origin + '/project/' + projectId, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await study.getByRole('button', { name: /Suivi d’exécution/ }).click({ timeout: 60000 });
    await text('Coûts par tâche');
  };
  const capture = async state => {
    const overflow = await study.evaluate(el => Math.max(el.scrollWidth - el.clientWidth,
      document.documentElement.scrollWidth - innerWidth));
    assert(overflow <= 1, state + ' déborde de ' + overflow + ' px');
    if (!evidence) return;
    await page.evaluate(() => window.scrollTo(0, 0));
    const bounds = await study.boundingBox();
    assert(bounds && bounds.y > 55);
    await page.screenshot({ path: join(evidence, width + '-' + state + '.png'), fullPage: true,
      clip: bounds, animations: 'disabled', style: 'nextjs-portal { visibility: hidden !important }' });
  };
  const version = async n => {
    await text(new RegExp('· ' + n + ' opération'));
    await expect(study).toHaveAttribute('aria-busy', 'false');
  };
  const save = async (label, n, lost = false) => {
    const count = writes.length;
    await click(label);
    if (lost) {
      await text(/Réponse interrompue/);
      assert.equal(read().revision, n);
      await click('Vérifier l’enregistrement');
      await expect(button('Vérifier l’enregistrement')).toHaveCount(0);
      assert.equal(writes[count], writes[count + 1], 'A replay must keep the original request id');
    }
    await version(n);
    await text(/Enregistrement vérifié/);
    assert.equal(writes.length - count, lost ? 2 : 1);
  };
  const storage = () => page.evaluate(() => {
    const text = JSON.stringify([localStorage, sessionStorage]);
    return /DEV-TCE|hourlyCents|closedRevision|BR-01|BT-01|p_fingerprint|transferId|requestId|2026-12-11/.test(text);
  });
  const start = Date.now();
  try {
    await open();
    await version(before.revision);
    if (phase === 'plan') {
      await text(/8\s?397,00/);
      await absent(/Contribution directe/);
      await capture('initial');
      await click('Clôture');
      await expect(button('Clôturer l’étude')).toBeDisabled();
      await text('Clôture en attente');
      await click('Équipe');
      await capture('planning');
      await save('Planifier les 4 heures', 1, true);
      await save('Approuver l’avenant', 2);
      await click('Bilan');
      await text(/8\s?447,00/);
      await text(/1\s?107,96/);
      await capture('avenant');
      await click('Équipe');
      await capture('equipe');
    } else if (phase === 'work') {
      await capture('avenant');
      await click('Équipe');
      await text('Pointer la pose');
      await capture('equipe');
      const revision = read().revision;
      await context.setOffline(true);
      await text('Pointage hors connexion');
      await expect(page.getByText(/Coût constaté|Coût direct|46,00\s?€\/h/)).toHaveCount(0);
      await minutes.fill('241');
      await expect(button('Garder dans cet onglet')).toBeDisabled();
      await minutes.fill('195');
      await click('Garder dans cet onglet');
      await text('En attente · Aucun pointage envoyé');
      await capture('hors-ligne');
      assert.equal(await storage(), false);
      assert.equal(writes.length, 0);
      await context.setOffline(false);
      await expect(button('Envoyer ce pointage')).toBeEnabled();
      assert.equal(read().revision, revision);
      assert.equal(writes.length, 0, 'No automatic upload when the network returns');
      await capture('reprise');
      await save('Envoyer ce pointage', 3, true);
      await click('Équipier A');
      await minutes.fill('180');
      await expect(button('Corriger la durée')).toBeDisabled();
      await study.getByRole('combobox', { name: 'Motif de correction' }).selectOption('pause');
      await capture('correction');
      await save('Corriger la durée', 4);
      await click('Équipier B');
      await click('3 h');
      await save('Valider le pointage', 5);
      await text(/264,00/);
      await capture('heures');
      await click('Dépôt');
      await save('Valider la commande fictive', 6);
      await text(/136,80/);
      await save('Réceptionner les 30 unités', 7);
      const quantity = study.getByRole('textbox', { name: 'Nombre de mécanismes' });
      await quantity.fill('31');
      await expect(button('Réserver les unités')).toBeDisabled();
      await quantity.fill('25');
      await save('Réserver les unités', 8);
      await expect(quantity).toHaveValue('25');
      await save('Sortir les unités', 9);
      await expect(quantity).toHaveValue('2');
      await text(/2 unités en surplus/);
      await capture('retour');
      await save('Rendre les unités', 10);
      await text(/104,88/);
      const counted = study.getByRole('textbox', { name: 'Quantité comptée' });
      await counted.fill('8');
      await expect(button('Valider l’inventaire')).toBeDisabled();
      await text(/Écart avec le dépôt/);
      await counted.fill('7');
      await save('Valider l’inventaire', 11);
      await capture('depot');
      await click('Clôture');
      await expect(button('Clôturer l’étude')).toBeDisabled();
      await absent(/Contribution directe/);
      await capture('pieces');
      for (const [doc, n] of [['FA-01', 12], ['BT-01', 13]]) {
        await expect(button('Valider ' + doc)).toBeDisabled();
        await study.getByRole('checkbox', { name: new RegExp(doc) }).check();
        await save('Valider ' + doc, n);
      }
      await expect(button('Clôturer l’étude')).toBeDisabled();
      await absent(/Contribution directe/);
      await study.getByRole('checkbox', { name: /Je confirme les heures/ }).check();
      await save('Clôturer l’étude', 14);
      await text(/7\s?298,02/);
      await capture('cloture');
      const consent = study.getByRole('checkbox', { name: /J’autorise cette simulation/ });
      await expect(button('Simuler la réception locale')).toBeDisabled();
      await consent.check();
      loseNextReply();
      await save('Simuler la réception locale', 15, true);
      await text('Simulation enregistrée · Aucun envoi externe');
      await consent.check();
      await click('Rejouer le même message');
      await text('Message déjà traité. Aucune nouvelle écriture.');
      await study.getByText('Voir le message exact').click();
      const contract = JSON.parse(await study.locator('pre').innerText());
      const transferId = createHash('sha256').update('devisia-central-test-v1|' + projectId + '|14').digest('hex');
      assert.deepEqual(contract, { schema: 'devisia.central.local/1', transferId, kind: 'site.closed', revision: 14,
        lines: [{ code: 'GO-01', quantity: '69.12', unit: 'm2' }, { code: 'DB-01', quantity: '16', unit: 'm2' },
          { code: 'EL-01', quantity: '23', unit: 'u' }] });
      await capture('simulation');
      await click('Bilan');
    }
    if (phase !== 'plan') {
      await text(/1\s?148,98/);
      await text(/194,62/);
      await text(/7\s?298,02/);
      await text(/\+41,02/);
      await capture('bilan');
      await click('Dépôt');
      await text(/Inventaire IC-01 · 7/);
      await capture('stock-final');
      await click('Clôture');
      await text('Simulation enregistrée · Aucun envoi externe');
      if (phase === 'reopen') {
        await capture('cloture');
        await study.getByText('Voir le message exact').click();
        await capture('simulation');
      }
      await click('Équipe');
      await capture('heures-finales');
      await click('Journal');
      await text(/Accord et simulation/);
      await capture('journal');
      await click('Plus anciennes');
      await text(/Correction · pause · Équipier A · 3 h/);
      await text(/Pointage · Équipier A · 3 h 15/);
      await capture('corrections');
    }
    const current = read();
    assert.equal(current.revision, phase === 'plan' ? 2 : 15);
    assert.deepEqual(current.quote, initial.quote);
    assert.deepEqual(current.base, initial.base);
    if (phase === 'work') {
      assert.deepEqual(current.stock, { physical: 7, reserved: 0 });
      assert.deepEqual(current.events.slice(2, 5).map(e => [e.action, e.payload.minutes, e.hourlyCents]),
        [['time', 195, 4600], ['correct', 180, 4600], ['time', 180, 4200]]);
      assert.equal(new Set(current.events.map(e => e.requestId)).size, 15);
    }
    assert.equal(writes.length, phase === 'plan' ? 3 : phase === 'work' ? 15 : 0);
    assert.equal(await storage(), false);
    const perf = await page.evaluate(() => ({
      heapBytes: performance.memory?.usedJSHeapSize ?? null,
      domReadyMs: Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd),
    }));
    deny();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(study).toHaveCount(0);
    await page.getByRole('tab', { name: 'Devis', exact: true }).click();
    await expect(page.getByText(/Coût constaté|Journal du chantier|Contribution directe|Pointage hors connexion/)).toHaveCount(0);
    assert.deepEqual(read(), current);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    return { phase, width, revision: current.revision, attempts: writes.length, deduplicated: true, elapsedMs: Date.now() - start,
      deniedHidden: true, externalRequestsSent: 0, inheritedFontRequestsBlocked: blockedFonts.length,
      browserStorageChecked: true, ...perf };
  } catch (error) {
    if (evidence) await page.screenshot({ path: join(evidence, width + '-failure-' + phase + '.png'), fullPage: true }).catch(() => undefined);
    console.error({ errors, unexpected, phase, width, attempts: writes.length });
    throw error;
  } finally { await context.close(); }
}

async function offlineSafety(browser, scenario) {
  const { context, errors, writes, unexpected, blockedFonts, before, page, deny } = await mount(browser, 390);
  const study = page.getByRole('region', { name: 'Suivi d’exécution', exact: true });
  const button = name => study.getByRole('button', { name, exact: true });
  const text = pattern => expect(study.getByText(pattern).first()).toBeVisible();
  const refresh = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const match = '**/rest/v1/rpc/get_erp_workspace';
  try {
    assert.equal(before.revision, 2);
    await page.goto(origin + '/project/' + projectId, { waitUntil: 'domcontentloaded', timeout: 180000 });
    const opener = study.getByRole('button', { name: /Suivi d’exécution/ });
    await opener.click({ timeout: 60000 });
    await button('Équipe').click();
    await text('Pointer la pose');
    await context.setOffline(true);
    await text('Pointage hors connexion');
    await study.getByRole('textbox', { name: 'Durée en minutes' }).fill('195');
    await button('Garder dans cet onglet').click();
    await text('En attente · Aucun pointage envoyé');
    if (scenario === 'stale' || scenario === 'readOnly') {
      const altered = structuredClone(before);
      if (scenario === 'stale') altered.fingerprint = (before.fingerprint[0] === 'a' ? 'b' : 'a').repeat(64);
      else {
        altered.canSave = false;
        altered.controls = { plan: false, time: false, stock: false, review: false, central: false };
      }
      await page.route(match, route => route.request().method() === 'OPTIONS' ? route.fallback() :
        route.fulfill({ json: altered, headers: { 'access-control-allow-origin': origin } }));
    }
    if (scenario === 'denied') deny();
    await context.setOffline(false);
    if (scenario === 'stale') {
      await text(/Le dossier a changé/);
      await button('Retour au chantier').click();
      await expect(opener).toBeVisible();
    } else if (scenario === 'readOnly') {
      await expect(opener).toBeVisible();
      if (await opener.getAttribute('aria-expanded') === 'false') await opener.click();
      await text('Lecture seule');
      await expect(button('Valider le pointage')).toHaveCount(0);
    } else {
      if (scenario === 'revokedLater') {
        await expect(button('Envoyer ce pointage')).toBeEnabled();
        deny();
        await refresh();
      }
      await expect(study).toHaveCount(0);
      // A repeated outage must never revive a draft after revocation.
      await context.setOffline(true);
      await page.waitForFunction(() => !navigator.onLine);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      await expect(study).toHaveCount(0, { timeout: 2500 });
    }
    await expect(button('Envoyer ce pointage')).toHaveCount(0);
    await expect(page.getByText(/En attente · Aucun pointage envoyé/)).toHaveCount(0);
    assert.deepEqual(read(), before);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(writes, []);
    return { scenario, attempts: 0, unchanged: true, externalRequestsSent: 0, blockedFonts: blockedFonts.length };
  } catch (error) {
    if (evidence) await page.screenshot({ path: join(evidence, 'failure-' + scenario + '.png'), fullPage: true }).catch(() => undefined);
    console.error({ scenario, errors, unexpected, attempts: writes.length });
    throw error;
  } finally { await context.close(); }
}

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const browser = await chromium.launch({ executablePath, channel: !executablePath && process.platform === 'win32' ? 'msedge' : undefined });
try {
  const runs = [await visit(browser, 1440, 'plan')];
  const safety = [];
  for (const scenario of ['stale', 'readOnly', 'denied', 'revokedLater']) safety.push(await offlineSafety(browser, scenario));
  runs.push(await visit(browser, 390, 'work'), await visit(browser, 1440, 'reopen'));
  const report = JSON.stringify({ runs, safety, PostgreSQL: 17, simulation: true, quoteUntouched: true, approved: 15,
    movements: { ordered: 30, issued: 25, returned: 2, physical: 7 }, actualCents: 114898 });
  if (evidence) await writeFile(join(evidence, 'result.json'), report);
  console.log(report);
} finally { await browser.close(); }
