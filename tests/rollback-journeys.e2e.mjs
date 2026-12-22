// Interface rollback on the migrated database: candidate -> served front -> candidate, same origin,
// same data. The database is never rolled back: this is the documented procedure.
// Covers quotes, projects, library, PDF import, existing and accepted documents, jobs and members.
//
// Needs the disposable database left by `commercial-rehearse.py --workspace` and a checkout of the
// served front with its dependencies:
//   CONSOLIDATION_DB=devisia137_x_consolidation PGPORT=55457 node tests/rollback-journeys.e2e.mjs <served> <candidate>
// Synthetic data only. Both interfaces run in development mode: they refuse a loopback service otherwise.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { anonKey, BUSINESS, createBridge, MEMBER, openPilotFeatures, sessionOf } from './support/consolidation-bridge.mjs';

const [served, candidate] = process.argv.slice(2).map((directory) => path.resolve(directory));
assert(served && candidate && served !== candidate, 'Give the served and candidate directories');
const { chromium } = await import(process.env.PLAYWRIGHT_PATH
  ? pathToFileURL(path.join(process.env.PLAYWRIGHT_PATH, 'index.mjs')).href : 'playwright');
const appPort = Number(process.env.E2E_APP_PORT ?? 3117);
const apiPort = Number(process.env.E2E_API_PORT ?? 54341);
const appOrigin = `http://127.0.0.1:${appPort}`;
const owner = sessionOf(BUSINESS, 'commercial-business@example.test');
const member = sessionOf(MEMBER, 'commercial-member@example.test');
const bridge = createBridge({
  database: process.env.CONSOLIDATION_DB ?? '', appOrigin, apiPort, sessions: [owner, member],
  functions: { 'edit-estimate-command': (method) => (method === 'GET' ? [200, { function: 'edit-estimate-command', contract: 'quote-command-v1', ready: true }] : [500, {}]) },
});
const { asActor, callRpc, psql, query } = bridge;
const plain = (text) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ');

const project = randomUUID();
const [draft, accepted] = [randomUUID(), randomUUID()];
const title = `Rénovation repli ${project.slice(0, 8)}`;
const fingerprint = (id) => query(`select to_jsonb(md5(to_jsonb(e)::text)) from public.estimates e where id='${id}';`);
const readQuote = (id) => query(`select to_jsonb(r) from (select revision,quote_status,total_ht,total_ttc,categories from public.estimates where id='${id}') r;`);

async function prepare() {
  await psql(`insert into public.organization_members(organization_id,user_id,role) values ('${BUSINESS}','${MEMBER}','member') on conflict do nothing;`);
  await openPilotFeatures(bridge, 'Répétition du repli V2.6');
  await psql(asActor(BUSINESS, `insert into public.projects(id,title,description,organization_id,user_id,client_name,client_address)
    values ('${project}','${title}','Synthétique','${BUSINESS}','${BUSINESS}','Client Repli','1 rue Source');`));
  const lines = [{ name: 'Démolition', items: [{ poste: 'Dépose carrelage', quantity: 25, unit: 'm²', unit_price_ht: 15, tva_percent: 10 }] }];
  for (const [id, name, digit] of [[draft, 'Brouillon importé', 'b'], [accepted, 'Devis accepté', 'c']]) {
    await callRpc('import_pdf_quote', { p_project_id: project, p_import_id: id, p_title: name, p_categories: lines,
      p_source: { file_name: `${name}.pdf`, page_count: 1, sha256: digit.repeat(64), document_total_ht: 375 } }, BUSINESS);
    // The owner enters the costs of the line: 100 € of materials, 150 € of labour.
    await psql(`set request.jwt.claims='{"sub":"${BUSINESS}","role":"authenticated"}';
      update public.estimates set categories = jsonb_set(categories,'{0,items,0}',(categories->0->'items'->0)||'{"materials_cost":100,"labor_cost":150}') where id='${id}';`);
  }
  await callRpc('accept_estimate_and_create_job', { p_estimate_id: accepted }, BUSINESS);
}

