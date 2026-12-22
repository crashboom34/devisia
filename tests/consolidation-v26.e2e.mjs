// V2.1 to V2.6 as one journey: a real browser, the real SQL chain, no simulated server rule.
// PDF import -> review -> draft -> library -> costs and quantities -> AI command -> margin ->
// radar -> copy to another project -> client PDF -> acceptance. Every amount below is written
// by hand, then compared with the screen, the database and the generated PDF.
//
// Needs the disposable database left by `commercial-rehearse.py --workspace`:
//   CONSOLIDATION_DB=devisia137_x_consolidation PGPORT=55457 node tests/consolidation-v26.e2e.mjs 360 390
// The bridge below only replaces authentication and the PostgREST transport. The model answer is canned.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { anonKey, BUSINESS, createBridge, MEMBER, openPilotFeatures, sessionOf } from './support/consolidation-bridge.mjs';

const root = path.resolve(import.meta.dirname, '..');
const playwrightEntry = process.env.PLAYWRIGHT_PATH
  ? pathToFileURL(path.join(process.env.PLAYWRIGHT_PATH, 'index.mjs')).href : 'playwright';
const { chromium } = await import(playwrightEntry);
const database = process.env.CONSOLIDATION_DB ?? '';
const appPort = Number(process.env.E2E_APP_PORT ?? 3116);
const apiPort = Number(process.env.E2E_API_PORT ?? 54340);
const appOrigin = `http://127.0.0.1:${appPort}`;
const widths = process.argv.slice(2).map(Number).filter(Boolean);
if (!widths.length) widths.push(360, 390, 768, 1440);
const screenshots = process.env.E2E_SCREENSHOT_DIR;

// ---- Synthetic PDF, same writer as quote-pdf-import.e2e.mjs, with a VAT column and two rates.
const WIN_ANSI = { '€': 0x80, '’': 0x92, '–': 0x96 };
const pdfString = (text) => Array.from(text, (char) => WIN_ANSI[char] ?? char.charCodeAt(0)).map((byte) =>
  byte === 0x28 || byte === 0x29 || byte === 0x5c ? `\\${String.fromCharCode(byte)}`
    : byte < 0x20 || byte > 0x7e ? `\\${byte.toString(8).padStart(3, '0')}` : String.fromCharCode(byte)).join('');
