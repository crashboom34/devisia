// "Modifier avec l'IA" end to end, against a mock Supabase API and a canned AI
// proposal: command, pending price, preview, apply to the draft editor, then the
// revision-guarded save. No model and no real project are involved.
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
const appPort = Number(process.env.E2E_APP_PORT ?? 3108);
const apiPort = Number(process.env.E2E_API_PORT ?? 54332);
const appOrigin = `http://127.0.0.1:${appPort}`;
const apiOrigin = `http://127.0.0.1:${apiPort}`;
const anonKey = makeJwt({ role: 'anon', iss: 'supabase-demo' });
const ownerToken = makeJwt({ sub: 'owner-user', role: 'authenticated', exp: 4_102_444_800 });
const ORG_ID = '00000000-0000-4000-8000-000000000020';
const PROJECT_ID = '00000000-0000-4000-8000-000000000040';
const ESTIMATE_ID = '00000000-0000-4000-8000-000000000050';
const REVISION = 7;

const commandRequests = [];
const estimatePatches = [];
let commandMode = 'proposal';
let memberRole = 'owner';
let aiRight = true;
let commandReady = true;

function makeJwt(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.test`;
}

function line(poste, quantity, unit, unitPriceHt, tvaPercent, key, internal = {}) {
  const amountHt = Math.round(quantity * unitPriceHt * 100) / 100;
  const tva = Math.round(amountHt * tvaPercent) / 100;
  return {
    cost_line_key: key, poste, description: `${poste} — description`, quantity, unit,
    unit_price_ht: unitPriceHt, tva_percent: tvaPercent, amount_ht: amountHt, tva_amount: tva,
    amount_ttc: Math.round((amountHt + tva) * 100) / 100, ...internal,
  };
}

const categories = [{
  name: 'Carrelage', description: 'Sols',
  items: [
    line('Fourniture carrelage', 30, 'm²', 25, 10, '1-1', { materials_cost: 600 }),
    line('Pose carrelage', 30, 'm²', 45, 10, '1-2', { labor_cost: 900 }),
  ],
  subtotal_ht: 2100, subtotal_tva: 210, subtotal_ttc: 2310,
}];

const estimate = {
  id: ESTIMATE_ID, project_id: PROJECT_ID, revision: REVISION, scenario_type: 'standard', estimate_kind: 'quote',
  quote_status: 'draft', estimate_number: 'D-2026-0042', quote_title: 'Salle de bains', client_name: 'Client Test',
  categories, total_ht: 2100, total_tva: 210, total_ttc: 2310, total_amount: 2310,
  discount_percent: 0, discount_amount: 0, deposit_required: 30, created_at: new Date().toISOString(),
};

const proposal = {
  success: true,
  estimateId: ESTIMATE_ID,
  revision: REVISION,
  promptVersion: 'quote-command-v1',
  correlationId: 'corr-e2e-1',
  summary: 'Ajout de la peinture, retrait de la fourniture, pose +8 %, remise 5 %.',
  operations: [
    { type: 'add_line', category: { newName: 'Peinture' }, poste: 'Peinture murs', description: 'Deux couches', quantity: 25, unit: 'm²', unitPriceHt: null, tvaPercent: null, reason: 'Demandé' },
    { type: 'remove_line', line: 'L1.1', reason: 'Fourniture par le client' },
    { type: 'adjust_price', lines: ['L1.2'], percent: 8, reason: 'Hausse de la pose' },
    { type: 'set_discount', percent: 5, reason: 'Geste commercial' },
  ],
  clarifications: [],
  rejected: [{ index: 5, reason: 'ligne inconnue' }],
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

async function readBody(request) {
  let raw = '';
  for await (const chunk of request) raw += chunk;
  return raw ? JSON.parse(raw) : null;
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
  if (url.pathname === '/functions/v1/edit-estimate-command') {
    if (!authorized) return json(response, 401, { success: false, error: 'Session expirée.' });
    // Availability probe: the button is shown only once the published function has answered.
    if (request.method === 'GET') return json(response, 200, { function: 'edit-estimate-command', contract: 'quote-command-v1', ready: commandReady });
    commandRequests.push(await readBody(request));
    if (commandMode === 'stale') {
      return json(response, 409, { success: false, code: 'stale_revision', error: 'Ce devis a changé depuis son affichage. Rechargez la page. Votre devis n’a pas été modifié.', correlationId: 'corr-e2e-2' });
    }
    return json(response, 200, proposal);
  }
  if (url.pathname === '/rest/v1/projects') {
    return json(response, 200, [{ id: PROJECT_ID, organization_id: ORG_ID, user_id: 'owner-user', title: 'Rénovation salle de bains', description: 'Carrelage et peinture', status: 'active', client_address: '1 rue du Test, Paris', created_at: new Date().toISOString() }]);
  }
  if (url.pathname === '/rest/v1/rpc/get_project_estimates_for_client') return json(response, 200, [estimate]);
  if (url.pathname === '/rest/v1/rpc/get_organization_entitlements') {
    return json(response, 200, [
      { tier: 'business', feature_key: 'cost_engine_basic', enabled: true, limits: null },
      { tier: 'business', feature_key: 'quote_review', enabled: aiRight, limits: null },
    ]);
  }
  if (url.pathname === '/rest/v1/rpc/get_ai_client_settings') return json(response, 200, { show_model_names: false });
  if (url.pathname === '/rest/v1/organization_members') return json(response, 200, [{ role: memberRole }]);
  if (url.pathname === '/rest/v1/organizations') return json(response, 200, [{ name: 'Entreprise Test' }]);
  if (url.pathname === '/rest/v1/estimates' && request.method === 'PATCH') {
    estimatePatches.push({ search: url.search, body: await readBody(request) });
    return json(response, 200, [{ id: ESTIMATE_ID }]);
  }
  if (url.pathname.startsWith('/rest/v1/')) return json(response, 200, []);
  return json(response, 404, { message: `Unhandled mock path: ${url.pathname}` });
});

await new Promise((resolve, reject) => {
  mockApi.once('error', reject);
  mockApi.listen(apiPort, '127.0.0.1', resolve);
});

const nextProcess = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '-H', '127.0.0.1', '-p', String(appPort)], {
  cwd: root,
  env: {
    ...process.env,
    NODE_ENV: 'development',
    NEXT_PUBLIC_SUPABASE_URL: apiOrigin,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
  },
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
  access_token: ownerToken,
  refresh_token: 'refresh-owner',
  expires_in: 2_000_000_000,
  expires_at: 4_102_444_800,
  token_type: 'bearer',
  user: { id: 'owner-user', email: 'owner-user@example.test', role: 'authenticated', aud: 'authenticated' },
};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function openQuote(viewport) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript((value) => {
    localStorage.setItem('sb-127-auth-token', JSON.stringify(value));
  }, storedSession);
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(`${appOrigin}/project/${PROJECT_ID}?devis=${ESTIMATE_ID}`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Modifier avec l’IA' }).waitFor({ timeout: 240_000 });
  return { context, page, pageErrors };
}

async function propose(page, command) {
  await page.getByRole('button', { name: 'Modifier avec l’IA' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Commande de modification du devis').fill(command);
  // A stray click beside the dialog must not erase the typed command.
  const typedCommand = await dialog.getByLabel('Commande de modification du devis').inputValue();
  await dialog.page().mouse.click(2, 2);
  await dialog.page().waitForTimeout(500);
  assert(typedCommand && await dialog.isVisible() && await dialog.getByLabel('Commande de modification du devis').inputValue() === typedCommand, 'An outside click must keep the typed command.');
  await dialog.getByRole('button', { name: 'Proposer les modifications' }).click();
  return dialog;
}

const screenshots = process.env.E2E_SCREENSHOT_DIR;
let browser;
try {
  await waitForApp();
  browser = await chromium.launch({ executablePath: browserExecutable, headless: true });

  // Desktop: full journey up to the guarded save.
  const desktop = await openQuote({ width: 1280, height: 900 });
  const command = 'Ajoute 25 m² de peinture, retire la fourniture du carrelage, augmente la pose de 8 % et applique 5 % de remise';
  const dialog = await propose(desktop.page, command);
  await dialog.getByText('Ajouter « Peinture murs » (25 m²)').waitFor({ timeout: 30_000 });
  assert(commandRequests.length === 1, 'One command request expected.');
  const sent = commandRequests[0];
  assert(sent.estimateId === ESTIMATE_ID && sent.revision === REVISION && sent.command === command, `Unexpected request: ${JSON.stringify(sent)}`);
  assert(typeof sent.requestId === 'string' && sent.requestId.length >= 32, 'A request id must accompany the command.');
  await dialog.getByText('1 opération(s) écartée(s) par le contrôle').waitFor();
  await dialog.getByText('Retirer « Fourniture carrelage »').waitFor();
  await dialog.getByText('Augmenter de 8 % le prix de « Pose carrelage »').waitFor();

  const apply = dialog.getByRole('button', { name: 'Appliquer au brouillon' });
  assert(await apply.isDisabled(), 'Apply must stay disabled while a price is pending.');
  await dialog.getByText('Complétez les valeurs signalées pour voir l’aperçu.').waitFor();
  await dialog.getByLabel('Prix unitaire HT à compléter (€)').fill('32');
  await dialog.getByLabel('TVA à compléter (%)').selectOption('10');
  await dialog.getByText('Aperçu avant / après').waitFor();
  // Before 2 100 € HT; after 30 × 48,60 + 25 × 32 = 2 258 € HT.
  const preview = await dialog.textContent();
  assert(/2\s?100,00\s?€/.test(preview) && /2\s?258,00\s?€/.test(preview), `Preview totals missing: ${preview}`);
  // A price change keeps internal costs valid (only a quantity change flags them).
  // Both lines have a partial cost: the preview shares the margin panel's rule and claims no margin.
  assert(/Marge prévisionnelle HT\s*Non calculable\s*Non calculable/.test(preview) && !preview.includes('Coûts internes de cette ligne'), `Margin row expected: ${preview}`);
  if (screenshots) await desktop.page.screenshot({ path: path.join(screenshots, 'commande-ia-apercu-desktop.png') });

  await apply.click();
  await desktop.page.getByText('Modifications placées dans l’éditeur. Vérifiez puis enregistrez.').waitFor();
  assert(estimatePatches.length === 0, 'Applying to the draft must not save.');
  await desktop.page.getByRole('button', { name: /Enregistrer/ }).click();
  const deadline = Date.now() + 30_000;
  while (!estimatePatches.length && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
  assert(estimatePatches.length === 1, 'The confirmed save must send one update.');
  const { search, body } = estimatePatches[0];
  assert(search.includes(`id=eq.${ESTIMATE_ID}`) && search.includes('quote_status=eq.draft') && search.includes(`revision=eq.${REVISION}`), `Save must stay revision-guarded: ${search}`);
  assert(body.total_ht === 2258 && body.discount_percent === 5, `Unexpected totals: ${JSON.stringify({ total_ht: body.total_ht, discount: body.discount_percent })}`);
  const postes = body.categories.flatMap((category) => category.items.map((item) => item.poste));
  assert(!postes.includes('Fourniture carrelage') && postes.includes('Peinture murs'), `Unexpected lines: ${postes.join(', ')}`);
  const pose = body.categories[0].items.find((item) => item.poste === 'Pose carrelage');
  assert(pose.unit_price_ht === 48.6 && pose.cost_line_key === '1-2', `Pose line not kept with its cost key: ${JSON.stringify(pose)}`);
  assert(desktop.pageErrors.length === 0, `Page errors: ${desktop.pageErrors.join(' | ')}`);
  await desktop.context.close();

  // Mobile: the dialog fits a phone width; a stale revision leaves the quote untouched.
  commandMode = 'stale';
  const mobile = await openQuote({ width: 390, height: 844 });
  const mobileDialog = await propose(mobile.page, 'Passe la pose du carrelage à 35 m²');
  await mobileDialog.getByText(/Ce devis a changé depuis son affichage.*Référence : corr-e2e-2/).waitFor({ timeout: 30_000 });
  const box = await mobileDialog.boundingBox();
  assert(box && box.x >= 0 && box.x + box.width <= 390, `Dialog overflows the phone width: ${JSON.stringify(box)}`);
  assert(await mobileDialog.getByRole('button', { name: 'Appliquer au brouillon' }).isDisabled(), 'Nothing can be applied after a refusal.');
  if (screenshots) await mobile.page.screenshot({ path: path.join(screenshots, 'commande-ia-refus-mobile.png') });
  assert(estimatePatches.length === 1, 'A refused command must not save anything.');
  assert(mobile.pageErrors.length === 0, `Page errors: ${mobile.pageErrors.join(' | ')}`);
  await mobile.context.close();

  // Ordinary members, organizations without the AI right, function closed on the server: the entry is not shown.
  for (const [role, right, ready] of [['member', true, true], ['owner', false, true], ['owner', true, false]]) {
    memberRole = role;
    aiRight = right;
    commandReady = ready;
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addInitScript((value) => { localStorage.setItem('sb-127-auth-token', JSON.stringify(value)); }, storedSession);
    const page = await context.newPage();
    const probe = role === 'owner' && right
      ? page.waitForResponse((response) => response.url().endsWith('/functions/v1/edit-estimate-command') && response.request().method() === 'GET') : null;
    await page.goto(`${appOrigin}/project/${PROJECT_ID}?devis=${ESTIMATE_ID}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Exporter PDF' }).waitFor({ timeout: 60_000 });
    await probe;
    await page.waitForTimeout(300);
    assert(await page.getByRole('button', { name: 'Modifier', exact: true }).count() === (role === 'owner' ? 1 : 0), `Manual edition for role ${role}`);
    assert(await page.getByRole('button', { name: 'Modifier avec l’IA' }).count() === 0, `AI entry shown for role ${role}, right ${right}, ready ${ready}`);
    await context.close();
  }

  console.log('quote-ai-command e2e: OK');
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
