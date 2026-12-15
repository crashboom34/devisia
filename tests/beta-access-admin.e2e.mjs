import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as playwrightExpect } from '@playwright/test';

// Start Next dev with NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54332 and
// NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_isolated_beta_fixture.
// Run with node tests/beta-access-admin.e2e.mjs http://127.0.0.1:<app-port>.
const origin = new URL(process.argv[2]).origin;
assert.equal(new URL(origin).hostname, '127.0.0.1', 'A local development app is required');
const mockUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54332');
assert.equal(mockUrl.protocol, 'http:', 'The test backend must use HTTP loopback');
assert.equal(mockUrl.hostname, '127.0.0.1', 'The test backend must use HTTP loopback');
const backend = mockUrl.origin;
const expect = playwrightExpect.configure({ timeout: 15_000 });
const evidence = process.env.BETA_ACCESS_E2E_EVIDENCE;
if (evidence) await mkdir(evidence, { recursive: true });

const superId = 'be700001-0000-4000-8000-000000000001';
const adminId = 'be700002-0000-4000-8000-000000000002';
const pilotId = 'be700010-0000-4000-8000-000000000010';
const otherId = 'be700020-0000-4000-8000-000000000020';
const core = 'plans_metres';
const listRpc = '/rest/v1/rpc/list_beta_access_admin';
const modeRpc = '/rest/v1/rpc/set_beta_feature_mode_admin';
const grantRpc = '/rest/v1/rpc/set_beta_organization_access_admin';

