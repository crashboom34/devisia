import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';

// Serve Next locally with these two NEXT_PUBLIC_SUPABASE_* values and
// NEXT_PUBLIC_PLANS_METRES_ENABLED=true. No backend has to be listening.
const origin = new URL(process.argv[2]).origin;
assert.equal(new URL(origin).hostname, '127.0.0.1');
const fixtureUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:55362');
assert.equal(fixtureUrl.protocol, 'http:');
assert.equal(fixtureUrl.hostname, '127.0.0.1');
const backend = fixtureUrl.origin;
const fixtureKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_isolated_plan_scan_fixture';
assert.match(fixtureKey, /^sb_publishable_isolated_[a-z_]+_fixture$/);
const evidence = process.env.PLAN_SCAN_BROWSER_EVIDENCE;
if (evidence) await mkdir(evidence, { recursive: true });
const pdf = await readFile(new URL('../public/plans-takeoff-corpus/maison-plain-pied.pdf', import.meta.url));
const projectId = 'c1100000-0000-4000-8000-000000000001';
const userId = 'c1100000-0000-4000-8000-000000000002';
const organizationId = 'c1100000-0000-4000-8000-000000000003';
const planApi = `/api/projects/${projectId}/plans`;
const date = new Date().toISOString();
const expires = Math.floor(Date.now() / 1000) + 3600;
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = { id: userId, email: 'scan-fixture@example.test', role: 'authenticated', aud: 'authenticated' };
const session = {
  access_token: `${encode({ alg: 'none' })}.${encode({ sub: userId, exp: expires, role: 'authenticated' })}.test`,
  refresh_token: 'synthetic-scan-refresh', expires_at: expires, expires_in: 3600, token_type: 'bearer', user,
};
const capability = {
  enabled: true, maxPages: 80, maxFileBytes: 20 * 1024 * 1024,
  allowedMediaTypes: ['application/pdf'], autoTakeoff: true, localOcr: false, documentAi: false,
};

