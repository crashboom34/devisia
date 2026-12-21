// Assembly library end to end against a mock Supabase API.
// No real project, quote, library or database is involved.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const playwrightRoot = process.env.PLAYWRIGHT_PATH;
const browserExecutable = process.env.PLAYWRIGHT_CHROMIUM_PATH;

if (!playwrightRoot || !browserExecutable) {
  throw new Error('PLAYWRIGHT_PATH and PLAYWRIGHT_CHROMIUM_PATH are required.');
}

const { chromium } = await import(pathToFileURL(path.join(playwrightRoot, 'index.mjs')).href);
const appPort = Number(process.env.E2E_APP_PORT ?? 3110);
const apiPort = Number(process.env.E2E_API_PORT ?? 54334);
const appOrigin = `http://127.0.0.1:${appPort}`;
const apiOrigin = `http://127.0.0.1:${apiPort}`;
const anonKey = makeJwt({ role: 'anon', iss: 'supabase-demo' });
const ownerToken = makeJwt({ sub: 'owner-user', role: 'authenticated', exp: 4_102_444_800 });
const ORG_ID = '00000000-0000-4000-8000-000000000020';
const PROJECT_ID = '00000000-0000-4000-8000-000000000040';
const ESTIMATE_ID = '00000000-0000-4000-8000-000000000050';
const FAIENCE = '00000000-0000-4000-8000-000000000061';
const RAGREAGE = '00000000-0000-4000-8000-000000000062';

let entitled = true;
let costsVisible = true;
let radarEnabled = true;
const calls = { save: [], archive: [], list: 0, estimatePatch: [] };