function buildPdf(cells) {
  const content = cells.map(([x, y, text]) => `BT /F1 9 Tf ${x} ${y} Td (${pdfString(text)}) Tj ET`).join('\n');
  const objects = [null, '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  let body = '%PDF-1.4\n';
  const offsets = [];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(body, 'latin1');
    body += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  return Buffer.from(`${body}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1');
}
const row = (y, poste, quantity, unit, price, vat, total) => [[40, y, poste], [300, y, quantity], [345, y, unit], [395, y, price], [450, y, vat], [500, y, total]];
const oldQuote = buildPdf([
  [40, 800, 'ENTREPRISE TEST BTP'], ...row(740, 'Désignation', 'Qté', 'U', 'PU HT', 'TVA', 'Total HT'),
  [40, 720, 'LOT 1 – DÉMOLITION'],
  ...row(700, 'Dépose carrelage', '25', 'm²', '15,00', '10 %', '375,00'),
  ...row(680, 'Évacuation des gravats', '1', 'forfait', '250,00', '20 %', '250,00'),
  [40, 650, 'LOT 2 – FINITIONS'],
  ...row(630, 'Pose carrelage', '25', 'm²', '52,00', '10 %', '1 300,00'),
  ...row(610, 'Plinthes', '18', 'ml', '9,50', '20 %', '171,00'),
  [40, 560, 'Total HT'], [500, 560, '2 096,00'], [40, 545, 'TVA'], [500, 545, '251,70'], [40, 530, 'Total TTC'], [500, 530, '2 347,70'],
]);

// ---- Canned model answer, applied by the real deterministic module in the browser.
const cannedProposal = {
  success: true, promptVersion: 'quote-command-v1', correlationId: 'corr-consolidation', clarifications: [], rejected: [],
  summary: 'Dépose à 30 m², pose +8 %, raccordement WC, remise 10 %.',
  operations: [
    { type: 'update_line', line: 'L1.1', changes: { quantity: 30 }, reason: 'Demandé' },
    { type: 'adjust_price', lines: ['L2.1'], percent: 8, reason: 'Demandé' },
    { type: 'add_line', category: { newName: 'Plomberie' }, poste: 'Raccordement WC', description: '', quantity: 1, unit: 'u', unitPriceHt: null, tvaPercent: null, reason: 'Demandé' },
    { type: 'set_discount', percent: 10, reason: 'Demandé' },
  ],
};

const control = { ai: [], commandAvailable: true };
const owner = sessionOf(BUSINESS, 'commercial-business@example.test');
const member = sessionOf(MEMBER, 'commercial-member@example.test');
const bridge = createBridge({
  database, appOrigin, apiPort, sessions: [owner, member],
  functions: {
    'edit-estimate-command': (method, body) => {
      if (method === 'GET') return control.commandAvailable ? [200, { function: 'edit-estimate-command', contract: 'quote-command-v1', ready: true }] : [404, { code: 'NOT_FOUND' }];
      control.ai.push(body);
      return [200, { ...cannedProposal, estimateId: body.estimateId, revision: body.revision }];
    },
  },
});
const { apiOrigin, psql, asActor, query } = bridge;

const plain = (text) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ');
const readQuote = (id) => query(`select to_jsonb(r) from (select quote_status,is_active,revision,quote_title,client_name,project_address,project_id,
  total_ht,total_tva,total_ttc,total_amount,discount_percent,discount_amount,categories,
  (select (coalesce(sum(unit_cost_cents*quantity) filter (where category='material'),0)+coalesce(sum(hourly_cost_cents) filter (where category='labor'),0))/100.0 from public.quote_cost_items c where c.estimate_id=e.id) as planned_cost,
  (select count(*) from public.quote_cost_items c where c.estimate_id=e.id and source='estimate-unallocated') as uncosted
  from public.estimates e where id='${id}') r;`);
function checkTotals(quote, expected, label) {
  for (const [name, value] of Object.entries(expected)) assert.equal(Number(quote[name]), value, `${label}: ${name}`);
}

let browser;
async function journey(width) {
  const started = Date.now();
  const [project, target] = [randomUUID(), randomUUID()];
  await psql(asActor(BUSINESS, `insert into public.projects(id,title,description,organization_id,user_id,client_name,client_address) values
    ('${project}','Salle de bains ${width}','Synthétique','${BUSINESS}','${BUSINESS}','Client Source','1 rue Source'),
    ('${target}','Villa cible ${width}','Synthétique','${BUSINESS}','${BUSINESS}','Client Cible','8 avenue Cible');`));
  const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: width < 1024 });
  await context.addInitScript((value) => {
    localStorage.setItem('sb-127-auth-token', JSON.stringify(value));
    window.print = () => { window.printCalls = (window.printCalls ?? 0) + 1; };
  }, owner);
  const page = await context.newPage();
  page.setDefaultTimeout(45_000);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('dialog', (dialog) => dialog.accept());
  const desktop = width >= 1024;
  const small = new Map();

  const checkLayout = async (stage) => {
    const state = await page.evaluate(() => ({
      page: document.documentElement.scrollWidth,
      small: [...document.querySelectorAll('.estimate-workspace input, .estimate-workspace button, [role="dialog"] input, [role="dialog"] button, [role="dialog"] select')]
        .filter((node) => node.checkVisibility() && !['checkbox', 'file'].includes(node.type))
        .map((node) => [node.getAttribute('aria-label') || node.id || node.textContent.trim(), Math.round(node.getBoundingClientRect().height)])
        .filter(([, height]) => height > 1 && height < 44),
    }));
    if (screenshots) await page.screenshot({ path: path.join(screenshots, `consolidation-${width}-${stage}.png`), fullPage: true });
    assert(state.page <= width + 1, `${width}px ${stage}: horizontal overflow (${state.page})`);
    if (!desktop) for (const [name, height] of state.small) small.set(name.replace(/\d+[-.]\d+/, 'n').replace(/-[0-9a-f-]{36}/, ''), height);
  };
  const field = (kind, category, item) => {
    const line = `${category + 1}.${item + 1}`;
    if (kind === 'materials') return page.locator(`[aria-label="Coût matériaux, ligne ${line}"]:visible`);
    if (kind === 'labor') return page.locator(`[aria-label="Coût main-d’œuvre, ligne ${line}"]:visible`);
    if (!desktop) return page.locator(`#${kind}-${category}-${item}`);
    return page.locator(`[aria-label="${{ quantity: 'Quantité', price: 'Prix unitaire HT' }[kind]}, ligne ${line}"]:visible`);
  };
  // Lots open one at a time: open the one that holds the field, as a user would.
  const openLot = async (category) => {
    if (await field('quantity', category, 0).count()) return;
    await page.locator('.estimate-workspace button:has(h3)').nth(category).click();
    await field('quantity', category, 0).waitFor();
  };
  const fill = async (kind, category, item, value) => {
    await openLot(category);
    await field(kind, category, item).fill(String(value));
  };
  const margin = page.getByRole('region', { name: 'Marge prévisionnelle' });
  const expectMargin = async (...values) => {
    const text = plain(await margin.textContent());
    for (const value of values) assert(text.includes(value), `${width}px margin lacks « ${value} »: ${text}`);
  };
  const openQuote = async (projectId, estimateId) => {
    await page.goto(`${appOrigin}/project/${projectId}?devis=${estimateId}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Exporter PDF' }).waitFor({ timeout: 120_000 });
  };
  const edit = async () => {
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).waitFor();
  };
  const save = async (estimateId, revision) => {
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.getByRole('button', { name: 'Modifier', exact: true }).waitFor({ timeout: 60_000 });
    const quote = await readQuote(estimateId);
    assert(quote.revision > revision, `${width}px: the save must advance the revision`);
    return quote;
  };

  // 1-3. Import, review, correct, save the draft. A double click must not create two quotes.
  await page.goto(`${appOrigin}/project/${project}`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Devis', exact: true }).click({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Importer un devis PDF' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Fichier PDF').setInputFiles({ name: 'ancien-devis.pdf', mimeType: 'application/pdf', buffer: oldQuote });
  await dialog.getByText('Concorde avec le total HT imprimé sur le PDF.').waitFor();
  await dialog.getByLabel('Quantité, lot 1, ligne 1').fill('27,5');
  await dialog.getByLabel('Prix unitaire HT, lot 2, ligne 2').fill('9,55');
  await dialog.getByText(/^Écart de/).waitFor();
  await dialog.getByText(/Corrigée par vous : 412,50.€ · le PDF indique 375,00.€/).waitFor();
  assert(plain(await dialog.getByText(/^Total recalculé/).textContent()).includes('2 134,40 € HT · 2 390,03 € TTC'), `${width}px: import total`);
  await checkLayout('1-import');
  await dialog.getByRole('button', { name: 'Créer le devis brouillon' }).dblclick();
  await dialog.waitFor({ state: 'detached' });
  const imported = await query(`select jsonb_agg(id) from public.estimates where project_id='${project}';`);
  assert.equal(imported.length, 1, `${width}px: one quote per import`);
  const [quoteId] = imported;
  let quote = await readQuote(quoteId);
  checkTotals(quote, { total_ht: 2134.4, total_tva: 255.63, total_ttc: 2390.03, uncosted: 4, planned_cost: 0 }, 'import');
  assert.deepEqual(quote.categories.flatMap((lot) => lot.items.map((item) => [item.quantity, item.unit, item.unit_price_ht, item.tva_percent])),
    [[27.5, 'm²', 15, 10], [1, 'forfait', 250, 20], [25, 'm²', 52, 10], [18, 'ml', 9.55, 20]]);

  // 4. Library assembly in the draft; four imported lines have no cost, so no margin is claimed.
  await openQuote(project, quoteId);
  await edit();
  await openLot(1);
  await page.getByRole('button', { name: 'Ajouter un ouvrage dans LOT 2 – FINITIONS' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByText('Peinture murs', { exact: true }).click();
  await dialog.getByLabel(/^Quantité/).fill('40');
  await checkLayout('2-bibliotheque');
  await dialog.getByRole('button', { name: 'Insérer dans LOT 2 – FINITIONS' }).click();
  await dialog.waitFor({ state: 'detached' });
  await expectMargin('Marge non calculable : 4 lignes sans coût, pour 2 134,40 € HT.');
  quote = await save(quoteId, quote.revision);
  checkTotals(quote, { total_ht: 3414.4, total_tva: 383.63, total_ttc: 3798.03, planned_cost: 800, uncosted: 4 }, 'library');

  // 5 and 7. Internal costs, then quantity, price and discount. A half-entered cost stays unknown.
  await edit();
  await page.getByRole('tab', { name: 'Rentabilité' }).click();
  await fill('materials', 0, 0, 50);
  await expectMargin('Marge non calculable : 4 lignes');
  await fill('labor', 0, 0, 200);
  await expectMargin('Marge non calculable : 3 lignes');
  for (const [category, item, materials, labor] of [[0, 1, 120, 0], [1, 0, 500, 400], [1, 1, 60, 30]]) {
    await fill('materials', category, item, materials);
    await fill('labor', category, item, labor);
  }
  await expectMargin('3 414,40 €', '2 160,00 €', '1 254,40 €', '36,7 %');
  await fill('quantity', 1, 0, 30);
  await fill('price', 1, 1, 11);
  await page.locator('#estimate-discount').fill('5');
  await expectMargin('3 515,47 €', '2 340,00 €', '1 175,47 €', '33,4 %', '50,2 %', '185,03 €');
  await checkLayout('3-couts-et-marge');
  bridge.control.failNextSave = true;
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.getByText(/Erreur lors de la sauvegarde/).first().waitFor();
  assert.equal(await field('quantity', 1, 0).inputValue(), '30', `${width}px: a failed save must keep the input`);
  quote = await save(quoteId, quote.revision);
  checkTotals(quote, { total_ht: 3700.5, total_tva: 414.85, total_ttc: 4115.35, discount_percent: 5, discount_amount: 205.77, planned_cost: 2340, uncosted: 0 }, 'edit');

  // 6. AI command: nothing is written before the user applies and saves.
  await page.getByRole('button', { name: 'Modifier avec l’IA' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Commande de modification du devis').fill('Passe la dépose à 30 m², augmente la pose de 8 %, ajoute un raccordement WC et une remise de 10 %.');
  await dialog.getByRole('button', { name: 'Proposer les modifications' }).click();
  await dialog.getByLabel('Prix unitaire HT à compléter (€)').fill('180');
  await dialog.getByLabel('TVA à compléter (%)').selectOption('10');
  const preview = plain(await dialog.textContent());
  assert(preview.includes('recalculés selon la quantité, à revoir') && /Marge prévisionnelle HT.*Non calculable/.test(preview), `${width}px preview: ${preview}`);
  await checkLayout('4-commande-ia');
  assert.equal((await readQuote(quoteId)).revision, quote.revision, 'A proposal writes nothing');
  await dialog.getByRole('button', { name: 'Appliquer au brouillon' }).click();
  await dialog.waitFor({ state: 'detached' });
  await expectMargin('Marge non calculable : 1 ligne sans coût, pour 180,00 € HT.');
  await page.getByRole('tab', { name: 'Rentabilité' }).click();
  await fill('materials', 2, 0, 60);
  await fill('labor', 2, 0, 40);
  await expectMargin('3 638,52 €', '2 462,73 €', '1 175,79 €');

  // 8. Radar: the missing exclusions are reported, then fixed by the author.
  const radar = page.getByRole('region', { name: 'Radar anti-oubli' });
  await radar.getByRole('button', { name: 'Contrôler avant envoi' }).click();
  await radar.getByText('Exclusions non précisées').waitFor();
  await checkLayout('5-radar');
  await page.locator('#estimate-options-not-included').fill('Reprise du réseau d’évacuation');
  quote = await save(quoteId, quote.revision);
  const finalTotals = { total_ht: 4042.8, total_tva: 449.08, total_ttc: 4491.88, total_amount: 4491.88, discount_percent: 10, discount_amount: 449.19, planned_cost: 2462.73, uncosted: 0 };
  checkTotals(quote, finalTotals, 'AI');

  // 9. Copy to another project and client; the source does not move.
  const fingerprint = () => query(`select to_jsonb(md5(to_jsonb(e)::text)) from public.estimates e where id='${quoteId}';`);
  const before = await fingerprint();
  await page.getByRole('button', { name: 'Dupliquer le devis' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Projet de destination').locator(`option[value="${target}"]`).waitFor({ state: 'attached' });
  await dialog.getByLabel('Projet de destination').selectOption(target);
  await checkLayout('6-duplication');
  await dialog.getByRole('button', { name: 'Créer le brouillon' }).dblclick();
  await page.waitForURL((url) => url.pathname === `/project/${target}`, { timeout: 60_000 });
  const copies = await query(`select jsonb_agg(id) from public.estimates where project_id='${target}';`);
  assert.equal(copies.length, 1, `${width}px: one copy`);
  const copy = await readQuote(copies[0]);
  checkTotals(copy, finalTotals, 'copy');
  assert.deepEqual([copy.quote_status, copy.client_name, copy.project_address], ['draft', 'Client Cible', '8 avenue Cible']);
  assert.equal(await fingerprint(), before, 'The source quote is unchanged');

  // 10. Client document of the copy: same amounts, no internal data, then the real PDF.
  await page.getByRole('button', { name: 'Exporter PDF' }).waitFor({ timeout: 60_000 });
  await page.getByRole('tab', { name: 'Devis client' }).click();
  await page.getByRole('region', { name: 'Aperçu du devis client' }).waitFor();
  assert.equal(await margin.count(), 0, 'No margin in the client view');
  await checkLayout('7-devis-client');
  await page.getByRole('button', { name: 'Exporter PDF' }).click();
  await page.waitForFunction(() => window.printCalls === 1);
  await page.evaluate(() => { // print() is synchronous in a browser: put back the state it saw.
    document.body.classList.add('client-estimate-printing');
    document.querySelector('.client-estimate-print').classList.add('client-estimate-print-active');
  });
  const pdf = await page.pdf({ format: 'A4', printBackground: true, ...(screenshots ? { path: path.join(screenshots, `consolidation-${width}-devis.pdf`) } : {}) });
  const { pages, text } = await readPdf(pdf);
  for (const value of ['4 042,80 €', '449,08 €', '449,19 €', '4 042,69 €', '3 594,80 €', '359,48 €', '448,00 €', '89,60 €', 'Client Cible', 'Peinture murs', 'Raccordement WC']) {
    assert(text.includes(value), `${width}px PDF lacks ${value}: ${text}`);
  }
  assert(!/marge|matériaux|main-d|déboursé|coût|2 462,73|1 175,79|272,73|1 080,00/i.test(text), `${width}px: internal data in the client PDF: ${text}`);

  // Acceptance: the quote is frozen, its amounts do not move, the copy stays a draft.
  await openQuote(project, quoteId);
  await page.getByRole('button', { name: 'Accepter et créer le chantier' }).click();
  await page.waitForURL(/\/dashboard\/jobs\//, { timeout: 60_000 });
  const job = page.url().match(/jobs\/([0-9a-f-]{36})/)[1];
  const accepted = await readQuote(quoteId);
  checkTotals(accepted, finalTotals, 'accepted');
  assert.equal(accepted.quote_status, 'accepted');
  assert.deepEqual(accepted.categories, quote.categories);
  assert.equal((await readQuote(copies[0])).quote_status, 'draft');
  await page.goto(`${appOrigin}/project/${project}?devis=${quoteId}`, { waitUntil: 'domcontentloaded' });
  const frozen = page.getByRole('button', { name: 'Devis figé' });
  await frozen.waitFor({ timeout: 60_000 });
  assert(await frozen.isDisabled(), 'An accepted quote cannot be edited');
  assert.equal(await page.getByRole('button', { name: 'Modifier avec l’IA' }).count(), 0, 'No AI command on an accepted quote');
  assert.deepEqual(pageErrors, [], `${width}px page errors`);
  await context.close();
  console.log(`OK ${width}px parcours complet en ${Math.round((Date.now() - started) / 1000)} s ; PDF ${pages} page(s)`
    + (small.size ? ` ; cibles < 44 px : ${[...small].map(([name, height]) => `${name} (${height})`).join(', ')}` : ''));
  return { project, quoteId, target, copyId: copies[0], job };
}

// Internal costs and margins: what a member receives over the network and sees, before, during and
// after a named access given by the owner. Then the AI command when its server function is absent.
async function confidentialityJourney(width, { project, quoteId, target, copyId, job }) {
  const open = async (session) => {
    const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: width < 1024 });
    await context.addInitScript((value) => localStorage.setItem('sb-127-auth-token', JSON.stringify(value)), session);
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);
    return page;
  };
  const shoot = async (page, stage) => {
    if (screenshots) await page.screenshot({ path: path.join(screenshots, `confidentialite-${width}-${stage}.png`), fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth);
    assert(overflow <= width + 1, `${width}px ${stage}: horizontal overflow (${overflow})`);
  };
  const openQuote = async (page, projectId, estimateId) => {
    await page.goto(`${appOrigin}/project/${projectId}?devis=${estimateId}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Exporter PDF' }).waitFor({ timeout: 120_000 });
  };
  const count = (page, role, name) => page.getByRole(role, { name }).count();
  const [ownerPage, memberPage] = [await open(owner), await open(member)];

  const memberSees = async (allowed) => {
    bridge.control.responses = [];
    bridge.control.recordResponses = true;
    await openQuote(memberPage, project, quoteId);
    assert.equal(await count(memberPage, 'tab', 'Rentabilité'), allowed ? 1 : 0, `${width}px member, allowed=${allowed}: profitability tab`);
    // An accepted quote opens on the client view, which never shows a margin.
    await memberPage.getByRole('tab', { name: 'Chiffrage', exact: true }).last().click();
    assert.equal(await count(memberPage, 'region', 'Marge prévisionnelle'), allowed ? 1 : 0, `${width}px member, allowed=${allowed}: margin panel`);
    assert.equal(await count(memberPage, 'button', /^(Modifier|Devis figé)/), 0, `${width}px: a member never edits`);
    await memberPage.goto(`${appOrigin}/dashboard/jobs?entreprise=${BUSINESS}`, { waitUntil: 'domcontentloaded' });
    await memberPage.locator(`a[href="/dashboard/jobs/${job}"]`).waitFor({ timeout: 120_000 });
    const card = plain(await memberPage.locator(`a[href="/dashboard/jobs/${job}"]`).textContent());
    assert(card.includes('Vendu initial HT') && card.includes('Marge initiale') === allowed, `${width}px member card, allowed=${allowed}: ${card}`);
    await shoot(memberPage, allowed ? '3-liste-autorise' : '1-liste-reserve');
    await memberPage.goto(`${appOrigin}/dashboard/jobs/${job}`, { waitUntil: 'domcontentloaded' });
    await memberPage.getByText(allowed ? /^Consultation seule/ : /données de rentabilité réservées/).waitFor({ timeout: 120_000 });
    assert.equal(await count(memberPage, 'button', /Enregistrer/), 0, `${width}px: a member records nothing`);
    await shoot(memberPage, allowed ? '4-chantier-autorise' : '2-chantier-reserve');
    bridge.control.recordResponses = false;
    const leaks = bridge.control.responses.filter(({ text }) => /materials_cost|labor_cost|cost_price|budget_cents|planned_margin|246273|2462\.73/.test(text));
    assert.equal(leaks.length > 0, allowed, `${width}px member, allowed=${allowed}: internal data in ${leaks.map((leak) => leak.path)}`);
  };
  const setAccess = async (allowed) => {
    await ownerPage.goto(`${appOrigin}/settings/parametres`, { waitUntil: 'domcontentloaded' });
    await ownerPage.getByRole('button', { name: /^Sécurité/ }).click({ timeout: 120_000 });
    const toggle = ownerPage.getByRole('switch', { name: /commercial-member@example\.test/ });
    await toggle.click();
    await ownerPage.getByText(allowed ? /^Accès accordé/ : /^Accès retiré/).waitFor();
    assert.equal(await toggle.getAttribute('aria-checked'), String(allowed));
    await shoot(ownerPage, allowed ? '5-droit-accorde' : '6-droit-retire');
  };
  await memberSees(false);
  await setAccess(true);
  await memberSees(true);
  await setAccess(false);
  await memberSees(false);

  await ownerPage.goto(`${appOrigin}/dashboard/jobs/${job}`, { waitUntil: 'domcontentloaded' });
  await ownerPage.getByText('Marge initiale').waitFor({ timeout: 120_000 });
  assert(plain(await ownerPage.locator('main, body').first().textContent()).includes('1 175,79 €'), `${width}px: planned margin of the job`);
  await ownerPage.getByRole('button', { name: 'Enregistrer le coût' }).waitFor();

  // The AI command appears only when the published function has answered.
  const aiCommand = ownerPage.getByRole('button', { name: 'Modifier avec l’IA' });
  await openQuote(ownerPage, target, copyId);
  await aiCommand.waitFor();
  control.commandAvailable = false;
  const probed = ownerPage.waitForResponse((response) => response.url().endsWith('/functions/v1/edit-estimate-command') && response.request().method() === 'GET');
  await openQuote(ownerPage, target, copyId);
  assert.equal((await probed).status(), 404);
  await ownerPage.getByRole('button', { name: 'Modifier', exact: true }).waitFor();
  assert.equal(await aiCommand.count(), 0, `${width}px: no AI command without its server function`);
  control.commandAvailable = true;
  await Promise.all([ownerPage.context().close(), memberPage.context().close()]);
  console.log(`OK ${width}px confidentialité et disponibilité de la commande IA`);
}

const { getDocument } = await import(pathToFileURL(createRequire(import.meta.url).resolve('pdfjs-dist/legacy/build/pdf.mjs')).href);
async function readPdf(buffer) {
  const document = await getDocument({ data: new Uint8Array(buffer), verbosity: 0 }).promise;
  let text = '';
  for (let number = 1; number <= document.numPages; number += 1) {
    const content = await (await document.getPage(number)).getTextContent();
    text += `${content.items.map((item) => item.str).join(' ')}\n`;
  }
  return { pages: document.numPages, text: plain(text).replace(/ +/g, ' ') };
}

await bridge.listen();
const next = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '-H', '127.0.0.1', '-p', String(appPort)], {
  cwd: root, env: { ...process.env, NODE_ENV: 'development', NEXT_PUBLIC_SUPABASE_URL: apiOrigin, NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey }, stdio: ['ignore', 'pipe', 'pipe'],
});
let nextLog = '';
for (const stream of [next.stdout, next.stderr]) stream.on('data', (chunk) => { nextLog += chunk; });

