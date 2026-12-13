import http from 'node:http';
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const playwrightRoot = process.env.PLAYWRIGHT_PATH;
const browserExecutable = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const visionEvidence = process.env.VISION_ADMIN_EVIDENCE;
if (visionEvidence) await mkdir(visionEvidence, { recursive: false });

if (!playwrightRoot || !browserExecutable) {
  throw new Error('PLAYWRIGHT_PATH and PLAYWRIGHT_CHROMIUM_PATH are required.');
}

const { chromium } = await import(pathToFileURL(path.join(playwrightRoot, 'index.mjs')).href);
const appPort = Number(process.env.E2E_APP_PORT ?? 3107);
const apiPort = Number(process.env.E2E_API_PORT ?? 54331);
const appOrigin = `http://127.0.0.1:${appPort}`;
const apiOrigin = `http://127.0.0.1:${apiPort}`;
const anonKey = makeJwt({ role: 'anon', iss: 'supabase-demo' });
const superToken = makeJwt({ sub: 'super-user', role: 'authenticated', testRole: 'super_admin', exp: 4_102_444_800 });
const adminToken = makeJwt({ sub: 'admin-user', role: 'authenticated', testRole: 'admin', exp: 4_102_444_800 });
const usageRanges = [];
const requestedPaths = [];

