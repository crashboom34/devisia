import assert from 'node:assert/strict';
import { chromium, expect as playwrightExpect } from '@playwright/test';

const origin = new URL(process.argv[2]).origin;
assert.equal(new URL(origin).hostname, '127.0.0.1', 'A local development app is required');
const backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:55372').origin;
assert.equal(new URL(backend).hostname, '127.0.0.1', 'The synthetic backend must stay on loopback');
const expect = playwrightExpect.configure({ timeout: 45_000 });
const superId = '16800000-0000-4000-8000-000000000001';
const adminId = '16800000-0000-4000-8000-000000000002';

const tiers = [['starter', 'Starter'], ['business', 'Business'], ['pro', 'Pro']]
  .map(([name, display_name]) => ({ name, display_name }));
const offers = Object.fromEntries(tiers.map(tier => [tier.name, [`Fonction ${tier.display_name}`]]));

function session(userId) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = { id: userId, email: `${userId}@example.test`, role: 'authenticated', aud: 'authenticated' };
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: userId, role: 'authenticated', exp: expiresAt })}.test`,
    refresh_token: 'synthetic-plan-preview-refresh', expires_in: 3600, expires_at: expiresAt,
    token_type: 'bearer', user,
  };
}

async function openFixture(browser, role, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'Europe/Paris' });
  context.setDefaultNavigationTimeout(120_000);
  const stored = session(role === 'super_admin' ? superId : adminId);
  await context.addInitScript(userSession => {
    localStorage.setItem('sb-127-auth-token', JSON.stringify(userSession));
  }, stored);
  const requests = [];
  const writes = [];
  const unexpected = [];
  const errors = [];
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    if (['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname)) return route.abort();
    if (url.origin !== backend) {
      unexpected.push(`${request.method()} ${url.origin}${url.pathname}`);
      return route.abort();
    }
    const headers = {
      'access-control-allow-origin': origin,
      'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*',
      'access-control-allow-methods': 'GET, HEAD, OPTIONS',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    requests.push(`${request.method()} ${url.pathname}`);
    const readonlyRpc = request.method() === 'POST' && url.pathname === '/rest/v1/rpc/list_commercial_access_admin';
    if (!['GET', 'HEAD'].includes(request.method()) && !readonlyRpc) writes.push(`${request.method()} ${url.pathname}`);
    assert.equal(request.headers().authorization, `Bearer ${stored.access_token}`);
    if (url.pathname === '/auth/v1/user') return route.fulfill({ status: 200, headers, json: stored.user });
    if (url.pathname === '/rest/v1/admin_users') return route.fulfill({ status: 200, headers, json: { role } });
    if (readonlyRpc) return route.fulfill({ status: 200, headers, json: { tiers, offers } });
    if (['/rest/v1/profiles', '/rest/v1/user_subscriptions', '/rest/v1/api_usage_logs'].includes(url.pathname)) {
      return route.fulfill({ status: 200, headers: { ...headers, 'content-range': '0-0/0' }, json: [] });
    }
    unexpected.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 404, headers, json: { code: 'UNKNOWN_FIXTURE_REQUEST' } });
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  return { context, page, requests, writes, unexpected, errors };
}

async function checkSuperAdmin(browser, width) {
  const fixture = await openFixture(browser, 'super_admin', width);
  const { context, page, requests, writes, unexpected, errors } = fixture;
  try {
    await page.goto(`${origin}/admin`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Super Administration' })).toBeVisible();
    await page.getByRole('link', { name: /Aperçu des offres/ }).click();
    for (const tier of ['Starter', 'Business', 'Pro']) {
      await page.getByRole('button', { name: `Aperçu ${tier}`, exact: true }).click();
      await expect(page.getByRole('region', { name: `Aperçu ${tier}` })).toBeVisible();
    }
    await expect(page.getByText('Lecture seule', { exact: true })).toBeVisible();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    assert(requests.includes('POST /rest/v1/rpc/list_commercial_access_admin'));
    assert(!requests.some(request => request.includes('switch_admin_plan')));
    assert.deepEqual(writes, []);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

async function checkOrdinaryAdmin(browser) {
  const fixture = await openFixture(browser, 'admin', 390);
  const { context, page, requests, writes, unexpected, errors } = fixture;
  try {
    await page.goto(`${origin}/admin#simulation`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Dashboard Administrateur' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Aperçu des offres/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Aperçu (Starter|Business|Pro)/ })).toHaveCount(0);
    assert(!requests.some(request => request.includes('list_commercial_access_admin')));
    assert.deepEqual(writes, []);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined });
try {
  await checkSuperAdmin(browser, 1440);
  await checkSuperAdmin(browser, 390);
  await checkOrdinaryAdmin(browser);
  console.log('Aperçus Starter, Business et Pro : lecture seule Super Administrateur, desktop et mobile, zéro écriture.');
} finally {
  await browser.close();
}
