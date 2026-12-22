// Interface rollback on the migrated database: candidate -> served front -> candidate, same origin,
// same data. The database is never rolled back: this is the documented procedure.
// Covers quotes, projects, library, PDF import, existing and accepted documents, jobs and members.
// With ROLLBACK_WORKSPACE_DB, the run starts one step earlier: served front on the database as it is
// before the V2.6 migrations, then the migrations, then the three interfaces above.
//
// Needs the disposable database left by `commercial-rehearse.py --workspace` and a checkout of the
// served front with its dependencies:
//   CONSOLIDATION_DB=devisia137_x_consolidation PGPORT=55457 node tests/rollback-journeys.e2e.mjs <served> <candidate>
//   ROLLBACK_WORKSPACE_DB=devisia137_x_workspace CONSOLIDATION_DB=devisia137_new_consolidation … (the second one is recreated)
// The served front may carry scripts/release/rollback/80a2740-jobs-list.patch, which keeps the job list
// of ordinary members. Without it that list is empty: a degraded screen, never a leak.
// Synthetic data only. Both interfaces run in development mode: they refuse a loopback service otherwise.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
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
const outsider = sessionOf('13700000-0000-4000-8000-000000000002', 'commercial-starter@example.test');
const database = process.env.CONSOLIDATION_DB ?? '';
const workspaceDatabase = process.env.ROLLBACK_WORKSPACE_DB ?? '';
const servedListsJobs = readFileSync(path.join(served, 'app/dashboard/jobs/page.tsx'), 'utf8').includes('list_organization_jobs');
const bridge = createBridge({
  database, appOrigin, apiPort, sessions: [owner, member, outsider],
  functions: { 'edit-estimate-command': (method) => (method === 'GET' ? [200, { function: 'edit-estimate-command', contract: 'quote-command-v1', ready: true }] : [500, {}]) },
});
const { asActor, callRpc, psql, query } = bridge;
const legacyProject = randomUUID();
const plain = (text) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ');

const project = randomUUID();
const [draft, accepted, legacy] = [randomUUID(), randomUUID(), randomUUID()];
const title = `Rénovation repli ${project.slice(0, 8)}`;
const fingerprint = (id) => query(`select to_jsonb(md5(to_jsonb(e)::text)) from public.estimates e where id='${id}';`);
const readQuote = (id) => query(`select to_jsonb(r) from (select revision,quote_status,total_ht,total_ttc,categories from public.estimates where id='${id}') r;`);

const administer = (...args) => execFileSync(process.env.COMMERCIAL_PSQL || 'psql', ['-X', '-qAt', '-w', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1',
  '-p', process.env.PGPORT || '55457', '-U', 'postgres', ...args], { windowsHide: true, encoding: 'utf8', timeout: 60_000, env: { ...process.env, PGCLIENTENCODING: 'UTF8' }, stdio: ['ignore', 'pipe', 'pipe'] });