function session(userId) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = { id: userId, email: `${userId}@example.test`, role: 'authenticated', aud: 'authenticated' };
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: userId, role: 'authenticated', exp: expiresAt })}.test`,
    refresh_token: 'synthetic-beta-refresh',
    expires_in: 3600,
    expires_at: expiresAt,
    token_type: 'bearer',
    user,
  };
}

async function openFixture(browser, width, role) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'Europe/Paris' });
  context.setDefaultNavigationTimeout(120_000);
  const userId = role === 'super_admin' ? superId : adminId;
  const stored = session(userId);
  await context.addInitScript(userSession => {
    if (location.hostname === '127.0.0.1') localStorage.setItem('sb-127-auth-token', JSON.stringify(userSession));
  }, stored);

  const writes = [];
  const paths = [];
  const unexpected = [];
  const audit = [];
  const controls = { listFailure: false, plansGloballyEnabled: false };
  let mode = 'closed';
  let grant;

  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    if (['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname)) return route.abort();
    if (url.origin !== backend) {
      unexpected.push(`${url.origin}${url.pathname}`);
      return route.abort();
    }

    const headers = {
      'access-control-allow-origin': origin,
      'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*',
      'access-control-allow-methods': 'GET, POST, HEAD, OPTIONS',
    };
    const respond = (status, json) => route.fulfill(json === undefined ? { status, headers } : { status, headers, json });
    if (request.method() === 'OPTIONS') return respond(204);
    paths.push(url.pathname);
    assert.equal(request.headers().authorization, `Bearer ${stored.access_token}`);
    if (url.pathname === '/auth/v1/user') return respond(200, stored.user);
    if (url.pathname === '/rest/v1/admin_users') return respond(200, { role });
    if (url.pathname === listRpc) {
      if (role !== 'super_admin') return respond(403, { code: '42501' });
      if (controls.listFailure) return respond(503, { code: 'PGRST000' });
      return respond(200, {
        plans_globally_enabled: controls.plansGloballyEnabled,
        features: [
          { feature_key: 'plans_3d', mode: 'closed', available: true },
          { feature_key: 'plans_architectural', mode: 'closed', available: false },
          { feature_key: 'plans_document_ai', mode: 'closed', available: false },
          { feature_key: core, mode, available: true },
          { feature_key: 'plans_purchasing', mode: 'closed', available: true },
          { feature_key: 'plans_refinement', mode: 'closed', available: true },
        ],
        organizations: [
          { organization_id: pilotId, name: 'Entreprise pilote' },
          { organization_id: otherId, name: 'Autre entreprise' },
        ],
        grants: grant ? [grant] : [],
        audit,
      });
    }
    if ([modeRpc, grantRpc].includes(url.pathname)) {
      assert.equal(role, 'super_admin');
      assert.equal(request.method(), 'POST');
      const payload = request.postDataJSON();
      assert.equal(payload.p_feature_key, core);
      writes.push({ path: url.pathname, payload });
      const now = new Date().toISOString();
      const entry = {
        id: `audit-${writes.length}`,
        feature_key: core,
        actor_user_id: userId,
        reason: payload.p_reason,
        created_at: now,
      };
      if (url.pathname === modeRpc) {
        audit.unshift({ ...entry, organization_id: null, action: 'feature_mode_changed', previous_state: { mode }, new_state: { mode: payload.p_mode } });
        mode = payload.p_mode;
      } else {
        grant = {
          feature_key: core,
          organization_id: payload.p_organization_id,
          starts_at: grant?.starts_at ?? now,
          expires_at: payload.p_enabled ? payload.p_expires_at : grant?.expires_at,
          revoked_at: payload.p_enabled ? null : now,
        };
        audit.unshift({ ...entry, organization_id: grant.organization_id, action: payload.p_enabled ? 'access_granted' : 'access_revoked', new_state: grant });
      }
      return respond(204);
    }
    if (['/rest/v1/profiles', '/rest/v1/user_subscriptions', '/rest/v1/api_usage_logs'].includes(url.pathname)) {
      return respond(200, []);
    }
    unexpected.push(url.pathname);
    return respond(404, { code: 'UNKNOWN_FIXTURE_REQUEST' });
  });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  return { context, page, controls, writes, paths, errors, unexpected };
}

async function checkSuperAdmin(browser, width) {
  const { context, page, controls, writes, errors, unexpected } = await openFixture(browser, width, 'super_admin');
  try {
    await page.goto(`${origin}/admin`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('link', { name: 'Gérer les accès bêta' }).click();
    await page.waitForURL(`${origin}/admin/beta`, { timeout: 120_000 });
    await expect(page.getByRole('heading', { name: 'Accès bêta', level: 1 })).toBeVisible();
    await expect(page.getByText('Aucune modification enregistrée.')).toBeVisible();
    await expect(page.getByText(/est à l’arrêt au niveau global/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Modifier le mode' })).toBeDisabled();

    await page.getByRole('button', { name: /IA documentaire.*Verrouillée/ }).click();
    await expect(page.getByText('Capacité indisponible pour les entreprises.')).toBeVisible();
    await expect(page.getByLabel('Nouveau mode')).toHaveCount(0);
    assert.equal(writes.length, 0);
    await page.getByRole('button', { name: 'Plans & Métrés Fermé' }).click();

    controls.listFailure = true;
    await page.getByRole('button', { name: 'Actualiser' }).click();
    await expect(page.getByRole('alert').filter({ hasText: /Impossible de charger/ })).toBeVisible();
    await expect(page.getByLabel('Nouveau mode')).toHaveCount(0);
    controls.listFailure = false;
    controls.plansGloballyEnabled = true;
    await page.getByRole('button', { name: 'Actualiser' }).click();
    await expect(page.getByText(/est à l’arrêt au niveau global/)).toHaveCount(0);

    await page.getByLabel('Nouveau mode').selectOption('beta');
    const edit = page.getByRole('button', { name: 'Modifier le mode' });
    await edit.click();
    const dialog = page.getByRole('dialog');
    const reason = dialog.getByLabel('Motif du changement');
    const confirm = dialog.getByRole('button', { name: 'Confirmer' });
    await expect(confirm).toBeDisabled();
    await reason.fill('   ');
    await expect(confirm).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(edit).toBeFocused();
    assert.equal(writes.length, 0);
    await edit.click();
    await reason.fill('  Pilote synthétique  ');
    await confirm.click();
    await expect(page.getByText('Mode actuel · Bêta')).toBeVisible();
    await expect(page.getByLabel('Nouveau mode')).toHaveValue('beta');
    assert.deepEqual(writes.at(-1), { path: modeRpc, payload: { p_feature_key: core, p_mode: 'beta', p_reason: 'Pilote synthétique' } });

    await page.getByLabel('Entreprise', { exact: true }).selectOption(pilotId);
    await page.getByRole('button', { name: 'Accorder le droit pilote' }).click();
    await reason.fill('Entreprise témoin');
    const expiry = dialog.getByLabel('Expiration (facultative)');
    await expiry.fill('2000-01-01T10:00');
    await confirm.click();
    await expect(dialog.getByRole('alert')).toHaveText(/dans le futur/);
    assert.equal(writes.length, 1);
    await expiry.fill('2099-12-01T10:00');
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    if (evidence) await page.screenshot({ path: join(evidence, `beta-dialog-${width}.png`) });
    await confirm.click();
    await expect(page.getByText('Droit accordé', { exact: true })).toBeVisible();
    await expect(page.getByText(/Expiration prévue le/)).toBeVisible();
    assert.deepEqual(writes.at(-1), { path: grantRpc, payload: {
      p_feature_key: core,
      p_organization_id: pilotId,
      p_enabled: true,
      p_reason: 'Entreprise témoin',
      p_expires_at: '2099-12-01T09:00:00.000Z',
    } });

    await page.getByLabel('Entreprise', { exact: true }).selectOption(otherId);
    await expect(page.getByText('Aucun droit enregistré')).toBeVisible();
    await page.getByLabel('Entreprise', { exact: true }).selectOption(pilotId);
    await page.getByRole('button', { name: 'Révoquer le droit pilote' }).click();
    await reason.fill('Fin du pilote');
    await confirm.click();
    await expect(page.getByText('Droit révoqué', { exact: true })).toBeVisible();
    await expect(page.getByText('Fin du pilote', { exact: true })).toBeVisible();
    assert.equal(writes.at(-1).payload.p_enabled, false);

    await page.getByRole('button', { name: 'Accorder le droit pilote' }).click();
    await reason.fill('Nouvelle qualification');
    await confirm.click();
    await expect(page.getByText('Sans date d’expiration', { exact: true })).toBeVisible();
    assert.equal(writes.at(-1).payload.p_expires_at, null);
    assert.equal(writes.length, 4);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    if (evidence) await page.screenshot({ path: join(evidence, `beta-access-${width}.png`), fullPage: true });
    console.log(`Super Admin ${width}px: catalogue, mode, octroi, expiration, révocation, audit et reprise sur erreur.`);
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  channel: process.env.PLAYWRIGHT_CHROMIUM_PATH ? undefined : process.platform === 'win32' ? 'msedge' : undefined,
});

try {
  for (const width of [1440, 390]) await checkSuperAdmin(browser, width);

  const { context, page, paths, writes, errors, unexpected } = await openFixture(browser, 390, 'admin');
  try {
    await page.goto(`${origin}/admin/beta`, { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(`${origin}/admin`);
    await expect(page.getByRole('heading', { name: 'Dashboard Administrateur' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Gérer les accès bêta' })).toHaveCount(0);
    assert(paths.includes('/rest/v1/admin_users'));
    assert(!paths.includes(listRpc));
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    console.log('Administrateur ordinaire : redirection, lien masqué et aucun appel bêta.');
  } finally {
    await context.close();
  }
} finally {
  await browser.close();
}