function makeJwt(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.test`;
}

function json(response, status, body, extraHeaders = {}) {
  response.writeHead(status, {
    'access-control-allow-origin': appOrigin,
    'access-control-allow-headers': 'accept, accept-profile, authorization, apikey, content-profile, content-type, prefer, range, range-unit, x-client-info',
    'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'access-control-expose-headers': 'content-range',
    'content-type': 'application/json',
    ...extraHeaders,
  });
  response.end(JSON.stringify(body));
}

function roleFrom(request) {
  const token = request.headers.authorization?.replace(/^Bearer\s+/i, '');
  return token === superToken ? 'super_admin' : token === adminToken ? 'admin' : null;
}

function model(apiId = 'gpt-6.2-sol') {
  const identity = {
    'gpt-6-luna': ['00000000-0000-4000-8000-000000000001', 'GPT-6 Luna'],
    'gpt-6.1-terra': ['00000000-0000-4000-8000-000000000002', 'GPT-6.1 Terra'],
    'gpt-6.2-sol': ['00000000-0000-4000-8000-000000000003', 'GPT-6.2 Sol'],
    'gpt-6.2-astra': ['00000000-0000-4000-8000-000000000004', 'GPT-6.2 Astra'],
  }[apiId];
  if (!identity) throw new Error(`Unknown fixture model: ${apiId}`);
  return {
    id: identity[0],
    provider: 'openai',
    model_id: apiId,
    display_name: identity[1],
    description: 'Modèle isolé de test',
    is_active: true,
    availability: 'available',
    lifecycle_status: 'current',
    catalog_category: 'operational',
    input_cost_usd_per_million: 1,
    cached_input_cost_usd_per_million: 0.1,
    output_cost_usd_per_million: 4,
    supports_structured_outputs: true,
    supports_tools: true,
    supports_vision: true,
    supports_audio: false,
    reasoning_efforts: ['low', 'medium'],
    context_window_tokens: 128000,
    max_output_tokens: 16384,
    pricing_verified_at: new Date().toISOString(),
    metadata_source: 'https://example.test/fixture',
    last_discovered_at: new Date().toISOString(),
  };
}

function usageEvent(index) {
  return {
    id: `usage-${index}`,
    request_id: `request-${index}`,
    organization_id: '00000000-0000-4000-8000-000000000020',
    user_id: 'super-user',
    tier_id: '00000000-0000-4000-8000-000000000010',
    feature_key: 'quote_generation',
    routing_mode: 'automatic',
    provider_key: 'openai',
    model_id: model().id,
    status: 'success',
    input_tokens: 10,
    output_tokens: 5,
    cached_input_tokens: 0,
    reasoning_tokens: 0,
    total_tokens: 15,
    estimated_cost_usd_micros: 30,
    actual_cost_usd_micros: index % 2 === 0 ? 28 : null,
    latency_ms: 120,
    error_code: null,
    created_at: new Date(Date.now() - index * 1_000).toISOString(),
  };
}

const mockApi = http.createServer((request, response) => {
  if (request.method === 'OPTIONS') return json(response, 204, null);
  const url = new URL(request.url, apiOrigin);
  requestedPaths.push(`${request.method} ${url.pathname}${url.search}`);
  const role = roleFrom(request);

  if (url.pathname === '/auth/v1/user') {
    const id = role === 'super_admin' ? 'super-user' : role === 'admin' ? 'admin-user' : null;
    return id
      ? json(response, 200, { id, email: `${id}@example.test`, role: 'authenticated', aud: 'authenticated' })
      : json(response, 401, { message: 'invalid test token' });
  }

  if (url.pathname === '/rest/v1/admin_users') {
    return json(response, 200, role ? [{ role }] : [], { 'content-range': role ? '0-0/1' : '*/0' });
  }

  if (url.pathname === '/rest/v1/rpc/admin_list_ai_tier_entitlements') {
    return role === 'super_admin'
      ? json(response, 200, [
        {
          id: '00000000-0000-4000-8000-000000000010', name: 'starter', display_name: 'Starter', price_monthly: 9.99,
          ai_default_model_id: model('gpt-6-luna').id, ai_premium_model_id: null,
          ai_max_reasoning_effort: 'low', ai_monthly_request_limit: 10, ai_monthly_token_limit: 100_000,
          ai_monthly_budget_usd_micros: 1_000_000, ai_allow_manual_model: false,
          allowed_model_ids: [model('gpt-6-luna').id],
        },
        {
          id: '00000000-0000-4000-8000-000000000011', name: 'business', display_name: 'Business', price_monthly: 19.99,
          ai_default_model_id: model('gpt-6.1-terra').id, ai_premium_model_id: null,
          ai_max_reasoning_effort: 'medium', ai_monthly_request_limit: 100, ai_monthly_token_limit: 500_000,
          ai_monthly_budget_usd_micros: 5_000_000, ai_allow_manual_model: true,
          allowed_model_ids: [model('gpt-6.1-terra').id],
        },
        {
          id: '00000000-0000-4000-8000-000000000012', name: 'pro', display_name: 'Pro', price_monthly: 29.99,
          ai_default_model_id: model('gpt-6.2-sol').id, ai_premium_model_id: null,
          ai_max_reasoning_effort: 'high', ai_monthly_request_limit: 999999, ai_monthly_token_limit: 1_000_000,
          ai_monthly_budget_usd_micros: 10_000_000, ai_allow_manual_model: false,
          allowed_model_ids: [model('gpt-6.2-sol').id],
        },
      ])
      : json(response, 403, { code: '42501', message: 'super_admin required' });
  }

  if (url.pathname === '/rest/v1/ai_providers') {
    return json(response, 200, [{
      key: 'openai', display_name: 'OpenAI', is_active: true, connection_status: 'connected',
      last_checked_at: new Date().toISOString(), last_latency_ms: 42, last_error_code: null,
    }, {
      key: 'openrouter', display_name: 'OpenRouter', is_active: false, connection_status: 'unknown',
      last_checked_at: null, last_latency_ms: null, last_error_code: null,
    }]);
  }
  if (url.pathname === '/rest/v1/ai_models') return json(response, 200, [
    model('gpt-6-luna'), model('gpt-6.1-terra'), model('gpt-6.2-sol'), model('gpt-6.2-astra'),
  ]);
  if (url.pathname === '/rest/v1/plan_ai_policies') return json(response, 200, [
    {
      id: 'policy-starter', tier_id: '00000000-0000-4000-8000-000000000010', task_type: 'quote_generation',
      routing_mode: 'automatic', primary_model_id: model('gpt-6-luna').id, fallback_model_id: null,
      reasoning_effort: 'low', max_output_tokens: 2048, max_cost_usd_micros: 50_000, enabled: true,
    },
    {
      id: 'policy-business', tier_id: '00000000-0000-4000-8000-000000000011', task_type: 'quote_generation',
      routing_mode: 'automatic', primary_model_id: model('gpt-6.1-terra').id, fallback_model_id: null,
      reasoning_effort: 'medium', max_output_tokens: 4096, max_cost_usd_micros: 250_000, enabled: true,
    },
    {
      id: 'policy-pro', tier_id: '00000000-0000-4000-8000-000000000012', task_type: 'quote_generation',
      routing_mode: 'automatic', primary_model_id: model('gpt-6.2-sol').id, fallback_model_id: null,
      reasoning_effort: 'high', max_output_tokens: 6000, max_cost_usd_micros: 500_000, enabled: true,
    },
  ]);
  if (url.pathname === '/rest/v1/ai_system_settings') {
    return json(response, 200, [{
      id: true, emergency_stop: false, expose_model_names_to_clients: false,
      default_routing_mode: 'automatic', updated_at: new Date().toISOString(),
    }]);
  }
  if (url.pathname === '/rest/v1/ai_budget_limits') {
    return json(response, 200, [{
      id: '00000000-0000-4000-8000-000000000030', scope_type: 'global', organization_id: null,
      tier_id: null, user_id: null, monthly_limit_usd_micros: 30_000_000,
      per_request_limit_usd_micros: 500_000, alert_thresholds: [50, 75, 90, 100], hard_stop: true, enabled: true,
    }]);
  }
  if (url.pathname === '/rest/v1/organizations') {
    return json(response, 200, [{ id: '00000000-0000-4000-8000-000000000020', name: 'Entreprise Test' }]);
  }
  if (url.pathname === '/rest/v1/profiles') {
    return json(response, 200, [{ id: 'super-user', email: 'super-user@example.test' }]);
  }
  if (url.pathname === '/rest/v1/user_subscriptions') {
    return json(response, 200, [{ tier_id: '00000000-0000-4000-8000-000000000010' }]);
  }
  if (url.pathname === '/rest/v1/ai_budget_reservations') {
    if (url.searchParams.get('status') === 'eq.reserved') {
      return json(response, 200, [{
        id: '00000000-0000-4000-8000-000000000040', request_id: 'stale-request-1',
        tier_id: '00000000-0000-4000-8000-000000000010', feature_key: 'quote_generation',
        model_id: model().id, estimated_cost_usd_micros: 500, estimated_tokens: 100,
        status: 'reserved', period_start: '2026-12-01',
        created_at: '2026-12-01T08:00:00.000Z', expires_at: '2026-12-01T08:05:00.000Z',
      }]);
    }
    return json(response, 200, []);
  }
  if (url.pathname === '/rest/v1/ai_usage_events') {
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const limit = Number(url.searchParams.get('limit') ?? 1000);
    const range = `${offset}-${offset + limit - 1}`;
    usageRanges.push(range);
    const [start, end] = range.split('-').map(Number);
    const all = Array.from({ length: 1005 }, (_, index) => usageEvent(index));
    const rows = all.slice(start, Math.min(end + 1, all.length));
    return json(response, 200, rows, { 'content-range': `${start}-${start + rows.length - 1}/${all.length}` });
  }

  if (url.pathname === '/rest/v1/rpc/list_commercial_access_admin') {
    return json(response, 403, { code: '42501', message: 'Simulated commercial access unavailable' });
  }
  // The legacy /admin landing page performs additional safe, read-only requests.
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

function session(token, id) {
  return {
    access_token: token,
    refresh_token: `refresh-${id}`,
    expires_in: 2_000_000_000,
    expires_at: 4_102_444_800,
    token_type: 'bearer',
    user: { id, email: `${id}@example.test`, role: 'authenticated', aud: 'authenticated' },
  };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitForUsagePagination() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (usageRanges.length >= 2) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Usage pagination did not complete. Observed ranges: ${usageRanges.join(', ') || 'none'}. Requests: ${requestedPaths.slice(-20).join(' | ')}`);
}

