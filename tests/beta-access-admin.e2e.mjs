import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as playwrightExpect } from '@playwright/test';

// Requires two local synthetic PG17 databases devisia137_ui and devisia137_ui_mobile
// with supabase/tests/commercial-fixtures.sql + the qualified Plans pilot switch and modes.
// This adapter only replaces authentication and PostgREST transport, never the commercial RPCs.
// Start Next dev with NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54332 and
// NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_isolated_beta_fixture.
// Run with node tests/beta-access-admin.e2e.mjs http://127.0.0.1:<app-port>.
const origin = new URL(process.argv[2]).origin;
assert.equal(new URL(origin).hostname, '127.0.0.1', 'A local development app is required');
const mockUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54332');
assert.equal(mockUrl.protocol, 'http:', 'The test backend must use HTTP loopback');
assert.equal(mockUrl.hostname, '127.0.0.1', 'The test backend must use HTTP loopback');
const backend = mockUrl.origin;
const expect = playwrightExpect.configure({ timeout: 45_000 });
const evidence = process.env.BETA_ACCESS_E2E_EVIDENCE;
if (evidence) await mkdir(evidence, { recursive: true });

const superId = '13700000-0000-4000-8000-000000000001';
const pilotId = '13700000-0000-4000-8000-000000000002';
const adminId = '13700000-0000-4000-8000-000000000003';
const listRpc = '/rest/v1/rpc/list_commercial_access_admin';
const applyRpc = '/rest/v1/rpc/apply_commercial_change_admin';
const allowed = new Map([
  ['get_vision_simulation_admin', {}],
  ['list_commercial_access_admin', {}],
  ['get_commercial_quota_usage_admin', {}],
  ['get_commercial_organization_admin', { p_organization_id: 'uuid' }],
  ['preview_commercial_change_admin', { p_change: 'jsonb' }],
  ['apply_commercial_change_admin', { p_change: 'jsonb', p_token: 'text', p_reason: 'text' }],
  ['get_my_commercial_access', {}],
  ['get_commercial_offers', {}],
]);

function invoke(name, args, user, width) {
  const params = allowed.get(name);
  assert(params, 'RPC inattendue');
  assert.deepEqual(Object.keys(args).sort(), Object.keys(params).sort());
  assert([superId, pilotId, adminId].includes(user));
  const values = Object.entries(params).map(([field, type]) => {
    const value = type === 'jsonb' ? JSON.stringify(args[field]) : args[field];
    const hex = Buffer.from(value).toString('hex');
    return `${field} => convert_from(decode('${hex}', 'hex'),'UTF8')::${type}`;
  });
  const sql = `set role authenticated;
    set request.jwt.claims = '{"role":"authenticated","sub":"${user}"}';
    select public.${name}(${values.join(', ')});`;
  return readFixture(sql, width, name === 'get_vision_simulation_admin');
}

function readFixture(sql, width, simulation = false) {
  const prefix = process.env.COMMERCIAL_DB || 'devisia137_ui';
  assert(/^devisia137_ui(?:_v[0-9]+)?$/.test(prefix));
  const db = simulation ? (process.env.VISION_DB || 'devisia137_vision14_demo_ci')
    : prefix + (width === 390 ? '_mobile' : '');
  if (simulation) assert.match(db, /^devisia137_vision14_demo_[a-z0-9_]{1,24}$/);
  const port = process.env.COMMERCIAL_PG_PORT || '55457';
  assert(['55457', '55492'].includes(port));
  const output = execFileSync(process.env.COMMERCIAL_PSQL || 'psql', [
    '-X', '-qAt', '-w', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', port, '-U', 'postgres', '-d', db,
  ], {
    windowsHide: true, input: sql, encoding: 'utf8', timeout: 30000,
    env: { ...(process.env.CI ? { PGPASSWORD: process.env.PGPASSWORD } : {}), PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PGCLIENTENCODING: 'UTF8' },
  });
  return JSON.parse(output.trim() || 'null');
}

function parisInput(date) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date).replace(' ', 'T');
}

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
  const userId = role === 'super_admin' ? superId : role === 'admin' ? adminId : pilotId;
  const stored = session(userId);
  await context.addInitScript(userSession => {
    if (location.hostname === '127.0.0.1') localStorage.setItem('sb-127-auth-token', JSON.stringify(userSession));
  }, stored);

  const writes = [];
  const paths = [];
  const unexpected = [];
  const controls = { listFailure: false };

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
    if (url.pathname === listRpc && controls.listFailure) return respond(503, { code: 'PGRST000' });
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      assert.equal(request.method(), 'POST');
      const payload = request.postDataJSON() ?? {};
      if (url.pathname === applyRpc) writes.push(payload);
      try {
        return respond(200, invoke(url.pathname.split('/').pop(), payload, userId, width));
      } catch (error) {
        unexpected.push(error.message);
        return respond(500, { code: 'FIXTURE_ERROR' });
      }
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