async function checkScan(browser, width, terminal) {
  const startedAt = performance.now();
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  const requests = { snapshot: 0, polls: 0, scannerChecks: 0, preview: [], actions: [], storageWrites: 0, unexpected: [] };
  const errors = [];
  let firstRecovery;
  const plan = {
    id: 'c1100000-0000-4000-8000-000000000004', documentId: 'c1100000-0000-4000-8000-000000000005',
    versionNumber: 1, fileName: 'plan-controle.pdf', mediaType: 'application/pdf', classification: 'floor_plan',
    storagePath: 'synthetic-private/plan-controle.pdf', fileSizeBytes: pdf.length, pageCount: null,
    validationStatus: 'quarantined', rejectionReason: null, scanStatus: undefined, createdAt: date,
  };
  let admitted = false;
  let uploaded = false;
  let allowFinalize;
  const finalization = new Promise((resolve) => { allowFinalize = resolve; });

  await context.addInitScript(({ stored, expectedOrigin }) => {
    if (location.origin === expectedOrigin) localStorage.setItem('sb-127-auth-token', JSON.stringify(stored));
  }, { stored: session, expectedOrigin: origin });
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) {
      if (url.pathname === '/fixture-signed-preview.pdf') {
        assert.equal(plan.validationStatus, 'validated');
        requests.preview.push(url.pathname);
        return route.fulfill({ contentType: 'application/pdf', body: pdf });
      }
      if (url.pathname !== planApi) return route.continue();
      assert.equal(request.headers().authorization, `Bearer ${session.access_token}`);
      if (request.method() === 'GET') {
        const view = url.searchParams.get('view');
        if (view === 'capability') return route.fulfill({ json: capability });
        if (view === 'scan-status') {
          requests.polls += 1;
          return route.fulfill({ json: { documents: admitted ? [{ id: plan.id, validationStatus: plan.validationStatus, scanStatus: plan.scanStatus }] : [] } });
        }
        assert.equal(view, null);
        requests.snapshot += 1;
        const documents = admitted ? [{ ...plan, previewUrl: plan.validationStatus === 'validated' ? `${origin}/fixture-signed-preview.pdf` : undefined }] : [];
        return route.fulfill({ json: { capability, documents, measurements: [], quoteProposals: [] } });
      }
      assert.equal(request.method(), 'POST');
      const command = request.postDataJSON();
      requests.actions.push(command.action);
      if (command.action === 'createDocument') {
        assert.equal(command.fileName, plan.fileName);
        assert.equal(command.sizeBytes, pdf.length);
        assert.equal(admitted, false, 'a retry must never use createDocument');
        admitted = true;
        return route.fulfill({ status: 201, json: {
          versionId: plan.id, documentId: plan.documentId, versionNumber: plan.versionNumber,
          upload: { bucket: 'plans', path: plan.storagePath, token: 'fixture-upload-only' },
        } });
      }
      if (command.action === 'prepareExpiredScanRecovery') {
        assert.equal(terminal, 'expired');
        assert.equal(command.documentId, plan.documentId);
        assert.equal(requests.storageWrites, 1);
        assert.equal(plan.scanStatus, 'expired');
        assert.deepEqual(Object.keys(command).sort(), ['action', 'documentId', 'expiredVersionId', 'requestId']);
        if (!firstRecovery) {
          firstRecovery = command;
          assert.equal(command.expiredVersionId, plan.id);
          plan.id = 'c1100000-0000-4000-8000-000000000006';
          plan.versionNumber = 2;
          plan.storagePath = 'synthetic-private/v2/plan-controle.pdf';
          uploaded = false;
          // The server committed the target but its first reply never arrived.
          return route.abort('connectionreset');
        }
        assert.deepEqual(command, firstRecovery);
        return route.fulfill({ json: {
          recovery: {
            recoveryId: 'c1100000-0000-4000-8000-000000000007',
            requestId: command.requestId, projectId, documentId: plan.documentId,
            sourceVersionId: command.expiredVersionId, targetVersionId: plan.id, targetVersionNumber: 2,
            recoveryState: 'upload_required', uploadRequired: true, idempotent: true, scannerLastPollAt: date,
          },
          upload: { bucket: 'plans', path: plan.storagePath, token: 'fixture-upload-only' },
        } });
      }
      assert.equal(command.action, 'finalizeUpload');
      assert.equal(command.versionId, plan.id);
      assert.equal(uploaded, true);
      await finalization;
      plan.scanStatus = 'waiting';
      return route.fulfill({ status: 202, json: { queued: true, version: { id: plan.id, validationStatus: 'quarantined', pageCount: null } } });
    }
    if (['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname)) return route.abort();
    if (url.origin !== backend) {
      requests.unexpected.push(`${url.origin}${url.pathname}`);
      return route.abort();
    }
    const headers = {
      'access-control-allow-origin': origin,
      'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*',
      'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
    };
    const respond = (json) => route.fulfill({ headers, json });
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (url.pathname === '/rest/v1/rpc/get_project_plan_scanner_status') {
      requests.scannerChecks += 1;
      assert.equal(request.method(), 'POST');
      assert.deepEqual(request.postDataJSON(), { p_project_id: projectId });
      const reachable = plan.scanStatus !== 'worker_unavailable';
      return respond([{
        project_id: projectId,
        reachability: reachable ? 'reachable' : 'offline',
        last_poll_at: reachable ? date : '2026-12-15T08:00:00Z',
        last_job_claimed_at: null,
      }]);
    }
    if (url.pathname === '/rest/v1/rpc/list_project_plan_scan_versions') {
      requests.polls += 1;
      assert.equal(request.method(), 'POST');
      assert.deepEqual(request.postDataJSON(), { p_project_id: projectId });
      if (!admitted) return respond([]);
      const scanState = plan.validationStatus === 'validated' || plan.validationStatus === 'rejected'
        ? plan.validationStatus
        : plan.scanStatus === 'worker_unavailable' ? 'waiting' : plan.scanStatus ?? 'waiting';
      return respond([{
        document_id: plan.documentId,
        version_id: plan.id,
        version_number: plan.versionNumber,
        scan_state: scanState,
        reason: null,
        attempt_count: scanState === 'scanning' ? 1 : 0,
        created_at: date,
        enqueued_at: date,
        deadline_at: '2026-12-15T12:00:00Z',
      }]);
    }
    if (url.pathname.startsWith('/storage/v1/object/upload/sign/')) {
      assert.equal(request.method(), 'PUT');
      assert.ok(url.pathname.endsWith(`/${plan.storagePath}`));
      assert.equal(url.searchParams.get('token'), 'fixture-upload-only');
      assert.match(request.headers()['content-type'], /^multipart\/form-data;/);
      assert.ok(request.postDataBuffer()?.includes(pdf));
      requests.storageWrites += 1;
      uploaded = true;
      return respond({ Key: `plans/${plan.storagePath}` });
    }
    assert.equal(request.headers().apikey, fixtureKey);
    if (url.pathname === '/auth/v1/user') return respond(user);
    if (url.pathname === '/rest/v1/projects') return respond({
      id: projectId, user_id: userId, organization_id: organizationId, title: 'Chantier synthétique V1.3.6',
      description: 'Un chantier de recette locale.', status: 'draft', created_at: date, updated_at: date,
    });
    if (url.pathname === '/rest/v1/organization_members') return respond({ role: 'owner' });
    if (url.pathname === '/rest/v1/rpc/get_organization_entitlements') {
      return respond([{ tier: 'pro', feature_key: 'job_management', enabled: false, limits: null }]);
    }
    if (url.pathname === '/rest/v1/rpc/get_ai_client_settings') return respond({ show_model_names: false });
    if (['get_project_estimates_for_client', 'list_project_knowledge'].some((rpc) => url.pathname === `/rest/v1/rpc/${rpc}`)
      || ['/rest/v1/project_refinements', '/rest/v1/profiles', '/rest/v1/admin_users'].includes(url.pathname)) return respond([]);
    requests.unexpected.push(url.pathname);
    return route.fulfill({ status: 404, headers });
  });

  page.on('pageerror', (error) => errors.push(error.message));
  const row = page.getByRole('button', { name: /^plan-controle\.pdf v1/ });
  const canvas = page.getByTestId('plan-canvas');
  const capture = (state) => evidence && page.screenshot({ path: join(evidence, `${width}-${state}.png`), fullPage: true });
  try {
    await page.goto(`${origin}/project/${projectId}`, { waitUntil: 'domcontentloaded', timeout: 240_000 });
    await page.getByRole('tab', { name: 'Plans' }).click({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Choisir des fichiers' })).toBeEnabled({ timeout: 30_000 });
    await page.locator('input[type="file"][multiple]').setInputFiles({ name: plan.fileName, mimeType: 'application/pdf', buffer: pdf });
    await expect(row).toContainText('Import en cours');
    await expect(canvas).toHaveCount(0);
    assert.equal(requests.preview.length, 0);
    allowFinalize();
    await expect(row).toContainText('En attente de contrôle');
    await expect(page.getByRole('button', { name: 'Choisir des fichiers' })).toBeEnabled();
    await expect(canvas).toHaveCount(0);
    assert.equal(requests.snapshot, 1);
    await capture('en-attente');

    plan.scanStatus = 'scanning';
    await expect(row).toContainText('Contrôle en cours', { timeout: 15_000 });
    await expect(canvas).toHaveCount(0);
    assert.equal(requests.snapshot, 1);
    if (terminal !== 'validated') {
      plan.scanStatus = 'worker_unavailable';
      await expect(page.getByTestId('plans-workspace').getByRole('alert')).toContainText('Scanner indisponible', { timeout: 15_000 });
      await expect(canvas).toHaveCount(0);
      assert.equal(requests.snapshot, 1);
      await expect(page.getByRole('button', { name: 'Choisir des fichiers' })).toBeDisabled();
      await capture('indisponible');
    }

    await page.getByRole('tab', { name: 'Description' }).click();
    await expect(page.getByText('Un chantier de recette locale.')).toBeVisible();
    const inactivePolls = requests.polls;
    await page.clock.install();
    await page.clock.fastForward(8_000);
    assert.equal(requests.polls, inactivePolls);
    await page.getByRole('tab', { name: 'Plans' }).click();
    if (terminal === 'validated') await expect(row).toContainText('Contrôle en cours');
    else await expect(page.getByTestId('plans-workspace').getByRole('alert')).toContainText('Scanner indisponible');
    assert.equal(requests.snapshot, 2);

    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.clock.fastForward(8_000);
    assert.equal(requests.polls, inactivePolls);
    await page.evaluate(() => {
      Reflect.deleteProperty(document, 'visibilityState');
      document.dispatchEvent(new Event('visibilitychange'));
    });

    plan.scanStatus = terminal === 'expired' ? 'expired' : undefined;
    plan.validationStatus = terminal === 'expired' ? 'quarantined' : terminal;
    plan.pageCount = terminal === 'validated' ? 1 : null;
    await page.clock.fastForward(6_000);
    if (terminal === 'validated') {
      await expect(row).toContainText('Disponible');
      await expect(canvas.locator('canvas')).not.toHaveJSProperty('width', 300, { timeout: 15_000 });
      await expect(page.getByRole('heading', { name: plan.fileName })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Calibrer' })).toBeEnabled();
      assert.deepEqual(requests.preview, ['/fixture-signed-preview.pdf']);
    } else {
      if (terminal === 'expired') {
        await expect(row).toContainText('Contrôle expiré');
        await expect(page.getByTestId('plans-workspace').getByText(/rechoisissez le fichier d’origine/)).toBeVisible();
        await expect(page.getByRole('button', { name: 'Réimporter le fichier d’origine' })).toBeEnabled();
      } else {
        await expect(row).toContainText('Le fichier a été refusé par le contrôle de sécurité.');
      }
      await expect(canvas).toHaveCount(0);
      assert.equal(requests.preview.length, 0);
    }
    assert.equal(requests.snapshot, terminal === 'expired' ? 2 : 3);
    const terminalPolls = requests.polls;
    await page.clock.fastForward(35_000);
    assert.equal(requests.polls, terminalPolls);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true);
    await capture(terminal);
    assert.equal(requests.storageWrites, 1);
    assert.deepEqual(requests.actions, ['createDocument', 'finalizeUpload']);
    if (terminal === 'expired') {
      const filePicker = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Réimporter le fichier d’origine' }).click();
      await (await filePicker).setFiles({ name: plan.fileName, mimeType: 'application/pdf', buffer: pdf });
      await expect(page.getByRole('button', { name: /^plan-controle\.pdf v2/ })).toContainText('En attente de contrôle');
      await expect(row).toContainText('Contrôle expiré');
      await expect(canvas).toHaveCount(0);
      assert.equal(requests.storageWrites, 2);
      assert.deepEqual(requests.actions, ['createDocument', 'finalizeUpload', 'prepareExpiredScanRecovery', 'prepareExpiredScanRecovery', 'finalizeUpload']);
      await capture('reprise');
    }
    assert.deepEqual(requests.unexpected, []);
    assert.deepEqual(errors, []);
    const receipt = { width, terminal, elapsedMs: Math.round(performance.now() - startedAt), ...requests };
    if (evidence) await writeFile(join(evidence, `${width}-resultat.json`), JSON.stringify(receipt, null, 2));
    return receipt;
  } catch (error) {
    if (evidence) {
      await writeFile(join(evidence, `${width}-echec.json`), JSON.stringify({ width, terminal, ...requests, errors }, null, 2));
      await page.screenshot({ path: join(evidence, `${width}-echec.png`), timeout: 5_000 }).catch(() => undefined);
    }
    throw error;
  } finally {
    allowFinalize();
    await context.close();
  }
}

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const browser = await chromium.launch({ executablePath, channel: !executablePath && process.platform === 'win32' ? 'msedge' : undefined });
try {
  const runs = [
    await checkScan(browser, 390, 'rejected'),
    await checkScan(browser, 768, 'expired'),
    await checkScan(browser, 1440, 'validated'),
  ];
  if (evidence) await writeFile(join(evidence, 'browser-results.json'), JSON.stringify(runs, null, 2));
  console.log(JSON.stringify(runs, null, 2));
} finally {
  await browser.close();
}
