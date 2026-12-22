// V2.1 to V2.6 as one journey: a real browser, the real SQL chain, no simulated server rule.
// PDF import -> review -> draft -> library -> costs and quantities -> AI command -> margin ->
// radar -> copy to another project -> client PDF -> acceptance. Every amount below is written
// by hand, then compared with the screen, the database and the generated PDF.
//
// Needs the disposable database left by `commercial-rehearse.py --workspace`:
//   CONSOLIDATION_DB=devisia137_x_consolidation PGPORT=55457 node tests/consolidation-v26.e2e.mjs 360 390
// The bridge below only replaces authentication and the PostgREST transport. The model answer is canned.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const playwrightEntry = process.env.PLAYWRIGHT_PATH
  ? pathToFileURL(path.join(process.env.PLAYWRIGHT_PATH, 'index.mjs')).href : 'playwright';
const { chromium } = await import(playwrightEntry);
const database = process.env.CONSOLIDATION_DB ?? '';
assert(/^devisia137_[a-z0-9_]+_consolidation$/.test(database), 'CONSOLIDATION_DB must name a disposable consolidation database');
const appPort = Number(process.env.E2E_APP_PORT ?? 3116);
const apiPort = Number(process.env.E2E_API_PORT ?? 54340);
const appOrigin = `http://127.0.0.1:${appPort}`;
const apiOrigin = `http://127.0.0.1:${apiPort}`;
const widths = process.argv.slice(2).map(Number).filter(Boolean);
if (!widths.length) widths.push(360, 390, 768, 1440);
const screenshots = process.env.E2E_SCREENSHOT_DIR;

const ADMIN = '13700000-0000-4000-8000-000000000001';
const BUSINESS = '13700000-0000-4000-8000-000000000003'; // the organization shares its owner's id
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const makeJwt = (payload) => `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.test`;
const anonKey = makeJwt({ role: 'anon', iss: 'supabase-demo' });
const token = makeJwt({ sub: BUSINESS, role: 'authenticated', exp: 4_102_444_800 });
const user = { id: BUSINESS, email: 'commercial-business@example.test', role: 'authenticated', aud: 'authenticated' };

// ---- SQL access. The application always acts as `authenticated`; only the test's own checks do not.
function psql(sql) {
  return new Promise((resolve, reject) => {
    const child = execFile(process.env.COMMERCIAL_PSQL || 'psql', [
      '-X', '-qAt', '-w', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-h', '127.0.0.1', '-p', process.env.PGPORT || '55457', '-U', 'postgres', '-d', database,
    ], { windowsHide: true, encoding: 'utf8', timeout: 30_000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, PGCLIENTENCODING: 'UTF8' } },
    (error, stdout, stderr) => {
      if (!error) return resolve(stdout.trim());
      const [, code, message] = stderr.match(/ERR\w*:\s+([0-9A-Z]{5}):\s+(.*)/) ?? [null, 'XX000', stderr || error.message];
      reject(Object.assign(new Error(message.trim()), { code }));
    });
    child.stdin.end(sql);
  });
}
const literal = (value) => `convert_from(decode('${Buffer.from(String(value)).toString('hex')}','hex'),'UTF8')`;
const asActor = (actor, sql) => `set role authenticated; set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}'; ${sql}`;
const query = async (sql) => JSON.parse(await psql(sql) || 'null');

const signatures = new Map();
async function callRpc(name, args, actor = BUSINESS) {
  assert(/^[a-z_]+$/.test(name));
  const keys = Object.keys(args ?? {}).sort();
  const cacheKey = `${name}(${keys})`;
  if (!signatures.has(cacheKey)) {
    const overloads = await query(`select coalesce(jsonb_agg(jsonb_build_object('set',p.proretset,'required',p.pronargs-p.pronargdefaults,'types',coalesce((
        select jsonb_object_agg(a.name, format_type(a.type,null)) from unnest(p.proargnames[1:p.pronargs], p.proargtypes::oid[]) a(name,type)),'{}'))),'[]')
      from pg_proc p where p.pronamespace='public'::regnamespace and p.proname='${name}';`);
    const match = overloads.find(({ types, required }) => keys.every((key) => key in types) && keys.length >= required);
    if (!match) throw Object.assign(new Error(`Could not find the function public.${name}(${keys})`), { code: 'PGRST202' });
    signatures.set(cacheKey, match);
  }
  const { set, types } = signatures.get(cacheKey);
  const values = keys.map((key) => {
    const value = args[key];
    return `${key} => ${value === null ? 'null' : literal(typeof value === 'object' ? JSON.stringify(value) : value)}::${types[key]}`;
  }).join(', ');
  return query(asActor(actor, set
    ? `select coalesce(jsonb_agg(to_jsonb(r)),'[]') from public.${name}(${values}) r;`
    : `select to_jsonb(public.${name}(${values}));`));
}

const TABLES = new Set(['projects', 'estimates', 'organizations', 'organization_members', 'project_refinements']);
function restWhere(url) {
  const clauses = [];
  for (const [column, value] of url.searchParams) {
    if (['select', 'order', 'limit', 'offset', 'columns'].includes(column)) continue;
    assert(/^[a-z_]+$/.test(column) && value.startsWith('eq.'), `Unsupported filter ${column}=${value}`);
    clauses.push(`${column}::text = ${literal(value.slice(3))}`);
  }
  return clauses.length ? `where ${clauses.join(' and ')}` : '';
}

