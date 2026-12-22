// PDF quote import end to end against a mock Supabase API.
// The PDFs are synthetic and generated here. No real project, quote or database is involved.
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
const appPort = Number(process.env.E2E_APP_PORT ?? 3111);
const apiPort = Number(process.env.E2E_API_PORT ?? 54335);
const appOrigin = `http://127.0.0.1:${appPort}`;
const apiOrigin = `http://127.0.0.1:${apiPort}`;
const anonKey = makeJwt({ role: 'anon', iss: 'supabase-demo' });
const ownerToken = makeJwt({ sub: 'owner-user', role: 'authenticated', exp: 4_102_444_800 });
const ORG_ID = '00000000-0000-4000-8000-000000000020';
const PROJECT_ID = '00000000-0000-4000-8000-000000000040';

let entitled = true;
const calls = { imports: [] };
let estimates = [];

function makeJwt(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.test`;
}

// ---- Synthetic PDF writer: Helvetica, WinAnsiEncoding, one text object per cell.
const WIN_ANSI = { '€': 0x80, '’': 0x92, '–': 0x96 };
function pdfString(text) {
  const bytes = Array.from(text, (char) => WIN_ANSI[char] ?? char.charCodeAt(0));
  return bytes.map((byte) => {
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) return `\\${String.fromCharCode(byte)}`;
    if (byte < 0x20 || byte > 0x7e) return `\\${byte.toString(8).padStart(3, '0')}`;
    return String.fromCharCode(byte);
  }).join('');
}

function buildPdf(pages) {
  const objects = [];
  const pageIds = pages.map((_, index) => 3 + index * 2);
  const fontId = 3 + pages.length * 2;
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  pages.forEach((cells, index) => {
    const content = cells.map(([x, y, text]) => `BT /F1 9 Tf ${x} ${y} Td (${pdfString(text)}) Tj ET`).join('\n');
    objects[pageIds[index]] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${pageIds[index] + 1} 0 R >>`;
    objects[pageIds[index] + 1] = `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`;
  });
  objects[fontId] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  let body = '%PDF-1.4\n';
  const offsets = [];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(body, 'latin1');
    body += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) body += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

const row = (y, designation, quantity, unit, price, total) => [
  [40, y, designation], ...(quantity ? [[330, y, quantity]] : []), ...(unit ? [[380, y, unit]] : []),
  ...(price ? [[420, y, price]] : []), ...(total ? [[500, y, total]] : []),
];
const quotePdf = buildPdf([
  [
    [40, 800, 'ENTREPRISE TEST BTP'],
    [40, 785, 'Devis n° 2025-114 du 12/11/2025'],
    [40, 720, 'Désignation'], [330, 720, 'Qté'], [380, 720, 'U'], [420, 720, 'PU HT'], [500, 720, 'Total HT'],
    [40, 700, 'LOT 1 – DÉMOLITION'],
    ...row(680, 'Dépose de l’ancien carrelage', '25', 'm²', '15,00', '375,00'),
    [40, 668, 'y compris évacuation en décharge'],
    ...row(650, 'Évacuation des gravats', '1', 'forfait', '250,00', '250,00'),
    [40, 620, 'LOT 2 – CARRELAGE'],
    ...row(600, 'Fourniture et pose carrelage', '25', 'm²', '52,00', '1 300,00'),
    ...row(580, 'Plinthes assorties', '18', 'ml', '9,50', '175,00'),
    [40, 40, 'SARL au capital de 10 000 € – SIRET 123 456 789 00012 – Page 1/2'],
  ],
  [
    ...row(800, 'Nettoyage de fin de chantier', null, null, null, '180,00'),
    [40, 760, 'Remise 5 %'], [500, 760, '-114,00'],
    [40, 740, 'Total HT'], [500, 740, '2 280,00'],
    [40, 725, 'TVA 10 %'], [500, 725, '228,00'],
    [40, 710, 'Total TTC'], [500, 710, '2 508,00'],
  ],
]);
const scannedPdf = buildPdf([[]]);

// ---- Mock Supabase API.
const now = new Date().toISOString();
const project = { id: PROJECT_ID, organization_id: ORG_ID, user_id: 'owner-user', title: 'Rénovation salle de bains', client_name: 'Client Test', client_address: '1 rue du Test, Paris', status: 'in_progress', created_at: now };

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