try {
  // The three features are opened for one organization with the audited commercial RPC.
  await psql(`insert into public.organization_members(organization_id,user_id,role) values ('${BUSINESS}','${MEMBER}','member') on conflict do nothing;`);
  await openPilotFeatures(bridge, 'Parcours de consolidation V2.6');
  const deadline = Date.now() + 240_000;
  for (;;) {
    if (next.exitCode !== null) throw new Error(`Next exited early (${next.exitCode})`);
    const ready = await fetch(`${appOrigin}/project/${randomUUID()}`, { signal: AbortSignal.timeout(120_000) }).catch(() => null);
    if (ready?.ok) break;
    if (Date.now() > deadline) throw new Error('Next did not become ready');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined, headless: true });
  for (const width of widths) await confidentialityJourney(width, await journey(width));
  const counts = new Map();
  for (const entry of bridge.control.requests) counts.set(entry, (counts.get(entry) ?? 0) + 1);
  console.log(`Requêtes : ${[...counts].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, count]) => `${name} ×${count}`).join(' | ')}`);
  assert.equal(control.ai.length, widths.length, 'One AI request per command');
  console.log('OK consolidation V2.6 e2e');
} catch (error) {
  console.error(error);
  if (screenshots && browser) {
    for (const context of browser.contexts()) for (const page of context.pages()) await page.screenshot({ path: path.join(screenshots, 'consolidation-echec.png'), fullPage: true }).catch(() => {});
  }
  console.error(nextLog.slice(-2_500));
  process.exitCode = 1;
} finally {
  await browser?.close();
  next.kill();
  bridge.close();
}