/** A database as served today, with a member and a quote accepted before any V2.6 migration. */
async function prepareBeforeMigration() {
  assert(/^devisia137_[a-z0-9_]+_workspace$/.test(workspaceDatabase), 'ROLLBACK_WORKSPACE_DB must name a disposable workspace database');
  administer('-d', 'postgres', '-c', `drop database if exists ${database}`, '-c', `create database ${database} template ${workspaceDatabase}`);
  assert.equal(await query(`select to_jsonb(to_regprocedure('public.list_organization_jobs(uuid)') is null);`), true, 'The starting database is not migrated');
  await psql(`insert into public.organization_members(organization_id,user_id,role) values ('${BUSINESS}','${MEMBER}','member') on conflict do nothing;
    insert into public.feature_entitlements(tier_id,feature_key,enabled) select t.id,k,true from public.subscription_tiers t,
      unnest(array['job_management','purchase_tracking','time_tracking','cost_engine_basic']) k where t.name='business'
      on conflict (tier_id,feature_key) do update set enabled=true;
    insert into public.projects(id,title,description,organization_id,user_id,client_name)
      values ('${legacyProject}','Chantier ancien','Synthétique','${BUSINESS}','${BUSINESS}','Client Ancien');`);
  const categories = JSON.stringify([{ name: 'Lot 1', subtotal_ht: 1000, subtotal_tva: 200, subtotal_ttc: 1200, items: [{ poste: 'Ouvrage ancien', quantity: 10, unit: 'm²',
    unit_price_ht: 100, amount_ht: 1000, tva_percent: 20, tva_amount: 200, amount_ttc: 1200, materials_cost: 300, labor_cost: 400 }] }]);
  await psql(asActor(BUSINESS, `insert into public.estimates(id,project_id,organization_id,user_id,estimate_kind,quote_status,is_active,quote_title,categories,total_ht,total_tva,total_ttc,total_amount)
    values ('${legacy}','${legacyProject}','${BUSINESS}','${BUSINESS}','quote','draft',true,'Devis ancien','${categories}'::jsonb,1000,200,1200,1200);`));
  await callRpc('accept_estimate_and_create_job', { p_estimate_id: legacy }, BUSINESS);
}
function migrate() {
  const directory = path.join(candidate, 'supabase/migrations');
  const files = readdirSync(directory).filter((name) => /^2026122[12]\d{6}_/.test(name)).sort();
  assert.equal(files.length, 6, 'Six V2.6 migrations');
  for (const file of files) administer('-1', '-d', database, '-f', path.join(directory, file));
}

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
  // Each phase kills its dev server. A webpack cache written by a killed server can make the next one exit
  // while loading the Tailwind configuration (« require is not defined »), so every phase compiles afresh.
  rmSync(path.join(directory, '.next', 'dev'), { recursive: true, force: true });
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
const openPages = () => Promise.all([owner, member, outsider].map(async (session) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 900 }, hasTouch: true });
    await context.addInitScript((value) => localStorage.setItem('sb-127-auth-token', JSON.stringify(value)), session);
    const page = await context.newPage();
    page.setDefaultTimeout(120_000);
    page.on('dialog', (dialog) => dialog.accept());
    return page;
}));
// The company is named: a member of several companies would otherwise land on another one, and an
// outsider asks for a company that is not theirs.
const openJobs = async (page) => {
  await page.goto(`${appOrigin}/dashboard/jobs?entreprise=${BUSINESS}`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Chantiers' }).first().waitFor();
  await page.getByText('Chargement des chantiers…').waitFor({ state: 'detached' });
};
const jobOf = async (estimate) => (await query(`select jsonb_agg(id) from public.jobs where source_estimate_id='${estimate}';`))[0];
const COSTS = /materials_cost|labor_cost|cost_price|budget_cents|planned_margin|material_cents|labor_cents/;

/** The served front as it runs today, before any migration: the reference for the member's access. */
async function phaseBeforeMigration() {
  const [ownerPage, memberPage, outsiderPage] = await openPages();
  const job = await jobOf(legacy);
  for (const page of [ownerPage, memberPage]) {
    await openJobs(page);
    await page.locator(`a[href="/dashboard/jobs/${job}"]`).waitFor();
  }
  await openJobs(outsiderPage);
  assert.equal(await outsiderPage.locator(`a[href="/dashboard/jobs/${job}"]`).count(), 0, 'another company sees no job');
  await Promise.all([ownerPage, memberPage, outsiderPage].map((page) => page.context().close()));
  console.log('OK repli, front servi avant migration : chantier visible du dirigeant et du collaborateur');
}

async function phase(label, isCandidate, expectedQuantity, nextQuantity) {
  const started = Date.now();
  const [ownerPage, memberPage, outsiderPage] = await openPages();
  const pageErrors = [];
  for (const page of [ownerPage, memberPage, outsiderPage]) page.on('pageerror', (error) => pageErrors.push(error.message));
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
  const job = await jobOf(accepted);
  const jobLink = (page) => page.locator(`a[href="/dashboard/jobs/${job}"]`);
  await ownerPage.goto(`${appOrigin}/dashboard/jobs`, { waitUntil: 'domcontentloaded' });
  await ownerPage.locator(`a[href="/dashboard/jobs/${job}"]`).waitFor();
  await ownerPage.goto(`${appOrigin}/dashboard/jobs/${job}`, { waitUntil: 'domcontentloaded' });
  await ownerPage.getByText('Marge initiale').waitFor();

  // A member reads the quote and receives no internal cost, whichever interface is served.
  bridge.control.responses = [];
  bridge.control.recordResponses = true;
  await openQuote(memberPage, accepted);
  assert((await preview(memberPage)).includes('412,50 €'), `${label}: member reads the document`);
  await openJobs(memberPage);
  await openJobs(outsiderPage);
  bridge.control.recordResponses = false;
  const listed = isCandidate || servedListsJobs;
  assert.equal(await jobLink(memberPage).count(), listed ? 1 : 0, `${label}: job list of an ordinary member`);
  if (listed) assert(/Vendu initial HT/.test(await jobLink(memberPage).textContent()), `${label}: the member reads the sale price`);
  assert.equal(await memberPage.getByText('Marge initiale').count(), 0, `${label}: no margin for an ordinary member`);
  assert.equal(await memberPage.getByText('Référence budgétaire indisponible.').count(), 0, `${label}: no false budget alert for a member`);
  assert.equal(await jobLink(outsiderPage).count(), 0, `${label}: another company sees no job`);
  assert(bridge.control.responses.some(({ path: name }) => name.endsWith('get_project_estimates_for_client')), `${label}: member responses observed`);
  const leaks = bridge.control.responses.filter(({ text }) => COSTS.test(text));
  assert.deepEqual(leaks.map((leak) => leak.path), [], `${label}: internal costs sent to a member`);

  // A named member sees the margin while the right lasts, and loses it at once.
  const setAccess = (allowed) => callRpc('set_internal_cost_access', { p_organization_id: BUSINESS, p_user_id: MEMBER, p_allowed: allowed }, BUSINESS);
  await setAccess(true);
  await openJobs(memberPage);
  await jobLink(memberPage).getByText('Marge initiale').waitFor();
  await setAccess(false);
  await openJobs(memberPage);
  assert.equal(await memberPage.getByText('Marge initiale').count(), 0, `${label}: margin withdrawn with the right`);

  assert.deepEqual(pageErrors, [], `${label}: page errors`);
  await Promise.all([ownerPage, memberPage, outsiderPage].map((page) => page.context().close()));
  console.log(`OK repli, ${label} : projet, import, bibliothèque, document accepté, brouillon, chantier, membre ${listed ? 'avec liste' : 'sans liste'}, membre habilité, autre entreprise (${Math.round((Date.now() - started) / 1000)} s)`);
}

try {
  await bridge.listen();
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined, headless: true });
  let legacyState;
  if (workspaceDatabase) {
    await prepareBeforeMigration();
    legacyState = await fingerprint(legacy);
    await start(served);
    await phaseBeforeMigration();
    await stop();
    migrate();
  }
  await prepare();
  const acceptedState = await fingerprint(accepted);
  for (const [label, directory, isCandidate, before, after] of [
    ['candidat', candidate, true, 25, 30], ['retour au front servi', served, false, 30, 40], ['retour au candidat', candidate, true, 40, 25],
  ]) {
    await start(directory);
    await phase(label, isCandidate, before, after);
    await stop();
  }
  assert.equal(await fingerprint(accepted), acceptedState, 'The accepted quote is identical after the three interfaces');
  if (legacyState) assert.equal(await fingerprint(legacy), legacyState, 'A quote accepted before the migration is identical at the end');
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
