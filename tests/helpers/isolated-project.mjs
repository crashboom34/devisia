import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { makeSheets } from '../../scripts/vision/synthetic-sheets.mjs';

// Local disposable databases only. Every study operation runs with RLS and authenticated claims.
// Only the transport and unrelated application data are replaced.
const origin = new URL(process.argv[2]).origin;
const backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54331').origin;
for (const url of [origin, backend]) assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_isolated_beta_fixture';
assert.match(key, /^sb_publishable_isolated_[a-z_]+_fixture$/);

// Screenshot clips use document coordinates. Avoid sampling the page mid-scroll
// when the application's CSS applies smooth scrolling to the root element.
export async function projectClip(page, region, minimumY) {
  const offset = await page.evaluate(() => {
    window.scrollTo({ left: 0, top: 0, behavior: 'instant' });
    return [window.scrollX, window.scrollY];
  });
  assert.deepEqual(offset, [0, 0], 'Project page must be at its origin before capture');
  const bounds = await region.boundingBox();
  assert(bounds && bounds.y > minimumY, `Project region top ${bounds?.y} must exceed ${minimumY}px`);
  return bounds;
}

export async function projectHarness(family) {
  const familyPrefix = { VISION: 'vision14', BIM: 'bim15', TCE: 'tce16', SUPPLIER: 'sup17', LIBRARY: 'lib18', ERP: 'erp20' };
  assert(Object.hasOwn(familyPrefix, family));
  const prefix = 'devisia137_' + familyPrefix[family] + '_demo_';
  const bim = family === 'BIM' || family === 'TCE';
  const pgPort = process.env[family + '_PG_PORT'] || '55457';
  assert(['55457', '55492'].includes(pgPort));
  const db = process.env[family + '_DB'] || prefix + 'ci';
  assert(db.startsWith(prefix) && /^[a-z0-9_]{1,24}$/.test(db.slice(prefix.length)));
  const evidence = process.env[family + '_PROJECT_EVIDENCE'];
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
    autoTakeoff: true, localOcr: false, documentAi: false, volumeView: bim };
  const sheets = await makeSheets();
  const fixture = await readFile(new URL('../../supabase/tests/vision-persistence-fixture.sql', import.meta.url), 'utf8');
  for (const sheet of Object.values(sheets)) {
    assert(fixture.includes(String(sheet.size) + ", '" + sheet.sha256Hex + "', 1, 'validated'"));
  }

  function sql(query) {
    const cmd = process.env[family + '_PSQL'] || 'psql';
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

  const bimMethods = {
    get_bim_workspace: { p_project_id: 'uuid' },
    confirm_bim_control_measurement: { p_project_id: 'uuid', p_expected_revision: 'bigint', p_source_ids: 'uuid[]',
      p_measurement_mm: 'integer', p_idempotency_key: 'uuid' },
  };
  const studyMethods = {
    ERP: {
      get_erp_workspace: { p_project_id: 'uuid' },
      record_erp_event: { p_project_id: 'uuid', p_expected_revision: 'integer', p_fingerprint: 'text',
        p_action: 'text', p_payload: 'jsonb', p_request_id: 'uuid' },
    },
    LIBRARY: {
      get_work_library: { p_project_id: 'uuid' },
      record_work_library: { p_project_id: 'uuid', p_expected_revision: 'integer', p_fingerprint: 'text',
        p_action: 'text', p_parameters: 'jsonb', p_version: 'integer', p_draft: 'text', p_request_id: 'uuid' },
    },
    SUPPLIER: {
      get_supplier_workspace: { p_project_id: 'uuid' },
      approve_supplier_document: { p_project_id: 'uuid', p_expected_revision: 'integer', p_fingerprint: 'text',
        p_document_version_id: 'uuid', p_sha256: 'text', p_unit_cents: 'integer', p_received: 'integer', p_request_id: 'uuid' },
    },
    TCE: {
      get_bim_workspace: bimMethods.get_bim_workspace,
      get_project_tce_workspace: { p_project_id: 'uuid' },
      save_project_tce_revision: { p_project_id: 'uuid', p_expected_revision: 'integer', p_bim_revision: 'integer',
        p_source_fingerprint: 'text', p_quote_fingerprint: 'text', p_request_id: 'uuid', p_price_date: 'date', p_lines: 'jsonb' },
    },
    BIM: bimMethods,
    VISION: {
      get_vision_workspace: { p_project_id: 'uuid' },
      save_vision_variant: { p_project_id: 'uuid', p_operation_key: 'uuid', p_label: 'text', p_view_kind: 'text',
        p_source_selection: 'jsonb', p_parameters: 'jsonb' },
    },
  };
  const methods = studyMethods[family];
  function invoke(name, args) {
    assert(Object.hasOwn(methods, name));
    assert.deepEqual(Object.keys(args).sort(), Object.keys(methods[name]).sort());
    assert.equal(args.p_project_id, projectId);
    const fields = Object.entries(methods[name]).map(([field, type]) => {
      // PostgREST binds JSON null as SQL NULL for nullable RPC arguments.
      if (args[field] === null) return field + ' => null::' + type;
      const raw = type === 'jsonb' ? JSON.stringify(args[field]) : type === 'uuid[]'
        ? '{' + args[field].join(',') + '}' : String(args[field]);
      const hex = Buffer.from(raw).toString('hex');
      return field + " => convert_from(decode('" + hex + "', 'hex'),'UTF8')::" + type;
    });
    return sql("set role authenticated;set request.jwt.claims = '" + JSON.stringify({ sub: userId, role: 'authenticated' }) +
      "';select public." + name + '(' + fields.join(', ') + ');');
  }
  const readers = { VISION: 'get_vision_workspace', BIM: 'get_bim_workspace', TCE: 'get_project_tce_workspace',
    SUPPLIER: 'get_supplier_workspace', LIBRARY: 'get_work_library', ERP: 'get_erp_workspace' };
  const read = () => invoke(readers[family], { p_project_id: projectId });
  async function mount(browser, width) {
    const context = await browser.newContext({ viewport: { width, height: 980 }, serviceWorkers: 'block', timezoneId: 'Europe/Paris' });
    await context.addInitScript(({ stored, expected }) => {
      if (location.origin === expected) localStorage.setItem('sb-127-auth-token', JSON.stringify(stored));
    }, { stored: session, expected: origin });
    const errors = [], writes = [], unexpected = [], blockedFonts = [];
    let denied = false, loseReply = true;
    const before = read();
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', message => {
      if (message.type() !== 'error') return;
      // The simulated 504, 403 and blocked fonts are checked by the route handlers below.
      if (message.text().startsWith('Failed to load resource:')) return;
      errors.push(message.text().slice(0, 180));
    });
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
        if (path === '/rest/v1/rpc/get_organization_entitlements') {
          const features = family === 'ERP'
            ? ['job_management', 'team_management', 'time_tracking', 'purchase_tracking', 'erp_site', 'central_btp_simulation']
            : ['job_management'];
          return respond(features.map(feature_key => ({ tier: 'pro', feature_key, enabled: family === 'ERP', limits: null })));
        }
        if (path === '/rest/v1/rpc/get_ai_client_settings') return respond({ show_model_names: false });
        if (['/rest/v1/rpc/get_project_estimates_for_client', '/rest/v1/rpc/list_project_knowledge',
          '/rest/v1/project_refinements', '/rest/v1/profiles', '/rest/v1/admin_users'].includes(path)) return respond([]);
        const method = path.replace(/^\/rest\/v1\/rpc\//, '');
        if (Object.values(readers).includes(method) && !Object.hasOwn(methods, method)) return respond(null);
        if (Object.hasOwn(methods, method)) {
          assert.equal(req.method(), 'POST');
          assert.equal(req.headers().authorization, 'Bearer ' + session.access_token);
          if (denied) return respond({ code: '42501', message: 'Access denied' }, 403);
          const args = req.postDataJSON();
          const data = invoke(method, args);
          if (method.startsWith('save_') || method === 'record_work_library' || method === 'record_erp_event' ||
              method === 'approve_supplier_document' || method === 'confirm_bim_control_measurement') {
            writes.push(args.p_operation_key ?? args.p_idempotency_key ?? args.p_request_id);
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
    return { context, errors, writes, unexpected, blockedFonts, before, page, deny: () => { denied = true; },
      loseNextReply: () => { loseReply = true; } };
  }
  return { origin, projectId, sheets, evidence, read, mount };
}