async function capture(page, name, width) {
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, name);
  if (!evidence) return;
  const path = join(evidence, name + '-' + width + '.png');
  const style = 'nextjs-portal { visibility: hidden !important }';
  if (name === 'client') {
    await page.getByRole('region', { name: 'Mon abonnement' }).screenshot({ path, animations: 'disabled', style });
  } else {
    await page.screenshot({ path, fullPage: name !== 'impact', animations: 'disabled', style });
  }
}

async function checkSuperAdmin(browser, width) {
  const { context, page, controls, writes, errors, unexpected } = await openFixture(browser, width, 'super_admin');
  const tab = name => page.getByRole('tab', { name, exact: true }).click();
  const button = name => page.getByRole('button', { name, exact: true });
  const box = name => page.getByRole('checkbox', { name, exact: true });
  const title = 'Découverte sur plan · 7 jours';
  const dialog = page.getByRole('dialog');
  const reason = dialog.getByLabel('Motif du changement');
  const confirm = dialog.getByRole('button', { name: 'Confirmer la modification' });
  const client = (user = pilotId) => invoke('get_my_commercial_access', {}, user, width);
  const feature = key => client().features.find(item => item.feature_key === key);
  const otherCompany = client(adminId);
  const granted = data => data.features.filter(f => ['plans_metres', 'plans_3d'].includes(f.feature_key) && f.enabled);
  const campaign = name => page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) });
  const right = name => page.getByRole('article').filter({ has: box('Sélectionner ' + name) });
  async function confirmChange(message) {
    await reason.fill(message);
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    await expect(button('Actualiser')).toBeEnabled();
  }
  async function reviewTarget(reviewButton) {
    await button(reviewButton).click();
    await expect(dialog).toContainText('1 entreprise concernée');
    await dialog.getByText('Voir les entreprises').click();
    await expect(dialog.getByRole('listitem', { name: '' }).filter({ hasText: 'Atelier Starter' })).toBeVisible();
    await expect(dialog).not.toContainText('Entreprise Business');
  }
  try {
    assert.equal(client().tier, 'starter');
    assert.equal(granted(client()).length, 0);
    await page.goto(origin + '/admin', { waitUntil: 'domcontentloaded' });
    await page.getByRole('link', { name: /Ouvrir le centre commercial/i }).click();
    await expect(page.getByRole('heading', { name: 'Centre commercial', level: 1 })).toBeVisible();
    await expect(page.getByText('Répartition par offre')).toBeVisible();
    const vision = page.locator('details').filter({ hasText: 'Devisia Vision' });
    await vision.locator('summary').click();
    await expect(vision.getByText('Conditions avant toute ouverture')).toBeVisible();
    await expect(vision.getByText('Historique et sources', { exact: true })).toBeVisible();
    if (process.env.NEXT_PUBLIC_VISION_SIMULATION_ENABLED === 'true') {
      const state = vision.getByRole('region', { name: 'Suivi de simulation' });
      await expect(state.getByText('Simulation locale · bêta restreinte')).toBeVisible();
      await expect(state.getByText(/Par chantier et par mois · 12 variantes/)).toBeVisible();
      await expect(state.getByText(/IA Vision arrêtée · Rendu distant fermé/)).toBeVisible();
    }
    await expect(vision.locator('input,select,button,a')).toHaveCount(0);
    await capture(page, 'vision-fermee', width);
    await vision.locator('summary').click();
    assert.equal(writes.length, 0);
    controls.listFailure = true;
    await button('Actualiser').click();
    await expect(page.getByText(/Impossible de charger le centre commercial/)).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(0);
    controls.listFailure = false;
    await button('Actualiser').click();
    await tab('Offres');
    await expect(box('Analyse documentaire distante · Starter')).toBeDisabled();
    await expect(box('Rendus architecturaux · Starter')).toBeDisabled();
    await capture(page, 'offres', width);
    await box('Plans & Métrés · Starter').check();
    await button('Examiner l’impact').click();
    await expect(confirm).toBeDisabled();
    await reason.fill('   ');
    await expect(confirm).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await button('Annuler le brouillon').click();
    assert.equal(writes.length, 0);

    await tab('Avantages');
    await button('Créer un avantage').click();
    await page.getByLabel('Nom de l’avantage').fill(title);
    await box('Plans & Métrés').check();
    await box('Visualisation 3D').check();
    await page.getByRole('checkbox', { name: /Atelier Starter/ }).check();
    await page.getByLabel('Durée', { exact: true }).selectOption('7d');
    await capture(page, 'geste', width);
    await reviewTarget('Examiner l’avantage');
    await capture(page, 'impact', width);
    await confirmChange('Démonstration Starter pendant une semaine');
    await expect(campaign(title).getByRole('button', { name: 'Interrompre' })).toBeVisible();
    assert.equal(writes.length, 1);
    const access = client();
    assert.equal(access.tier, 'starter');
    assert.equal(granted(access).length, 2);
    for (const f of granted(access)) {
      assert.equal(f.source, 'campaign_allow');
      assert(Math.abs(Date.parse(f.expires_at) - Date.parse(f.starts_at) - 7 * 86400000) < 120000);
    }
    assert.deepEqual(client(adminId), otherCompany);
    const expires = feature('plans_metres').expires_at;
    const decisions = readFixture(`
      select jsonb_agg(jsonb_build_array(
        (private.commercial_feature_decision('${pilotId}', key, '${new Date(expires).toISOString()}'::timestamptz - interval '1 microsecond')->>'enabled')::boolean,
        (private.commercial_feature_decision('${pilotId}', key, '${new Date(expires).toISOString()}'::timestamptz)->>'enabled')::boolean
      ) order by key)
      from unnest(array['plans_metres', 'plans_3d']) as key;`, width);
    assert.deepEqual(decisions, [[true, false], [true, false]]);
    await tab('Vue d’ensemble');
    await expect(page.getByText('Répartition par offre')).toBeVisible();
    await capture(page, 'tableau', width);
    await tab('Entreprises');
    await page.getByLabel('Entreprise', { exact: true }).selectOption(pilotId);
    await expect(box('Sélectionner Plans & Métrés')).toBeVisible();
    await page.getByLabel('Rechercher un droit').fill('plans_');
    await capture(page, 'entreprise', width);
    await tab('Historique');
    await expect(page.getByText(/Démonstration Starter pendant une semaine/).first()).toBeVisible();
    await capture(page, 'historique', width);

    const starter = await openFixture(browser, width, 'client');
    try {
      await starter.page.goto(origin + '/pricing', { waitUntil: 'domcontentloaded' });
      const region = starter.page.getByRole('region', { name: 'Mon abonnement' });
      await expect(region).toContainText('Offre Starter');
      await expect(region).toContainText('Vos avantages offerts');
      await expect(region).toContainText('Plans & Métrés');
      await expect(region).toContainText('Visualisation 3D');
      await expect(region).toContainText('(Paris)');
      await region.locator('summary').click();
      await expect(region).toContainText('Dépenses de chantier');
      await expect(region).toContainText('Pointage et saisie des heures');
      await capture(starter.page, 'client', width);
      assert.deepEqual(starter.errors, []);
      assert.deepEqual(starter.unexpected, []);
    } finally { await starter.context.close(); }

    await tab('Avantages');
    await campaign(title).getByRole('button', { name: 'Modifier ou prolonger' }).click();
    await page.getByLabel('Durée', { exact: true }).selectOption('14d');
    await reviewTarget('Examiner l’avantage');
    await confirmChange('Prolongation à deux semaines');
    const prolonged = feature('plans_metres');
    assert.equal(prolonged.starts_at, access.features.find(item => item.feature_key === 'plans_metres').starts_at);
    assert.equal(Date.parse(prolonged.expires_at) - Date.parse(expires), 7 * 86400000);
    await campaign(title).getByRole('button', { name: 'Interrompre' }).click();
    await confirmChange('Fin de la démonstration');
    await expect(campaign(title)).toContainText('Révoqué');
    assert.equal(writes.length, 3);
    assert.equal(granted(client()).length, 0);
    assert.equal(client().tier, 'starter');

    await tab('Entreprises');
    await expect(page.getByLabel('Entreprise', { exact: true })).toHaveValue(pilotId);
    await expect(right('Plans & Métrés')).toContainText('Hors abonnement ou hors pilote');
    await right('Plans & Métrés').getByRole('button', { name: 'Modifier ce droit' }).click();
    await page.getByLabel('Début', { exact: true }).selectOption('scheduled');
    const tomorrow = new Date(Date.now() + 86400000);
    tomorrow.setUTCSeconds(0, 0);
    await page.getByLabel('Date de début (Paris)').fill(parisInput(tomorrow));
    await reviewTarget('Examiner le droit');
    await expect(dialog).toContainText('sans expiration');
    await confirmChange('Droit individuel programmé');
    await expect(right('Plans & Métrés')).toContainText('Autorisation programmée');
    assert.equal(feature('plans_metres').enabled, false);
    assert.equal(Date.parse(writes.at(-1).p_change.starts_at), tomorrow.getTime());

    await right('Plans & Métrés').getByRole('button', { name: 'Modifier ce droit' }).click();
    await page.getByLabel('Début', { exact: true }).selectOption('now');
    await reviewTarget('Examiner le droit');
    await confirmChange('Autorisation individuelle sans expiration');
    await expect(right('Plans & Métrés')).toContainText('Autorisation active');
    await expect(right('Plans & Métrés')).toContainText('Sans expiration');
    assert.equal(feature('plans_metres').enabled, true);
    assert.equal(feature('plans_metres').source, 'individual_allow');
    assert.equal(feature('plans_metres').expires_at, null);

    await right('Plans & Métrés').getByRole('button', { name: 'Modifier ce droit' }).click();
    await page.getByLabel('Action sur les droits').selectOption('deny');
    await reviewTarget('Examiner le droit');
    await confirmChange('Retrait ciblé du droit individuel');
    await expect(right('Plans & Métrés')).toContainText('Interdiction active');
    assert.equal(feature('plans_metres').source, 'individual_deny');
    assert.equal(feature('plans_metres').enabled, false);

    await right('Plans & Métrés').getByRole('button', { name: 'Modifier ce droit' }).click();
    await page.getByLabel('Action sur les droits').selectOption('reset');
    await reviewTarget('Examiner le droit');
    await confirmChange('Retour aux droits standards');
    await expect(right('Plans & Métrés')).toContainText('Hors abonnement ou hors pilote');
    assert.equal(feature('plans_metres').source, 'excluded');
    assert.equal(feature('plans_metres').standard_enabled, false);

    await tab('Avantages');
    const bonusTitle = 'Bonus de générations IA';
    await button('Créer un avantage').click();
    await page.getByLabel('Nom de l’avantage').fill(bonusTitle);
    await page.getByLabel('Action de l’avantage').selectOption('quota_bonus');
    const units = page.getByLabel('Unités supplémentaires');
    await expect(units).toHaveAttribute('max', '25');
    await units.fill('26');
    await expect(page.getByText('Bonus cumulé plafonné à 25 unités.', { exact: false })).toBeVisible();
    await page.getByRole('checkbox', { name: /Atelier Starter/ }).check();
    await button('Examiner l’avantage').click();
    assert.equal(await units.evaluate(input => input.validity.rangeOverflow), true);
    await expect(dialog).toHaveCount(0);
    await units.fill('3');
    await reviewTarget('Examiner l’avantage');
    await expect(dialog).toContainText('Entreprises dont le bonus change');
    await confirmChange('Bonus de trois générations de devis IA');
    assert.equal(client().tier, 'starter');
    assert.equal(client().quota_bonuses[0].bonus, 3);
    assert.equal(granted(client()).length, 0);
    await campaign(bonusTitle).getByRole('button', { name: 'Interrompre' }).click();
    await confirmChange('Retrait du bonus de générations IA');
    assert.deepEqual(client().quota_bonuses, []);
    assert.deepEqual(client(adminId), otherCompany);
    assert.equal(writes.length, 9);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    console.log('Centre commercial', width, 'px · matrice, sept jours, expiration SQL, prolongation, interruption, début programmé, accès permanent, retrait, retour standard, bonus et isolation OK');
  } catch (error) {
    console.error({ width, errors, unexpected, body: (await page.locator('body').innerText()).slice(0, 900) });
    if (evidence) await page.screenshot({ path: join(evidence, 'failure-' + width + '.png') });
    throw error;
  } finally { await context.close(); }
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
    await expect(page.getByRole('link', { name: 'Ouvrir le centre commercial' })).toHaveCount(0);
    assert(paths.includes('/rest/v1/admin_users'));
    assert(!paths.includes(listRpc));
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    console.log('Administrateur ordinaire : redirection, lien masqué et aucun appel commercial.');
  } finally {
    await context.close();
  }
} finally {
  await browser.close();
}