function makeJwt(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.test`;
}

const now = new Date().toISOString();
const project = { id: PROJECT_ID, organization_id: ORG_ID, user_id: 'owner-user', title: 'Rénovation salle de bains', client_name: 'Client Test', client_address: '1 rue du Test, Paris', status: 'active', created_at: now };

const estimate = {
  id: ESTIMATE_ID, project_id: PROJECT_ID, organization_id: ORG_ID, revision: 3, scenario_type: 'standard', estimate_kind: 'quote',
  quote_status: 'draft', estimate_number: 'D-2026-0042', quote_title: 'Salle de bains', client_name: 'Client Test',
  categories: [{ name: 'Carrelage', description: '', items: [
    { cost_line_key: '1-1', poste: 'Receveur extra-plat', description: '90 × 120', quantity: 2, unit: 'u', unit_price_ht: 380, tva_percent: 10, amount_ht: 760, tva_amount: 76, amount_ttc: 836, materials_cost: 501, labor_cost: 180, cost_price: 681 },
  ], subtotal_ht: 760, subtotal_tva: 76, subtotal_ttc: 836 }],
  total_ht: 760, total_tva: 76, total_ttc: 836, total_amount: 836, discount_percent: 0, discount_amount: 0, deposit_required: 0, created_at: now,
};

let library = [
  { id: FAIENCE, name: 'Pose faïence murale', description: 'Colle et joints compris', unit: 'm²', unit_price_ht: '58.0000', tva_percent: '10.0', material_cost: '14.50', labor_minutes: '45.00', hourly_cost: '42.00', price_source: 'Facture fournisseur', price_observed_on: '2026-11-30', version: 2, archived: false },
  { id: RAGREAGE, name: 'Ragréage sol', description: '', unit: 'm²', unit_price_ht: '22.0000', tva_percent: '10.0', material_cost: null, labor_minutes: '20.00', hourly_cost: '42.00', price_source: null, price_observed_on: null, version: 1, archived: false },
];

function cors(extra = {}) {
  return {
    'access-control-allow-origin': appOrigin,
    'access-control-allow-headers': 'accept, accept-profile, authorization, apikey, content-profile, content-type, prefer, range, range-unit, x-client-info',
    'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'access-control-expose-headers': 'content-range',
    ...extra,
  };
}

function json(response, status, body) {
  response.writeHead(status, cors({ 'content-type': 'application/json' }));
  response.end(body === null ? '' : JSON.stringify(body));
}

function rows(request, response, list) {
  const single = String(request.headers.accept ?? '').includes('vnd.pgrst.object');
  if (single) return list.length ? json(response, 200, list[0]) : json(response, 406, { code: 'PGRST116', message: 'no rows' });
  return json(response, 200, list);
}

async function readBody(request) {
  let raw = '';
  for await (const chunk of request) raw += chunk;
  return raw ? JSON.parse(raw) : null;
}

function eqParam(url, name) {
  const value = url.searchParams.get(name);
  return value?.startsWith('eq.') ? value.slice(3) : null;
}

const denied = { code: '42501', message: 'Assembly library is not available' };

const mockApi = http.createServer(async (request, response) => {
  if (request.method === 'OPTIONS') return json(response, 204, null);
  const url = new URL(request.url, apiOrigin);
  const authorized = request.headers.authorization === `Bearer ${ownerToken}`;

  if (url.pathname === '/auth/v1/user') {
    return authorized
      ? json(response, 200, { id: 'owner-user', email: 'owner-user@example.test', role: 'authenticated', aud: 'authenticated' })
      : json(response, 401, { message: 'invalid token' });
  }
  if (url.pathname === '/rest/v1/rpc/list_quote_assemblies') {
    calls.list += 1;
    const body = await readBody(request);
    if (!entitled || body.p_organization_id !== ORG_ID) return json(response, 403, denied);
    return json(response, 200, library.filter((item) => !item.archived));
  }
  if (url.pathname === '/rest/v1/rpc/save_quote_assembly') {
    const body = await readBody(request);
    calls.save.push(body);
    if (!entitled) return json(response, 403, denied);
    if (library.some((item) => !item.archived && item.id !== body.p_assembly_id && item.name.toLowerCase() === body.p_name.toLowerCase())) {
      return json(response, 409, { code: '23505', message: 'duplicate key value violates unique constraint' });
    }
    const existing = library.find((item) => item.id === body.p_assembly_id);
    if (existing && existing.version !== body.p_expected_version) return json(response, 409, { code: '40001', message: 'stale' });
    const saved = {
      id: existing?.id ?? `00000000-0000-4000-8000-0000000001${String(calls.save.length).padStart(2, '0')}`,
      name: body.p_name, description: body.p_description ?? '', unit: body.p_unit,
      unit_price_ht: body.p_unit_price_ht, tva_percent: body.p_tva_percent,
      material_cost: body.p_material_cost, labor_minutes: body.p_labor_minutes, hourly_cost: body.p_hourly_cost,
      price_source: body.p_price_source, price_observed_on: body.p_price_observed_on,
      version: (existing?.version ?? 0) + 1, archived: false,
    };
    library = [...library.filter((item) => item.id !== saved.id), saved];
    return json(response, 200, saved);
  }
  if (url.pathname === '/rest/v1/rpc/archive_quote_assembly') {
    const body = await readBody(request);
    calls.archive.push(body);
    const existing = library.find((item) => item.id === body.p_assembly_id);
    if (!existing) return json(response, 403, denied);
    existing.archived = true;
    existing.version += 1;
    return json(response, 200, existing);
  }
  if (url.pathname === '/rest/v1/projects') {
    const id = eqParam(url, 'id');
    return rows(request, response, !id || id === PROJECT_ID ? [project] : []);
  }
  if (url.pathname === '/rest/v1/estimates' && request.method === 'PATCH') {
    calls.estimatePatch.push(await readBody(request));
    return rows(request, response, [{ id: ESTIMATE_ID }]);
  }
  if (url.pathname === '/rest/v1/estimates') return rows(request, response, [{ organization_id: ORG_ID }]);
  if (url.pathname === '/rest/v1/rpc/get_project_estimates_for_client') return json(response, 200, [estimate]);
  if (url.pathname === '/rest/v1/rpc/get_organization_entitlements') {
    return json(response, 200, [
      { tier: 'business', feature_key: 'cost_engine_basic', enabled: costsVisible, limits: null },
      { tier: 'business', feature_key: 'library_assemblies', enabled: entitled, limits: null },
      { tier: 'business', feature_key: 'quote_gap_review', enabled: radarEnabled, limits: null },
    ]);
  }
  if (url.pathname === '/rest/v1/rpc/get_ai_client_settings') return json(response, 200, { show_model_names: false });
  if (url.pathname === '/rest/v1/organization_members') return rows(request, response, [{ role: 'owner', organization_id: ORG_ID }]);
  if (url.pathname === '/rest/v1/organizations') return rows(request, response, [{ id: ORG_ID, name: 'Entreprise Test' }]);
  if (url.pathname.startsWith('/rest/v1/')) return json(response, 200, []);
  return json(response, 404, { message: `Unhandled mock path: ${url.pathname}` });
});

await new Promise((resolve, reject) => {
  mockApi.once('error', reject);
  mockApi.listen(apiPort, '127.0.0.1', resolve);
});

const nextProcess = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '-H', '127.0.0.1', '-p', String(appPort)], {
  cwd: root,
  env: { ...process.env, NODE_ENV: 'development', NEXT_PUBLIC_SUPABASE_URL: apiOrigin, NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let nextLog = '';
nextProcess.stdout.on('data', (chunk) => { nextLog += chunk.toString(); });
nextProcess.stderr.on('data', (chunk) => { nextLog += chunk.toString(); });

async function waitForApp() {
  const deadline = Date.now() + 300_000;
  while (Date.now() < deadline) {
    if (nextProcess.exitCode !== null) throw new Error(`Next exited early (${nextProcess.exitCode}).\n${nextLog}`);
    try {
      const response = await fetch(`${appOrigin}/auth/login`, { signal: AbortSignal.timeout(10_000) });
      if (response.ok) return;
    } catch { /* server still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Next did not become ready.\n${nextLog}`);
}

