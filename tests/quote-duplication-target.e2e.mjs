// Duplication of a quote into another project, end to end against a mock
// Supabase API. No real project, quote or database is involved.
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
const appPort = Number(process.env.E2E_APP_PORT ?? 3109);
const apiPort = Number(process.env.E2E_API_PORT ?? 54333);
const appOrigin = `http://127.0.0.1:${appPort}`;
const apiOrigin = `http://127.0.0.1:${apiPort}`;
const anonKey = makeJwt({ role: 'anon', iss: 'supabase-demo' });
const ownerToken = makeJwt({ sub: 'owner-user', role: 'authenticated', exp: 4_102_444_800 });
const ORG_ID = '00000000-0000-4000-8000-000000000020';
const SOURCE_PROJECT = '00000000-0000-4000-8000-000000000040';
const TARGET_PROJECT = '00000000-0000-4000-8000-000000000041';
const BARE_PROJECT = '00000000-0000-4000-8000-000000000042';
const ESTIMATE_ID = '00000000-0000-4000-8000-000000000050';

const rpcCalls = [];
let rpcMode = 'ok';

function makeJwt(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.test`;
}

const now = new Date().toISOString();
const projects = [
  { id: SOURCE_PROJECT, organization_id: ORG_ID, user_id: 'owner-user', title: 'Rénovation salle de bains', client_name: 'Ancien client', client_address: '1 rue du Test, Paris', status: 'active', created_at: now },
  { id: TARGET_PROJECT, organization_id: ORG_ID, user_id: 'owner-user', title: 'Villa Mer', client_name: 'Nouveau client', client_address: '8 avenue de la Mer, La Grande-Motte', status: 'active', created_at: now },
  { id: BARE_PROJECT, organization_id: ORG_ID, user_id: 'owner-user', title: 'Projet sans client', client_name: null, client_address: null, status: 'active', created_at: now },
];

const estimate = {
  id: ESTIMATE_ID, project_id: SOURCE_PROJECT, organization_id: ORG_ID, revision: 3, scenario_type: 'standard', estimate_kind: 'quote',
  quote_status: 'accepted', estimate_number: 'D-2026-0042', quote_title: 'Salle de bains', client_name: 'Ancien client',
  categories: [{ name: 'Carrelage', description: '', items: [{ cost_line_key: '1-1', poste: 'Pose carrelage', description: '', quantity: 30, unit: 'm²', unit_price_ht: 45, tva_percent: 10, amount_ht: 1350, tva_amount: 135, amount_ttc: 1485 }], subtotal_ht: 1350, subtotal_tva: 135, subtotal_ttc: 1485 }],
  total_ht: 1350, total_tva: 135, total_ttc: 1485, total_amount: 1485, discount_percent: 0, discount_amount: 0, created_at: now,
};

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

const mockApi = http.createServer(async (request, response) => {
  if (request.method === 'OPTIONS') return json(response, 204, null);
  const url = new URL(request.url, apiOrigin);
  const authorized = request.headers.authorization === `Bearer ${ownerToken}`;

  if (url.pathname === '/auth/v1/user') {
    return authorized
      ? json(response, 200, { id: 'owner-user', email: 'owner-user@example.test', role: 'authenticated', aud: 'authenticated' })
      : json(response, 401, { message: 'invalid token' });
  }
  if (url.pathname === '/rest/v1/rpc/duplicate_quote') {
    const body = await readBody(request);
    rpcCalls.push(body);
    if (rpcMode === 'missing') {
      return json(response, 404, { code: 'PGRST202', message: 'Could not find the function public.duplicate_quote(p_copy_id, p_source_id, p_target_project_id, p_title)' });
    }
    return json(response, 200, body.p_copy_id);
  }
  if (url.pathname === '/rest/v1/projects') {
    const id = eqParam(url, 'id');
    const organization = eqParam(url, 'organization_id');
    return rows(request, response, projects.filter((project) => (!id || project.id === id) && (!organization || project.organization_id === organization)));
  }
  if (url.pathname === '/rest/v1/estimates' && request.method === 'GET') {
    const id = eqParam(url, 'id');
    return rows(request, response, id === ESTIMATE_ID ? [{ organization_id: ORG_ID }] : []);
  }
  if (url.pathname === '/rest/v1/rpc/get_project_estimates_for_client') {
    const body = await readBody(request);
    return json(response, 200, body?.p_project_id === SOURCE_PROJECT ? [estimate] : []);
  }
  if (url.pathname === '/rest/v1/rpc/get_organization_entitlements') {
    return json(response, 200, [{ tier: 'business', feature_key: 'cost_engine_basic', enabled: true, limits: null }]);
  }
  if (url.pathname === '/rest/v1/rpc/get_ai_client_settings') return json(response, 200, { show_model_names: false });
  if (url.pathname === '/rest/v1/organization_members') return rows(request, response, [{ role: 'owner' }]);
  if (url.pathname === '/rest/v1/organizations') return rows(request, response, [{ name: 'Entreprise Test' }]);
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

async function openDialog(viewport) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript((value) => { localStorage.setItem('sb-127-auth-token', JSON.stringify(value)); }, storedSession);
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(`${appOrigin}/project/${SOURCE_PROJECT}?devis=${ESTIMATE_ID}`, { waitUntil: 'domcontentloaded' });
  const trigger = page.getByRole('button', { name: 'Dupliquer le devis' });
  await trigger.waitFor({ timeout: 240_000 });
  await trigger.click();
  const dialog = page.getByRole('dialog');
  const select = dialog.getByLabel('Projet de destination');
  await select.locator(`option[value="${TARGET_PROJECT}"]`).waitFor({ state: 'attached', timeout: 30_000 });
  return { context, page, pageErrors, dialog, select };
}

const screenshots = process.env.E2E_SCREENSHOT_DIR;
let browser;
try {
  await waitForApp();
  browser = await chromium.launch({ executablePath: browserExecutable, headless: true });

  // Desktop: an accepted quote becomes a draft of another project and client.
  const desktop = await openDialog({ width: 1280, height: 900 });
  const options = await desktop.select.locator('option').allTextContents();
  assert(options.length === 3 && options[0].startsWith('Même projet') && options.includes('Villa Mer · Nouveau client') && options.includes('Projet sans client'),
    `Unexpected destinations: ${options.join(' | ')}`);
  await desktop.select.selectOption(TARGET_PROJECT);
  await desktop.dialog.getByText('Le client et l’adresse du chantier viennent du projet choisi.', { exact: false }).waitFor();
  const recap = await desktop.dialog.locator('dl').textContent();
  assert(recap.includes('Villa Mer') && recap.includes('Nouveau client') && recap.includes('8 avenue de la Mer') && !recap.includes('Ancien client'),
    `Recap must show the target client only: ${recap}`);
  if (screenshots) await desktop.page.screenshot({ path: path.join(screenshots, 'duplication-autre-projet-desktop.png') });
  await desktop.dialog.getByRole('button', { name: 'Créer le brouillon' }).click();
  await desktop.page.waitForURL((url) => url.pathname === `/project/${TARGET_PROJECT}`, { timeout: 60_000 });
  assert(rpcCalls.length === 1, `One duplication call expected, got ${rpcCalls.length}.`);
  const sent = rpcCalls[0];
  assert(sent.p_source_id === ESTIMATE_ID && sent.p_target_project_id === TARGET_PROJECT && sent.p_title === 'Salle de bains — copie'
    && /^[0-9a-f-]{36}$/.test(sent.p_copy_id), `Unexpected call: ${JSON.stringify(sent)}`);
  assert(new URL(desktop.page.url()).searchParams.get('devis') === sent.p_copy_id, `The new draft must open: ${desktop.page.url()}`);
  assert(desktop.pageErrors.length === 0, `Page errors: ${desktop.pageErrors.join(' | ')}`);
  await desktop.context.close();

  // Same project keeps the historical three-argument call.
  const same = await openDialog({ width: 1280, height: 900 });
  await same.dialog.getByText('Un nouveau brouillon sera ajouté au même projet.').waitFor();
  await same.dialog.getByRole('button', { name: 'Créer le brouillon' }).click();
  await same.page.waitForURL((url) => url.searchParams.get('devis') === rpcCalls[1]?.p_copy_id, { timeout: 60_000 });
  assert(Object.keys(rpcCalls[1]).sort().join() === 'p_copy_id,p_source_id,p_title', `Same-project call changed: ${JSON.stringify(rpcCalls[1])}`);
  await same.context.close();

  // Mobile: the migration is not there yet; the copy fails cleanly.
  rpcMode = 'missing';
  const mobile = await openDialog({ width: 390, height: 844 });
  await mobile.select.selectOption(BARE_PROJECT);
  await mobile.dialog.getByText('Aucun client renseigné sur ce projet').waitFor();
  await mobile.dialog.getByRole('button', { name: 'Créer le brouillon' }).click();
  await mobile.dialog.getByText('La copie vers un autre projet n’est pas encore disponible. Dupliquez dans le même projet.').waitFor({ timeout: 30_000 });
  const box = await mobile.dialog.boundingBox();
  assert(box && box.x >= 0 && box.x + box.width <= 390, `Dialog overflows the phone width: ${JSON.stringify(box)}`);
  assert(new URL(mobile.page.url()).pathname === `/project/${SOURCE_PROJECT}`, 'A failed copy must stay on the source project.');
  if (screenshots) await mobile.page.screenshot({ path: path.join(screenshots, 'duplication-indisponible-mobile.png') });
  assert(mobile.pageErrors.length === 0, `Page errors: ${mobile.pageErrors.join(' | ')}`);
  await mobile.context.close();

  console.log('quote-duplication-target e2e: OK');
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