let browser;
try {
  await waitForApp();
  // Compile the actual development routes before measuring browser behavior.
  // Keep the normal Playwright navigation timeouts once compilation has ended.
  for (const route of ['/admin', '/admin/ai', '/admin/beta']) {
    const response = await fetch(appOrigin + route, { redirect: 'error', signal: AbortSignal.timeout(180_000) });
    assert(response.ok, 'Cannot prepare local fixture ' + route + ' (' + response.status + ').');
    await response.arrayBuffer();
  }
  browser = await chromium.launch({ executablePath: browserExecutable, headless: true });

  const superContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await superContext.addInitScript(({ storedSession }) => {
    localStorage.setItem('sb-127-auth-token', JSON.stringify(storedSession));
  }, { storedSession: session(superToken, 'super-user') });
  const superPage = await superContext.newPage();
  const pageErrors = [];
  superPage.on('pageerror', (error) => pageErrors.push(error.message));
  await superPage.goto(`${appOrigin}/admin/ai`, { waitUntil: 'domcontentloaded' });
  await superPage.getByRole('heading', { name: 'Intelligence artificielle', exact: true }).waitFor({ timeout: 180_000 });
  await superPage.getByText('Connexions API', { exact: true }).waitFor();
  await superPage.getByText('OpenAI', { exact: true }).waitFor({ timeout: 60_000 });
  assert(await superPage.getByRole('button', { name: 'Tester la connexion' }).count() === 2, 'OpenAI and OpenRouter diagnostic buttons are not both available.');
  await waitForUsagePagination();
  assert(usageRanges.some((value) => value.startsWith('0-999')), 'The first 1000-row usage page was not requested.');
  assert(usageRanges.some((value) => value.startsWith('1000-1999')), 'Usage pagination stopped at the PostgREST 1000-row cap.');
  const tabNames = ['Connexions', 'Modèles', 'Abonnements', 'Routage', 'Modes', 'Consommation', 'Budgets'];
  for (const name of tabNames) {
    await superPage.getByRole('tab', { name }).click();
  }
  await superPage.getByRole('tab', { name: 'Routage' }).click();
  await superPage.getByText('Ajouter une règle', { exact: true }).waitFor();
  assert(await superPage.getByText('Configuration commerciale à vérifier', { exact: true }).count() === 0, 'Valid commercial matrix is reported as incoherent.');
  await superPage.getByRole('tab', { name: 'Abonnements' }).click();
  const commercialModels = { Starter: 'GPT-6 Luna', Business: 'GPT-6.1 Terra', Pro: 'GPT-6.2 Sol' };
  const catalogueModels = [...Object.values(commercialModels), 'GPT-6.2 Astra'];
  for (const [plan, expected] of Object.entries(commercialModels)) {
    const card = superPage.getByRole('region', { name: plan, exact: true });
    await card.getByRole('heading', { name: plan, exact: true }).waitFor();
    for (const name of catalogueModels) {
      if (name !== expected) assert(await card.getByRole('checkbox', { name, exact: true }).isDisabled(),
        `Unexpected permission to add ${name} to ${plan}.`);
      assert(await card.getByRole('checkbox', { name, exact: true }).isChecked() === (name === expected),
        `Unexpected entitlement for ${plan} / ${name}.`);
    }
  }
  await superPage.getByRole('tab', { name: 'Modèles' }).click();
  const metadataLabels = superPage.getByText('Source des métadonnées', { exact: true });
  await metadataLabels.first().waitFor();
  assert(await metadataLabels.count() === 3, 'Only the three commercial references should be shown initially.');
  const preview = superPage.locator('details').filter({ hasText: 'Devisia Vision' });
  await preview.locator('summary').click();
  await preview.getByText('Ambiance intérieure', { exact: true }).waitFor();
  assert(await preview.getByRole('button').count() === 0, 'Vision cannot expose an activation control.');
  const count = preview.getByLabel('Images comparées');
  await count.selectOption('4');
  assert(await preview.getByText(/0,158032/).count() === 2, 'The two OpenAI samples must price four requests.');
  assert(await preview.getByText(/0,146616/).count() === 1, 'The Google sample must price four requests.');
  const omitDevIndicator = 'nextjs-portal { visibility: hidden !important }';
  if (visionEvidence) {
    await superPage.setViewportSize({ width: 1440, height: 1480 });
    await superPage.evaluate(() => window.scrollTo(0, 0));
    await preview.screenshot({ path: path.join(visionEvidence, 'ia-1440.png'), style: omitDevIndicator });
    await superPage.setViewportSize({ width: 1440, height: 900 });
  }
  await preview.locator('summary').click();
  await superPage.getByRole('combobox', { name: 'Catégorie du catalogue' }).click();
  await superPage.getByRole('option', { name: 'Modèles opérationnels', exact: true }).click();
  assert(await metadataLabels.count() === 4, 'The operational filter should include all operational models.');
  await superPage.getByLabel('Recherche', { exact: true }).fill('AStra');
  assert(await metadataLabels.count() === 1, 'Search must ignore case.');
  await superPage.getByLabel('Recherche', { exact: true }).clear();
  await superPage.getByLabel('Modèle à vérifier').click();
  await superPage.getByRole('option', { name: /GPT-6\.2 Sol/ }).click();
  await superPage.getByText('Prêt pour une validation administrative', { exact: true }).waitFor();
  await superPage.getByRole('tab', { name: 'Consommation' }).click();
  await superPage.getByText('Coût facturé vérifié : indisponible', { exact: true }).waitFor();
  await superPage.getByLabel('Taux manuel : 1 EUR en USD').waitFor();
  await superPage.getByRole('tab', { name: 'Budgets' }).click();
  await superPage.getByText('Budget global mensuel', { exact: true }).waitFor();
  await superPage.getByText('Réservations expirées à examiner', { exact: true }).waitFor();
  await superPage.getByLabel('Preuve vérifiable').waitFor();
  await superPage.goto(appOrigin + '/admin/beta', { waitUntil: 'domcontentloaded' });
  await superPage.getByText(/Impossible de charger le centre commercial/).waitFor();
  const locked = superPage.locator('details').filter({ hasText: 'Devisia Vision' });
  await locked.locator('summary').click();
  await locked.getByText('Conditions avant toute ouverture').waitFor();
  assert(await locked.locator('input,button,select,a').count() === 0, 'No Vision action on commercial RPC failure.');
  if (visionEvidence) await locked.screenshot({ path: path.join(visionEvidence, 'commercial-1440.png'), style: omitDevIndicator });
  assert(pageErrors.length === 0, `Browser page errors: ${pageErrors.join('; ')}`);
  await superContext.close();

  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await mobileContext.addInitScript(({ storedSession }) => {
    localStorage.setItem('sb-127-auth-token', JSON.stringify(storedSession));
  }, { storedSession: session(superToken, 'super-user') });
  const mobilePage = await mobileContext.newPage();
  await mobilePage.goto(`${appOrigin}/admin/ai`, { waitUntil: 'domcontentloaded' });
  await mobilePage.getByRole('heading', { name: 'Intelligence artificielle', exact: true }).waitFor({ timeout: 180_000 });
  await mobilePage.getByRole('tab', { name: 'Modèles' }).click();
  await mobilePage.locator('details').filter({ hasText: 'Devisia Vision' }).locator('summary').click();
  await mobilePage.getByLabel('Images comparées').waitFor();
  const height = await mobilePage.getByLabel('Images comparées').evaluate(node => node.getBoundingClientRect().height);
  assert(height >= 44, 'The mobile select must have a 44px touch target.');
  if (visionEvidence) await mobilePage.locator('details[open]').filter({ hasText: 'Devisia Vision' })
    .screenshot({ path: path.join(visionEvidence, 'ia-mobile.png'), style: omitDevIndicator });
  const overflow = await mobilePage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert(overflow <= 1, `Mobile document overflows horizontally by ${overflow}px.`);
  await mobileContext.close();

  const adminContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await adminContext.addInitScript(({ storedSession }) => {
    localStorage.setItem('sb-127-auth-token', JSON.stringify(storedSession));
  }, { storedSession: session(adminToken, 'admin-user') });
  const adminPage = await adminContext.newPage();
  await adminPage.goto(`${appOrigin}/admin/ai`, { waitUntil: 'domcontentloaded' });
  await adminPage.waitForURL(`${appOrigin}/admin`, { timeout: 60_000 });
  await adminPage.getByRole('heading', { name: 'Dashboard Administrateur', exact: true }).waitFor({ timeout: 60_000 });
  assert(await adminPage.getByRole('link', { name: 'Ouvrir le centre IA' }).count() === 0, 'Non-super admin can see the AI Control Center entry.');
  assert(await adminPage.getByText('Devisia Vision', { exact: true }).count() === 0, 'Unexpected Vision preview.');
  await adminContext.close();

  console.log(JSON.stringify({
    ok: true,
    verified: ['super-admin access', 'non-super redirect', 'seven tabs', 'commercial Starter/Business/Pro matrix', 'OpenAI/OpenRouter diagnostics', 'route creation control', 'model metadata controls', 'budget controls', 'stale reservation reconciliation', '1000+ usage pagination', 'mobile overflow'],
    usageRanges: [...new Set(usageRanges)],
  }));
} catch (error) {
  console.error(`Next log:\n${nextLog}`);
  console.error(`Mock requests: ${requestedPaths.slice(-30).join(' | ')}`);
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