const control = { failNextSave: false, requests: [], ai: [] };
const cors = {
  'access-control-allow-origin': appOrigin,
  'access-control-allow-headers': 'accept, accept-profile, authorization, apikey, content-profile, content-type, prefer, range, range-unit, x-client-info, x-retry-count',
  'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'access-control-expose-headers': 'content-range',
};
const bridge = http.createServer(async (request, response) => {
  const send = (status, body) => {
    response.writeHead(status, { ...cors, 'content-type': 'application/json' });
    response.end(body === undefined ? '' : JSON.stringify(body));
  };
  if (request.method === 'OPTIONS') return send(204);
  const url = new URL(request.url, apiOrigin);
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
  control.requests.push(`${request.method} ${url.pathname}`);
  try {
    if (request.headers.authorization !== `Bearer ${token}`) return send(401, { message: 'invalid token' });
    if (url.pathname === '/auth/v1/user') return send(200, user);
    if (url.pathname === '/functions/v1/edit-estimate-command') {
      control.ai.push(body);
      return send(200, { ...cannedProposal, estimateId: body.estimateId, revision: body.revision });
    }
    if (url.pathname.startsWith('/rest/v1/rpc/')) return send(200, await callRpc(url.pathname.split('/').pop(), body ?? {}));
    const table = url.pathname.split('/').pop();
    if (!TABLES.has(table)) return send(200, []);
    const single = String(request.headers.accept ?? '').includes('vnd.pgrst.object');
    const columns = (url.searchParams.get('select') ?? '*').replace(/\s/g, '');
    assert(/^(\*|[a-z_,]+)$/.test(columns), `Unsupported select ${columns}`);
    let rows;
    if (request.method === 'GET') {
      rows = await query(asActor(BUSINESS, `select coalesce(jsonb_agg(to_jsonb(r)),'[]') from (select ${columns} from public.${table} ${restWhere(url)}) r;`));
    } else if (request.method === 'PATCH') {
      if (table === 'estimates' && control.failNextSave) {
        control.failNextSave = false;
        return send(400, { code: 'XX000', message: 'Service momentanément indisponible' });
      }
      const fields = Object.keys(body);
      assert(fields.every((name) => /^[a-z_]+$/.test(name)));
      rows = await query(asActor(BUSINESS, `with changed as (update public.${table} set (${fields}) =
        (select ${fields} from jsonb_populate_record(null::public.${table}, ${literal(JSON.stringify(body))}::jsonb)) ${restWhere(url)} returning ${columns})
        select coalesce(jsonb_agg(to_jsonb(changed)),'[]') from changed;`));
    } else return send(405, { message: request.method });
    if (!single) return send(200, rows);
    return rows.length === 1 ? send(200, rows[0]) : send(406, { code: 'PGRST116', message: `${rows.length} rows` });
  } catch (error) {
    console.error(`Bridge ${request.method} ${url.pathname}: ${error.code ?? ''} ${error.message}`);
    return send(error.code === '42501' ? 403 : error.code === 'PGRST202' ? 404 : 400, { code: error.code, message: error.message });
  }
});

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

const plain = (text) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ');
const storedSession = { access_token: token, refresh_token: 'refresh', expires_in: 2_000_000_000, expires_at: 4_102_444_800, token_type: 'bearer', user };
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
  }, storedSession);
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
  control.failNextSave = true;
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

await new Promise((resolve, reject) => { bridge.once('error', reject); bridge.listen(apiPort, '127.0.0.1', resolve); });
const next = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '-H', '127.0.0.1', '-p', String(appPort)], {
  cwd: root, env: { ...process.env, NODE_ENV: 'development', NEXT_PUBLIC_SUPABASE_URL: apiOrigin, NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey }, stdio: ['ignore', 'pipe', 'pipe'],
});
let nextLog = '';
for (const stream of [next.stdout, next.stderr]) stream.on('data', (chunk) => { nextLog += chunk; });

try {
  // The three features are opened for one organization with the audited commercial RPC.
  const features = ['library_assemblies', 'quote_gap_review', 'quote_pdf_import'];
  for (const change of [...features.map((feature) => ({ type: 'mode', feature_key: feature, mode: 'beta' })),
    { type: 'override', organization_id: BUSINESS, feature_keys: features, effect: 'allow' }]) {
    const { token: confirmation } = await callRpc('preview_commercial_change_admin', { p_change: change }, ADMIN);
    await callRpc('apply_commercial_change_admin', { p_change: change, p_token: confirmation, p_reason: 'Parcours de consolidation V2.6' }, ADMIN);
  }
  const library = await callRpc('list_quote_assemblies', { p_organization_id: BUSINESS });
  if (!library.some((item) => item.name === 'Peinture murs')) {
    await callRpc('save_quote_assembly', { p_organization_id: BUSINESS, p_assembly_id: null, p_expected_version: null, p_name: 'Peinture murs', p_description: '', p_unit: 'm²',
      p_unit_price_ht: 32, p_tva_percent: 10, p_material_cost: 8, p_labor_minutes: 20, p_hourly_cost: 36, p_price_source: null, p_price_observed_on: null });
  }
  const deadline = Date.now() + 240_000;
  for (;;) {
    if (next.exitCode !== null) throw new Error(`Next exited early (${next.exitCode})`);
    const ready = await fetch(`${appOrigin}/project/${randomUUID()}`, { signal: AbortSignal.timeout(120_000) }).catch(() => null);
    if (ready?.ok) break;
    if (Date.now() > deadline) throw new Error('Next did not become ready');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined, headless: true });
  for (const width of widths) await journey(width);
  const counts = new Map();
  for (const entry of control.requests) counts.set(entry, (counts.get(entry) ?? 0) + 1);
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
  bridge.closeAllConnections();
}