const cents = (value) => Math.round(value * 100) / 100;
function importedEstimate(body) {
  let ht = 0;
  let tva = 0;
  const categories = body.p_categories.map((category) => {
    let subtotal = 0;
    let subtotalTva = 0;
    const items = category.items.map((item, index) => {
      const amount = cents(item.quantity * item.unit_price_ht);
      const vat = cents(amount * item.tva_percent / 100);
      subtotal = cents(subtotal + amount);
      subtotalTva = cents(subtotalTva + vat);
      return { ...item, cost_line_key: `new-${index}`, amount_ht: amount, tva_amount: vat, amount_ttc: cents(amount + vat) };
    });
    ht = cents(ht + subtotal);
    tva = cents(tva + subtotalTva);
    return { name: category.name, description: '', items, subtotal_ht: subtotal, subtotal_tva: subtotalTva, subtotal_ttc: cents(subtotal + subtotalTva) };
  });
  return {
    id: body.p_import_id, project_id: PROJECT_ID, organization_id: ORG_ID, revision: 1, scenario_type: 'standard', estimate_kind: 'quote',
    quote_status: 'draft', estimate_number: 'DEVIS-1', quote_title: body.p_title, client_name: 'Client Test', is_active: false,
    categories, total_ht: ht, total_tva: tva, total_ttc: cents(ht + tva), total_amount: cents(ht + tva),
    discount_percent: 0, discount_amount: 0, deposit_required: 0, created_at: now,
  };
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
  if (url.pathname === '/rest/v1/rpc/import_pdf_quote') {
    const body = await readBody(request);
    calls.imports.push(body);
    if (!entitled || body.p_project_id !== PROJECT_ID) return json(response, 403, { code: '42501', message: 'PDF quote import access denied' });
    if (!estimates.some((estimate) => estimate.id === body.p_import_id)) estimates = [...estimates, importedEstimate(body)];
    return json(response, 200, body.p_import_id);
  }
  if (url.pathname === '/rest/v1/projects') {
    const id = eqParam(url, 'id');
    return rows(request, response, !id || id === PROJECT_ID ? [project] : []);
  }
  if (url.pathname === '/rest/v1/estimates') return rows(request, response, [{ organization_id: ORG_ID }]);
  if (url.pathname === '/rest/v1/rpc/get_project_estimates_for_client') return json(response, 200, estimates);
  if (url.pathname === '/rest/v1/rpc/get_organization_entitlements') {
    return json(response, 200, [
      { tier: 'business', feature_key: 'job_management', enabled: true, limits: null },
      { tier: 'business', feature_key: 'quote_pdf_import', enabled: entitled, limits: null },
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

const normalized = (text) => text.replace(/[\u00a0\u202f]/g, ' ');

async function openPage(viewport, target) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript((value) => { localStorage.setItem('sb-127-auth-token', JSON.stringify(value)); }, storedSession);
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(`${appOrigin}${target}`, { waitUntil: 'domcontentloaded' });
  return { context, page, pageErrors };
}

async function openQuotesTab(page) {
  const tab = page.getByRole('tab', { name: 'Devis', exact: true });
  await tab.waitFor({ timeout: 240_000 });
  await tab.click();
}

async function openImport(page) {
  const trigger = page.getByRole('button', { name: 'Importer un devis PDF' });
  await trigger.waitFor({ timeout: 240_000 });
  await trigger.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Fichier PDF').waitFor({ timeout: 30_000 });
  return dialog;
}

const screenshots = process.env.E2E_SCREENSHOT_DIR;
let browser;
try {
  await waitForApp();
  browser = await chromium.launch({ executablePath: browserExecutable, headless: true });

  // Desktop: refuse non-PDF and scanned files, review, fix the printed gap, create the draft.
  const desktop = await openPage({ width: 1280, height: 900 }, `/project/${PROJECT_ID}`);
  await openQuotesTab(desktop.page);
  let dialog = await openImport(desktop.page);
  await dialog.getByLabel('Fichier PDF').setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('pas un pdf') });
  await dialog.getByText('Choisissez un fichier PDF.').waitFor({ timeout: 30_000 });
  await dialog.getByLabel('Fichier PDF').setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: scannedPdf });
  await dialog.getByText('Ce PDF ne contient pas de texte lisible. Les devis scannés ne sont pas encore pris en charge.').waitFor({ timeout: 60_000 });

  await dialog.getByLabel('Fichier PDF').setInputFiles({ name: 'devis-ancien.pdf', mimeType: 'application/pdf', buffer: quotePdf });
  await dialog.getByText(/5 lignes reconnues dans 2 lots de « devis-ancien\.pdf » · 2 à vérifier\./).waitFor({ timeout: 60_000 });
  await dialog.getByText('Une remise figure sur le PDF. Elle n’est pas reprise : ajoutez-la dans le devis après sa création.').waitFor();
  assert(await dialog.getByRole('textbox', { name: 'Lot 1', exact: true }).inputValue() === 'LOT 1 – DÉMOLITION', 'First lot name must come from the PDF.');
  assert(await dialog.getByRole('textbox', { name: 'Lot 2', exact: true }).inputValue() === 'LOT 2 – CARRELAGE', 'Second lot name must come from the PDF.');
  assert(await dialog.getByLabel('TVA par défaut').inputValue() === '10', 'The single VAT rate of the summary must be proposed.');
  assert(await dialog.getByLabel('Titre du devis').inputValue() === 'Reprise – devis-ancien', 'The title must derive from the file name.');
  await dialog.getByText('y compris évacuation en décharge').waitFor();
  await dialog.getByText('Page 2').waitFor();
  await dialog.getByText(/À vérifier : seul le montant 180,00.€ est imprimé, quantité supposée à 1\./).waitFor();
  await dialog.getByText(/À vérifier : le PDF indique 175,00.€, quantité × prix ne donne pas ce total\./).waitFor();
  const gap = normalized(await dialog.getByText(/^Écart de/).textContent());
  assert(gap.includes('Écart de -4,00 € avec le total HT imprimé (2 280,00 €)'), `Unexpected reconciliation: ${gap}`);
  assert(!(await dialog.textContent()).includes('SIRET'), 'Legal footer must not become a line.');
  assert(!(await dialog.textContent()).includes('ENTREPRISE TEST'), 'Letterhead must not become a line.');
  if (screenshots) await desktop.page.screenshot({ path: path.join(screenshots, 'import-pdf-relecture-desktop.png') });

  await dialog.getByLabel('Prix unitaire HT, lot 2, ligne 2').fill('9,7222');
  await dialog.getByText('Concorde avec le total HT imprimé sur le PDF.').waitFor();
  const total = normalized(await dialog.getByText(/^Total recalculé/).textContent());
  assert(total === 'Total recalculé : 2 280,00 € HT · 2 508,00 € TTC', `Unexpected total: ${total}`);

  await dialog.getByLabel('Désignation, lot 1, ligne 1').fill('');
  await dialog.getByRole('button', { name: 'Créer le devis brouillon' }).click();
  await dialog.getByText('Lot 1, ligne 1 : la désignation est obligatoire.').waitFor();
  assert(calls.imports.length === 0, 'An invalid review must not reach the server.');
  await dialog.getByLabel('Désignation, lot 1, ligne 1').fill('Dépose de l’ancien carrelage');
  await dialog.getByRole('button', { name: 'Créer le devis brouillon' }).click();
  await dialog.waitFor({ state: 'detached', timeout: 30_000 });
  assert(calls.imports.length === 1, `The import must be sent once (${calls.imports.length}).`);
  const sent = calls.imports[0];
  assert(sent.p_project_id === PROJECT_ID && /^[0-9a-f-]{36}$/.test(sent.p_import_id), 'Project and import id must be sent.');
  assert(sent.p_title === 'Reprise – devis-ancien', `Unexpected title: ${sent.p_title}`);
  assert(sent.p_source.file_name === 'devis-ancien.pdf' && sent.p_source.page_count === 2
    && /^[0-9a-f]{64}$/.test(sent.p_source.sha256) && sent.p_source.document_total_ht === 2280, `Unexpected source: ${JSON.stringify(sent.p_source)}`);
  const sentLines = sent.p_categories.flatMap((category) => category.items);
  assert(sent.p_categories.map((category) => category.name).join('|') === 'LOT 1 – DÉMOLITION|LOT 2 – CARRELAGE', 'Lots must be sent in order.');
  assert(sentLines.length === 5 && sentLines.every((item) => item.tva_percent === 10), `Unexpected lines: ${JSON.stringify(sentLines)}`);
  assert(sentLines[3].poste === 'Plinthes assorties' && sentLines[3].unit_price_ht === 9.7222 && sentLines[3].quantity === 18, 'Corrected price must be sent.');
  assert(sentLines[4].poste === 'Nettoyage de fin de chantier' && sentLines[4].quantity === 1 && sentLines[4].unit === 'forfait', 'Deduced line must be sent.');
  assert(sentLines[0].description === 'y compris évacuation en décharge', 'Continuation must be the description.');
  assert(sentLines.every((item) => !('amount_ht' in item) && !('materials_cost' in item)), 'Amounts and costs are computed by the server only.');
  await desktop.page.getByText('Reprise – devis-ancien').first().waitFor({ timeout: 30_000 });
  assert(desktop.pageErrors.length === 0, `Desktop page errors: ${desktop.pageErrors.join(' | ')}`);
  await desktop.context.close();

  // Mobile 390 px: the review fits without horizontal scrolling.
  const mobile = await openPage({ width: 390, height: 844 }, `/project/${PROJECT_ID}`);
  await openQuotesTab(mobile.page);
  dialog = await openImport(mobile.page);
  await dialog.getByLabel('Fichier PDF').setInputFiles({ name: 'devis-ancien.pdf', mimeType: 'application/pdf', buffer: quotePdf });
  await dialog.getByText(/5 lignes reconnues/).waitFor({ timeout: 60_000 });
  const overflow = await mobile.page.evaluate(() => {
    const box = document.querySelector('[role="dialog"]')?.getBoundingClientRect();
    return { page: document.documentElement.scrollWidth, left: box?.left ?? -1, right: box?.right ?? 9999 };
  });
  assert(overflow.page <= 390 && overflow.left >= 0 && overflow.right <= 390, `Mobile overflow: ${JSON.stringify(overflow)}`);
  const priceBox = await dialog.getByLabel('Prix unitaire HT, lot 1, ligne 1').boundingBox();
  assert(priceBox && priceBox.height >= 44, 'Inputs must keep a 44 px touch target.');
  const vatBox = await dialog.getByLabel('TVA par défaut').boundingBox();
  assert(vatBox && vatBox.height >= 44, `The VAT select must keep a 44 px touch target (${vatBox?.height}).`);
  if (screenshots) await mobile.page.screenshot({ path: path.join(screenshots, 'import-pdf-relecture-mobile.png'), fullPage: false });
  // A stray tap beside the dialog must not throw away the corrections already typed.
  await dialog.getByLabel('Quantité, lot 1, ligne 1').fill('7');
  await mobile.page.mouse.click(2, 2);
  await mobile.page.waitForTimeout(500);
  assert(await dialog.isVisible() && await dialog.getByLabel('Quantité, lot 1, ligne 1').inputValue() === '7', 'An outside tap must keep the review and its corrections.');
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  assert(mobile.pageErrors.length === 0, `Mobile page errors: ${mobile.pageErrors.join(' | ')}`);
  await mobile.context.close();

  // Closed entitlement: no entry point at all.
  entitled = false;
  const closed = await openPage({ width: 1280, height: 900 }, `/project/${PROJECT_ID}`);
  await openQuotesTab(closed.page);
  await closed.page.getByText('Reprise – devis-ancien').first().waitFor({ timeout: 240_000 });
  assert(await closed.page.getByRole('button', { name: 'Importer un devis PDF' }).count() === 0, 'Import must be hidden without the entitlement.');
  await closed.context.close();

  console.log('OK quote-pdf-import e2e');
} catch (error) {
  console.error(error);
  console.error(nextLog.slice(-4000));
  process.exitCode = 1;
} finally {
  await browser?.close();
  nextProcess.kill();
  mockApi.close();
}