const storedSession = {
  access_token: ownerToken, refresh_token: 'refresh-owner', expires_in: 2_000_000_000, expires_at: 4_102_444_800, token_type: 'bearer',
  user: { id: 'owner-user', email: 'owner-user@example.test', role: 'authenticated', aud: 'authenticated' },
};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function openPage(viewport, target) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript((value) => { localStorage.setItem('sb-127-auth-token', JSON.stringify(value)); }, storedSession);
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(`${appOrigin}${target}`, { waitUntil: 'domcontentloaded' });
  return { context, page, pageErrors };
}

async function startEditing(page) {
  const edit = page.getByRole('button', { name: 'Modifier', exact: true });
  await edit.waitFor({ timeout: 240_000 });
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Modifier' && !button.disabled), null, { timeout: 60_000 });
  await edit.click();
}

const screenshots = process.env.E2E_SCREENSHOT_DIR;
let browser;
try {
  await waitForApp();
  browser = await chromium.launch({ executablePath: browserExecutable, headless: true });

  // Desktop: insert a complete assembly, then save the quote with its internal costs.
  const desktop = await openPage({ width: 1280, height: 900 }, `/project/${PROJECT_ID}?devis=${ESTIMATE_ID}`);
  await startEditing(desktop.page);
  await desktop.page.getByRole('button', { name: 'Ajouter un ouvrage dans Carrelage' }).click();
  const picker = desktop.page.getByRole('dialog');
  await picker.getByText('Pose faïence murale').waitFor({ timeout: 30_000 });
  await picker.getByText('Coûts incomplets : la ligne sera insérée sans coût interne.').waitFor();
  await picker.getByLabel('Rechercher').fill('faience');
  assert(await picker.getByText('Ragréage sol').count() === 0, 'Accent-insensitive search must filter out Ragréage.');
  await picker.getByText('Pose faïence murale').click();
  await picker.getByLabel(/^Quantité/).fill('12.5');
  await picker.getByText('Montant de la ligne : 725,00 € HT').waitFor();
  if (screenshots) await desktop.page.screenshot({ path: path.join(screenshots, 'bibliotheque-insertion-desktop.png') });
  await picker.getByRole('button', { name: 'Insérer dans Carrelage' }).click();
  await picker.waitFor({ state: 'detached', timeout: 10_000 });
  // Live forecast margin: 1 485 € sold, 681 + 575 € of costs.
  const margin = desktop.page.getByRole('region', { name: 'Marge prévisionnelle' });
  await margin.getByText('229,00 €').waitFor({ timeout: 10_000 });
  const marginText = (await margin.textContent()).replace(/[\u00a0\u202f]/g, ' ');
  assert(marginText.includes('1 256,00 €') && marginText.includes('15,4 %') && marginText.includes('18,2 %'), `Unexpected margin panel: ${marginText}`);
  if (screenshots) await margin.screenshot({ path: path.join(screenshots, 'marge-temps-reel-desktop.png') });
  await desktop.page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await desktop.page.waitForFunction(() => true);
  const deadline = Date.now() + 30_000;
  while (!calls.estimatePatch.length && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 200));
  assert(calls.estimatePatch.length === 1, 'The quote must be saved once.');
  const savedItems = calls.estimatePatch[0].categories[0].items;
  const inserted = savedItems.find((item) => item.poste === 'Pose faïence murale');
  assert(savedItems.length === 2 && inserted, `Inserted line missing: ${JSON.stringify(savedItems)}`);
  assert(inserted.quantity === 12.5 && inserted.amount_ht === 725 && inserted.materials_cost === 181.25 && inserted.labor_cost === 393.75
    && inserted.cost_price === 575 && inserted.cost_line_key.startsWith('new-'), `Inserted line is wrong: ${JSON.stringify(inserted)}`);
  assert(calls.estimatePatch[0].total_ht === 1485, `Totals must include the new line: ${calls.estimatePatch[0].total_ht}`);
  assert(desktop.pageErrors.length === 0, `Page errors: ${desktop.pageErrors.join(' | ')}`);
  await desktop.context.close();

  // Desktop: save an existing line as a new assembly; the quote is not touched.
  const fromLine = await openPage({ width: 1280, height: 900 }, `/project/${PROJECT_ID}?devis=${ESTIMATE_ID}`);
  await startEditing(fromLine.page);
  await fromLine.page.getByRole('button', { name: 'Enregistrer une ligne comme ouvrage' }).click();
  await fromLine.page.getByRole('dialog').getByRole('button', { name: 'Continuer' }).click();
  const editor = fromLine.page.getByRole('dialog', { name: 'Nouvel ouvrage' });
  await editor.waitFor({ timeout: 10_000 });
  assert(await editor.getByLabel('Nom de l’ouvrage').inputValue() === 'Receveur extra-plat', 'Name must be prefilled from the line.');
  assert(await editor.getByLabel('Matériaux (€)').inputValue() === '250.5', 'Material cost must be per unit.');
  await editor.getByText('Coûts incomplets : la marge ne sera pas calculée.').waitFor();
  await editor.getByText('90,00 € de main-d’œuvre par unité', { exact: false }).waitFor();
  await editor.getByLabel('Temps (minutes)').fill('120');
  await editor.getByLabel('Coût horaire (€/h)').fill('45');
  await editor.getByText('Taux de marque').waitFor();
  await editor.getByRole('button', { name: 'Ajouter à la bibliothèque' }).click();
  await editor.waitFor({ state: 'detached', timeout: 15_000 });
  const created = calls.save.at(-1);
  assert(created.p_assembly_id === null && created.p_expected_version === null && created.p_name === 'Receveur extra-plat'
    && created.p_material_cost === 250.5 && created.p_labor_minutes === 120 && created.p_hourly_cost === 45 && created.p_tva_percent === 10,
    `Unexpected save: ${JSON.stringify(created)}`);
  assert(calls.estimatePatch.length === 1, 'Saving an assembly must not save the quote.');
  // An incomplete assembly makes the margin non calculable instead of partial.
  await fromLine.page.getByRole('button', { name: 'Ajouter un ouvrage dans Carrelage' }).click();
  const second = fromLine.page.getByRole('dialog');
  await second.getByText('Ragréage sol').click();
  await second.getByLabel(/^Quantité/).fill('10');
  await second.getByRole('button', { name: 'Insérer dans Carrelage' }).click();
  const partial = fromLine.page.getByRole('region', { name: 'Marge prévisionnelle' });
  await partial.getByText('Marge non calculable : 1 ligne sans coût, pour 220,00 € HT.').waitFor({ timeout: 10_000 });
  assert(!(await partial.textContent()).includes('Taux de marque'), 'No margin rate may be shown when a cost is missing.');
  await fromLine.page.getByRole('tab', { name: 'Devis client' }).click();
  assert(await fromLine.page.getByRole('region', { name: 'Marge prévisionnelle' }).count() === 0, 'The client view must not show margins.');
  assert(fromLine.pageErrors.length === 0, `Page errors: ${fromLine.pageErrors.join(' | ')}`);
  await fromLine.context.close();

  // Mobile library page: list, duplicate name refused, edit with version, archive.
  const mobile = await openPage({ width: 390, height: 844 }, `/dashboard/bibliotheque?org=${ORG_ID}`);
  await mobile.page.getByRole('heading', { name: 'Pose faïence murale' }).waitFor({ timeout: 240_000 });
  await mobile.page.getByText('1 aux coûts incomplets', { exact: false }).waitFor();
  await mobile.page.getByRole('button', { name: 'Nouvel ouvrage' }).click();
  const creation = mobile.page.getByRole('dialog', { name: 'Nouvel ouvrage' });
  await creation.getByLabel('Nom de l’ouvrage').fill('pose faïence murale');
  await creation.getByLabel('Prix HT par unité (€)').fill('60');
  await creation.getByRole('button', { name: 'Ajouter à la bibliothèque' }).click();
  await creation.getByText('Un ouvrage actif porte déjà ce nom.').waitFor({ timeout: 15_000 });
  const box = await creation.boundingBox();
  assert(box && box.x >= 0 && box.x + box.width <= 390, `Editor overflows the phone width: ${JSON.stringify(box)}`);
  if (screenshots) await mobile.page.screenshot({ path: path.join(screenshots, 'bibliotheque-doublon-mobile.png') });
  await creation.getByRole('button', { name: 'Annuler' }).click();
  await mobile.page.getByRole('button', { name: 'Modifier Pose faïence murale' }).click();
  const edition = mobile.page.getByRole('dialog', { name: 'Modifier l’ouvrage' });
  assert(await edition.getByLabel('Prix HT par unité (€)').inputValue() === '58', 'Edition must prefill the current price.');
  await edition.getByLabel('Prix HT par unité (€)').fill('61');
  await edition.getByRole('button', { name: 'Enregistrer' }).click();
  await edition.waitFor({ state: 'detached', timeout: 15_000 });
  const update = calls.save.at(-1);
  assert(update.p_assembly_id === FAIENCE && update.p_expected_version === 2 && update.p_unit_price_ht === 61, `Unexpected update: ${JSON.stringify(update)}`);
  await mobile.page.getByText('61,00 € HT / m²').waitFor();
  await mobile.page.getByRole('button', { name: 'Archiver Ragréage sol' }).click();
  await mobile.page.getByRole('heading', { name: 'Ragréage sol' }).waitFor({ state: 'detached', timeout: 15_000 });
  assert(calls.archive.length === 1 && calls.archive[0].p_expected_version === 1, `Unexpected archive: ${JSON.stringify(calls.archive)}`);
  if (screenshots) await mobile.page.screenshot({ path: path.join(screenshots, 'bibliotheque-liste-mobile.png'), fullPage: true });
  assert(mobile.pageErrors.length === 0, `Page errors: ${mobile.pageErrors.join(' | ')}`);
  await mobile.context.close();

  // Without the entitlement: no picker in the quote, and the page explains why.
  entitled = false;
  costsVisible = false;
  radarEnabled = false;
  const closed = await openPage({ width: 1280, height: 900 }, `/project/${PROJECT_ID}?devis=${ESTIMATE_ID}`);
  await startEditing(closed.page);
  await closed.page.getByRole('button', { name: 'Ajouter une ligne dans Carrelage' }).waitFor();
  assert(await closed.page.getByRole('button', { name: 'Ajouter un ouvrage dans Carrelage' }).count() === 0, 'Picker must be hidden without the entitlement.');
  assert(await closed.page.getByRole('region', { name: 'Marge prévisionnelle' }).count() === 0, 'Margins require cost_engine_basic.');
  assert(await closed.page.getByRole('region', { name: 'Radar anti-oubli' }).count() === 0, 'The radar requires quote_gap_review.');
  await closed.page.goto(`${appOrigin}/dashboard/bibliotheque?org=${ORG_ID}`, { waitUntil: 'domcontentloaded' });
  await closed.page.getByText('Bibliothèque non disponible').waitFor({ timeout: 120_000 });
  assert(closed.pageErrors.length === 0, `Page errors: ${closed.pageErrors.join(' | ')}`);
  await closed.context.close();

  // Radar anti-oubli on a phone: on demand, decisions kept for this revision.
  radarEnabled = true;
  const radar = await openPage({ width: 390, height: 844 }, `/project/${PROJECT_ID}?devis=${ESTIMATE_ID}`);
  await startEditing(radar.page);
  const panel = radar.page.getByRole('region', { name: 'Radar anti-oubli' });
  await panel.getByRole('button', { name: 'Contrôler avant envoi' }).click();
  await panel.getByText('Exclusions non précisées').waitFor({ timeout: 10_000 });
  const radarText = await panel.textContent();
  assert(radarText.includes('Raccordements des appareils sanitaires') && radarText.includes('TVA réduite : justificatif client')
    && radarText.includes('4 points à examiner'), `Unexpected radar: ${radarText}`);
  await panel.getByRole('button', { name: 'Marquer non applicable : Exclusions non précisées' }).click();
  await panel.getByText('3 points à examiner, 1 traité ou non applicable.').waitFor();
  const radarBox = await panel.boundingBox();
  assert(radarBox && radarBox.x >= 0 && radarBox.x + radarBox.width <= 390, `Radar overflows the phone width: ${JSON.stringify(radarBox)}`);
  if (screenshots) await panel.screenshot({ path: path.join(screenshots, 'radar-mobile.png') });
  await radar.page.reload({ waitUntil: 'domcontentloaded' });
  await startEditing(radar.page);
  await radar.page.getByRole('region', { name: 'Radar anti-oubli' }).getByText('3 points à examiner, 1 traité ou non applicable.').waitFor({ timeout: 30_000 });
  await radar.page.locator('#quantity-0-0').fill('3');
  await radar.page.getByText('Le devis a changé depuis le dernier contrôle. Relancez-le pour mettre les points à jour.').waitFor({ timeout: 10_000 });
  assert(calls.estimatePatch.length === 1, 'The radar must never save the quote.');
  assert(radar.pageErrors.length === 0, `Page errors: ${radar.pageErrors.join(' | ')}`);
  await radar.context.close();

  console.log('quote-assemblies e2e: OK');
} catch (error) {
  console.error(nextLog.slice(-4_000));
  throw error;
} finally {
  await browser?.close();
  if (nextProcess.exitCode === null) {
    nextProcess.kill();
    await Promise.race([
      new Promise((resolve) => nextProcess.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 5_000)),
    ]);
  }
  await new Promise((resolve) => mockApi.close(resolve));
}