let next;
let log = '';
async function start(directory) {
  next = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '-H', '127.0.0.1', '-p', String(appPort)], {
    cwd: directory, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NODE_ENV: 'development', NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_SUPABASE_URL: bridge.apiOrigin, NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey },
  });
  log = '';
  for (const stream of [next.stdout, next.stderr]) stream.on('data', (chunk) => { log += chunk; });
  const deadline = Date.now() + 240_000;
  for (;;) {
    if (next.exitCode !== null) throw new Error(`Next exited early (${next.exitCode})`);
    const ready = await fetch(`${appOrigin}/auth/login`, { signal: AbortSignal.timeout(120_000) }).catch(() => null);
    if (ready?.ok) return;
    if (Date.now() > deadline) throw new Error('Next did not become ready');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
async function stop() {
  if (!next || next.exitCode !== null || next.signalCode !== null) return;
  const closed = once(next, 'exit');
  next.kill();
  await closed;
  // The dev server is a child of the process above: wait until the port is free again.
  while (await fetch(`${appOrigin}/auth/login`, { signal: AbortSignal.timeout(5_000) }).then(() => true, () => false)) {
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

let browser;
async function phase(label, isCandidate, expectedQuantity, nextQuantity) {
  const started = Date.now();
  const [ownerPage, memberPage] = await Promise.all([owner, member].map(async (session) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 900 }, hasTouch: true });
    await context.addInitScript((value) => localStorage.setItem('sb-127-auth-token', JSON.stringify(value)), session);
    const page = await context.newPage();
    page.setDefaultTimeout(120_000);
    page.on('dialog', (dialog) => dialog.accept());
    return page;
  }));
  const pageErrors = [];
  for (const page of [ownerPage, memberPage]) page.on('pageerror', (error) => pageErrors.push(error.message));
  const openQuote = async (page, id) => {
    await page.goto(`${appOrigin}/project/${project}?devis=${id}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Exporter PDF' }).waitFor();
  };
  const preview = async (page) => {
    await page.getByRole('tab', { name: 'Devis client' }).click();
    const document = page.getByRole('region', { name: 'Aperçu du devis client' });
    await document.waitFor();
    return plain(await document.textContent());
  };

  // Projects, then PDF import and library entries: in the candidate, absent from the served front.
  await ownerPage.goto(`${appOrigin}/project/${project}`, { waitUntil: 'domcontentloaded' });
  await ownerPage.getByRole('tab', { name: 'Devis', exact: true }).click();
  await ownerPage.getByText(title).first().waitFor();
  const importEntry = ownerPage.getByRole('button', { name: 'Importer un devis PDF' });
  if (isCandidate) await importEntry.waitFor(); else assert.equal(await importEntry.count(), 0, `${label}: no import entry`);
  const library = await ownerPage.goto(`${appOrigin}/dashboard/bibliotheque`, { waitUntil: 'domcontentloaded' });
  assert.equal(library.status(), isCandidate ? 200 : 404, `${label}: library page`);
  if (isCandidate) await ownerPage.getByText('Peinture murs', { exact: true }).first().waitFor();

  // Accepted document: readable, frozen, unchanged.
  const before = await fingerprint(accepted);
  await openQuote(ownerPage, accepted);
  assert(await ownerPage.getByRole('button', { name: 'Devis figé' }).isDisabled(), `${label}: accepted quote is frozen`);
  const acceptedText = await preview(ownerPage);
  assert(acceptedText.includes('Dépose carrelage') && acceptedText.includes('412,50 €'), `${label}: accepted document ${acceptedText}`);
  assert(!/marge|matériaux|main-d|déboursé/i.test(acceptedText), `${label}: internal data in the client document`);
  assert.equal(await fingerprint(accepted), before, `${label}: reading changes nothing`);

  // Imported draft: read, edited and saved. The internal costs survive a save by either interface.
  await openQuote(ownerPage, draft);
  const stored = await readQuote(draft);
  assert.equal(stored.categories[0].items[0].quantity, expectedQuantity, `${label}: quantity left by the previous interface`);
  await ownerPage.getByRole('button', { name: 'Modifier', exact: true }).click();
  await ownerPage.locator('#quantity-0-0').fill(String(nextQuantity));
  await ownerPage.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await ownerPage.getByRole('button', { name: 'Modifier', exact: true }).waitFor();
  const saved = await readQuote(draft);
  assert(saved.revision > stored.revision && saved.categories[0].items[0].quantity === nextQuantity && saved.total_ht === nextQuantity * 15, `${label}: draft saved`);
  const [line] = saved.categories[0].items;
  assert(typeof line.materials_cost === 'number' && typeof line.labor_cost === 'number', `${label}: costs lost on save`);

  // Jobs: the owner keeps the list and the detail.
  const [job] = await query(`select jsonb_agg(id) from public.jobs where source_estimate_id='${accepted}';`);
  await ownerPage.goto(`${appOrigin}/dashboard/jobs`, { waitUntil: 'domcontentloaded' });
  await ownerPage.locator(`a[href="/dashboard/jobs/${job}"]`).waitFor();
  await ownerPage.goto(`${appOrigin}/dashboard/jobs/${job}`, { waitUntil: 'domcontentloaded' });
  await ownerPage.getByText('Marge initiale').waitFor();

  // A member reads the quote and receives no internal cost, whichever interface is served.
  bridge.control.responses = [];
  bridge.control.recordResponses = true;
  await openQuote(memberPage, accepted);
  assert((await preview(memberPage)).includes('412,50 €'), `${label}: member reads the document`);
  await memberPage.goto(`${appOrigin}/dashboard/jobs`, { waitUntil: 'domcontentloaded' });
  await memberPage.getByRole('heading', { name: 'Chantiers' }).first().waitFor();
  await memberPage.getByText('Chargement des chantiers…').waitFor({ state: 'detached' });
  bridge.control.recordResponses = false;
  assert(bridge.control.responses.some(({ path: name }) => name.endsWith('get_project_estimates_for_client')), `${label}: member responses observed`);
  const leaks = bridge.control.responses.filter(({ text }) => /materials_cost|labor_cost|cost_price|budget_cents|planned_margin/.test(text));
  assert.deepEqual(leaks.map((leak) => leak.path), [], `${label}: internal costs sent to a member`);

  assert.deepEqual(pageErrors, [], `${label}: page errors`);
  await Promise.all([ownerPage.context().close(), memberPage.context().close()]);
  console.log(`OK repli, ${label} : projet, import, bibliothèque, document accepté, brouillon, chantier, membre (${Math.round((Date.now() - started) / 1000)} s)`);
}

try {
  await bridge.listen();
  await prepare();
  const acceptedState = await fingerprint(accepted);
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined, headless: true });
  for (const [label, directory, isCandidate, before, after] of [
    ['candidat', candidate, true, 25, 30], ['retour au front servi', served, false, 30, 40], ['retour au candidat', candidate, true, 40, 25],
  ]) {
    await start(directory);
    await phase(label, isCandidate, before, after);
    await stop();
  }
  assert.equal(await fingerprint(accepted), acceptedState, 'The accepted quote is identical after the three interfaces');
  console.log('OK repli étendu V2.6');
} catch (error) {
  console.error(error);
  console.error(log.slice(-2_500));
  process.exitCode = 1;
} finally {
  await browser?.close();
  await stop();
  bridge.close();
}
