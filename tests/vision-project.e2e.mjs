import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as browserExpect } from '@playwright/test';
import { makeSheets } from '../scripts/vision/synthetic-sheets.mjs';

// The browser uses the actual project page. Only the local transport is replaced.
// Every Vision RPC runs in PostgreSQL 17 with the authenticated role and RLS.
const expect = browserExpect.configure({ timeout: 35000 });
const origin = new URL(process.argv[2]).origin;
const backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54331').origin;
for (const url of [origin, backend]) assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_isolated_beta_fixture';
assert.match(key, /^sb_publishable_isolated_[a-z_]+_fixture$/);
const pgPort = process.env.VISION_PG_PORT || '55457';
assert(['55457', '55492'].includes(pgPort));
const db = process.env.VISION_DB || 'devisia137_vision14_demo_ci';
assert.match(db, /^devisia137_vision14_demo_[a-z0-9_]{1,24}$/);
const evidence = process.env.VISION_PROJECT_EVIDENCE;
if (evidence) await mkdir(evidence, { recursive: true });
const projectId = '13700000-0000-4000-9000-000000000002';
const userId = '13700000-0000-4000-8000-000000000002';
const organizationId = userId;
const user = { id: userId, email: 'vision@example.test', role: 'authenticated', aud: 'authenticated' };
const exp = Math.floor(Date.now() / 1000) + 3600;
const b64 = v => Buffer.from(JSON.stringify(v)).toString('base64url');
const session = {
  access_token: [b64({ alg: 'none' }), b64({ sub: userId, role: 'authenticated', exp }), 'test'].join('.'),
  refresh_token: 'synthetic-vision-local', expires_at: exp, expires_in: 3600, token_type: 'bearer', user,
};
const capability = { enabled: true, maxPages: 80, maxFileBytes: 20971520, allowedMediaTypes: ['application/pdf'],
  autoTakeoff: true, localOcr: false, documentAi: false };
const sheets = await makeSheets();
const fixture = await readFile(new URL('../supabase/tests/vision-persistence-fixture.sql', import.meta.url), 'utf8');
for (const sheet of Object.values(sheets)) {
  assert(fixture.includes(String(sheet.size) + ", '" + sheet.sha256Hex + "', 1, 'validated'"));
}

function sql(query) {
  const cmd = process.env.VISION_PSQL || 'psql';
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PGCLIENTENCODING: 'UTF8' };
  if (process.env.CI) env.PGPASSWORD = process.env.PGPASSWORD;
  const output = execFileSync(cmd, ['-X', '-qAt', '-w', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1',
    '-p', pgPort, '-U', 'postgres', '-d', db], { input: query, encoding: 'utf8', windowsHide: true, env, timeout: 30000 });
  return JSON.parse(output.trim() || 'null');
}
assert.equal(sql(`select to_json(
  inet_server_addr()='127.0.0.1'::inet and current_setting('server_version_num')::int between 170000 and 179999
  and current_database()='${db}' and exists(select from private.vision_settings where ai_stopped and not provider_calls_allowed)
);`), true);

const methods = {
  get_vision_workspace: { p_project_id: 'uuid' },
  save_vision_variant: { p_project_id: 'uuid', p_operation_key: 'uuid', p_label: 'text', p_view_kind: 'text',
    p_source_selection: 'jsonb', p_parameters: 'jsonb' },
};
function invoke(name, args) {
  assert(Object.hasOwn(methods, name));
  assert.deepEqual(Object.keys(args).sort(), Object.keys(methods[name]).sort());
  assert.equal(args.p_project_id, projectId);
  const fields = Object.entries(methods[name]).map(([field, type]) => {
    const raw = type === 'jsonb' ? JSON.stringify(args[field]) : args[field];
    const hex = Buffer.from(raw).toString('hex');
    return field + " => convert_from(decode('" + hex + "', 'hex'),'UTF8')::" + type;
  });
  return sql("set role authenticated;set request.jwt.claims = '" + JSON.stringify({ sub: userId, role: 'authenticated' }) +
    "';select public." + name + '(' + fields.join(', ') + ');');
}
const read = () => invoke('get_vision_workspace', { p_project_id: projectId });
const baseline = read();
assert(baseline.accessEnabled && baseline.aiStopped && !baseline.providerCallsAllowed);
assert.equal(baseline.sources.length, 2);
assert.equal(baseline.variants.length, 0, 'Use a fresh disposable Vision database');
for (const s of baseline.sources) assert.equal(s.sha256Hex, sheets[s.compatibleRoles[0]].sha256Hex);

async function check(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 980 }, serviceWorkers: 'block', timezoneId: 'Europe/Paris' });
  await context.addInitScript(({ stored, expected }) => {
    if (location.origin === expected) localStorage.setItem('sb-127-auth-token', JSON.stringify(stored));
  }, { stored: session, expected: origin });
  const errors = [], writes = [], unexpected = [], blockedFonts = [];
  let denied = false, loseReply = true;
  const before = read();
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    const headers = {
      'access-control-allow-origin': origin,
      'access-control-allow-headers': req.headers()['access-control-request-headers'] ?? '*',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
    };
    const respond = (json, status = 200) => route.fulfill({ json, status, headers });
    if (url.origin === origin) {
      if (url.pathname === '/api/projects/' + projectId + '/plans' && req.method() === 'GET') {
        assert.equal(req.headers().authorization, 'Bearer ' + session.access_token);
        return respond(url.searchParams.get('view') === 'capability' ? capability :
          { capability, documents: [], measurements: [], quoteProposals: [] });
      }
      if (!url.pathname.startsWith('/api/')) return route.continue();
    }
    if (['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname)) {
      blockedFonts.push(url.hostname);
      return route.abort();
    }
    if (url.origin === backend) {
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      assert.equal(req.headers().apikey, key);
      const path = url.pathname;
      if (path === '/auth/v1/user') return respond(user);
      if (path === '/rest/v1/projects') return respond({ id: projectId, user_id: userId, organization_id: organizationId,
        title: 'Maison des pins', description: 'Étude synthétique en boucle locale', status: 'draft', created_at: new Date().toISOString() });
      if (path === '/rest/v1/organization_members') return respond({ role: 'owner' });
      if (path === '/rest/v1/rpc/get_organization_entitlements') return respond([{ tier: 'pro', feature_key: 'job_management', enabled: false, limits: null }]);
      if (path === '/rest/v1/rpc/get_ai_client_settings') return respond({ show_model_names: false });
      if (['/rest/v1/rpc/get_project_estimates_for_client', '/rest/v1/rpc/list_project_knowledge',
        '/rest/v1/project_refinements', '/rest/v1/profiles', '/rest/v1/admin_users'].includes(path)) return respond([]);
      const method = path.replace(/^\/rest\/v1\/rpc\//, '');
      if (Object.hasOwn(methods, method)) {
        assert.equal(req.method(), 'POST');
        assert.equal(req.headers().authorization, 'Bearer ' + session.access_token);
        if (denied) return respond({ code: '42501', message: 'Access denied' }, 403);
        const args = req.postDataJSON();
        const data = invoke(method, args);
        if (method === 'save_vision_variant') {
          writes.push(args.p_operation_key);
          if (loseReply) {
            loseReply = false;
            return respond({ code: 'confirmation_unknown', message: 'Lost confirmation' }, 504);
          }
        }
        return respond(data);
      }
    }
    unexpected.push(url.origin === backend ? url.pathname : url.hostname);
    return route.abort();
  });
  const studio = page.getByRole('region', { name: 'Devisia Vision' });
  const button = name => studio.getByRole('button', { name, exact: true });
  const open = async () => {
    await page.goto(origin + '/project/' + projectId, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.getByRole('tab', { name: 'Plans' }).click({ timeout: 60000 });
    await studio.getByRole('button', { name: /Devisia Vision/ }).click({ timeout: 45000 });
  };
  const capture = async state => {
    const overflow = await studio.evaluate(el => el.scrollWidth - el.clientWidth);
    assert(overflow <= 1, 'Vision déborde de ' + overflow + ' pixels');
    if (evidence) {
      await page.evaluate(() => window.scrollTo(0, 0));
      const bounds = await studio.boundingBox();
      assert(bounds && bounds.y > 70);
      await page.screenshot({ path: join(evidence, width + '-' + state + '.png'), fullPage: true,
        clip: bounds, animations: 'disabled' });
    }
  };
  try {
    await open();
    await expect(button('Enregistrer la variante')).toHaveCount(0);
    await studio.getByLabel('Plan du séjour').selectOption({ index: 1 });
    await expect(studio.locator('[data-scene]')).toHaveCount(0);
    await studio.getByLabel('Façade sud').selectOption({ index: 1 });
    await expect(studio.locator('[data-scene=exterior]')).toBeVisible();
    await button('Cotes').click();
    await expect(studio.getByRole('img', { name: 'Plan coté du rez-de-chaussée' })).toBeVisible();
    await studio.getByRole('group', { name: 'Feuille cotée' }).getByRole('button', { name: 'Façade sud' }).click();
    await expect(studio.getByRole('img', { name: 'Élévation cotée de la façade sud' })).toBeVisible();
    await button('Extérieur').click();
    await button('Bardage').click();
    await button('Chêne').click();
    await button('Sauge').click();
    const label = 'Bois ' + width;
    await studio.getByLabel('Nom de la variante').fill(label);
    await button('Enregistrer la variante').click();
    await expect(button('Vérifier et réessayer')).toBeVisible();
    await button('Vérifier et réessayer').click();
    await expect(button('Reprendre ' + label)).toBeVisible();
    assert.equal(writes.length, 2);
    assert.equal(writes[0], writes[1]);
    assert.equal(read().variants.length, before.variants.length + 1);
    await open();
    await button('Reprendre ' + label).click();
    await expect(button('Chêne')).toHaveAttribute('aria-pressed', 'true');
    await button('Pierre').click();
    await button('Comparer').click();
    await studio.getByRole('slider').press('ArrowRight');
    await expect(studio.getByRole('slider')).toHaveValue('51');
    await capture('comparaison');
    await button('Intérieur').click();
    await expect(studio.locator('[data-scene=interior]')).toBeVisible();
    await expect(studio.getByRole('slider')).toHaveCount(0);
    await button('Cuir cognac').click();
    await studio.getByLabel('Nom de la variante').fill('Séjour ' + width);
    await studio.getByText(/^Coût théorique/).click();
    await studio.getByLabel('Barème de comparaison').selectOption('gemini');
    await button('Enregistrer la variante').click();
    await expect(button('Reprendre Séjour ' + width)).toBeVisible();
    const after = read();
    assert.equal(after.quota.used, before.quota.used + 2);
    assert.equal(after.simulatedBudget.usedMicros, before.simulatedBudget.usedMicros + 39508 + 36654);
    assert(after.variants.every(v => v.mode === 'simulation' && v.cost.actualMicros === null));
    await studio.getByText('Sources et paramètres enregistrés', { exact: true }).first().click();
    await expect(studio.getByText('SHA-256 ' + sheets.plan.sha256Hex, { exact: true }).first()).toBeVisible();
    await capture('interieur');
    denied = true;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(studio).toHaveCount(0);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    return { width, variants: 2, retryDeduplicated: true, simulatedMicros: 76162, accessRefused: true,
      externalRequestsSent: 0, inheritedFontRequestsBlocked: blockedFonts.length };
  } catch (error) {
    if (evidence) await page.screenshot({ path: join(evidence, width + '-failure.png') }).catch(() => undefined);
    console.error({ errors, unexpected, width, attempts: writes.length });
    throw error;
  } finally { await context.close(); }
}

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const browser = await chromium.launch({ executablePath, channel: !executablePath && process.platform === 'win32' ? 'msedge' : undefined });
try {
  const runs = [await check(browser, 1440), await check(browser, 390)];
  const report = JSON.stringify({ runs, PostgreSQL: 17, simulation: true });
  if (evidence) await writeFile(join(evidence, 'result.json'), report);
  console.log(report);
} finally { await browser.close(); }
