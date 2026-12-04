import { handlePlanStorage } from '../manage-plan-storage/handler.ts';
import { strict as assert } from 'node:assert';

Deno.test('Storage signatures and purge depend on the caller, project, version state and server-owned path', async () => {
  const project = '00000000-0000-4000-8000-000000000001';
  const version = '00000000-0000-4000-8000-000000000002';
  const actor = '00000000-0000-4000-8000-000000000003';
  const path = project + '/' + version + '/document.pdf';
  const env = {
    PLAN_MEASUREMENTS_BACKEND_ENABLED: 'true',
    PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: 'fixture.invalid',
    SUPABASE_URL: 'https://fixture.invalid',
    SUPABASE_ANON_KEY: 'test-public',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service',
  };
  const saved = new Map(
    Object.keys(env).map((key) => [key, Deno.env.get(key)]),
  );
  const previous = globalThis.fetch;
  const services: string[] = [];
  let visible = true;
  let deletionAllowed = false;
  const json = (object: unknown, status = 200) =>
    Response.json(object, { status });
  const call = (
    action: string,
    extra: Record<string, unknown>,
    authenticated = true,
  ) =>
    handlePlanStorage(
      new Request('https://edge.invalid/storage', {
        method: 'POST',
        headers: authenticated
          ? { Authorization: 'Bearer fixture-session' }
          : {},
        body: JSON.stringify({ action, projectId: project, ...extra }),
      }),
    );
  try {
    for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      assert.equal(url.hostname, 'fixture.invalid');
      const headers = new Headers(init?.headers);
      const body = JSON.parse(String(init?.body || '{}'));
      const endpoint = url.pathname;
      if (endpoint.startsWith('/storage/')) {
        assert.equal(headers.get('apikey'), 'test-service');
        services.push(endpoint);
        if (endpoint.includes('/upload/sign/')) {
          assert.equal(headers.get('x-upsert'), null);
          assert(endpoint.endsWith('/project-plans/' + path));
          return json({
            url: '/object/upload/sign/project-plans/' + path + '?token=fake',
          });
        }
        if (endpoint.endsWith('/sign/project-plans')) {
          assert.equal(body.expiresIn, 600);
          assert.deepEqual(body.paths, [path]);
          return json([{
            path,
            signedURL: '/object/sign/project-plans/' + path + '?token=fake',
          }]);
        }
        assert.equal(init?.method, 'DELETE');
        assert.deepEqual(body.prefixes, [path]);
        return json([]);
      }
      assert.equal(
        headers.get('authorization'),
        endpoint.endsWith('/finish_plan_storage_purge_for_version')
          ? 'Bearer test-service'
          : 'Bearer fixture-session',
      );
      if (endpoint.endsWith('/user')) {
        return json({
          id: actor,
          aud: 'authenticated',
          role: 'authenticated',
          app_metadata: {},
          user_metadata: {},
        });
      }
      if (endpoint.endsWith('/get_plan_measurement_capability')) {
        assert.equal(body.p_project_id, project);
        return json({ enabled: true });
      }
      if (endpoint.endsWith('/delete_plan_document')) {
        assert.equal(body.p_project_id, project);
        return deletionAllowed
          ? json({ id: version })
          : json({ message: 'refused', code: '42501' }, 403);
      }
      if (endpoint.endsWith('/finish_plan_storage_purge_for_version')) {
        assert.equal(body.p_version_id, version);
        assert.equal(body.p_purged, true);
        assert.equal(body.p_error_code, null);
        return json(true);
      }
      assert(endpoint.endsWith('/plan_document_versions'));
      assert.equal(url.searchParams.get('project_id'), 'eq.' + project);
      const state = url.searchParams.get('validation_status');
      if (state === 'eq.quarantined') {
        assert.equal(url.searchParams.get('id'), 'eq.' + version);
        assert.equal(url.searchParams.get('created_by'), 'eq.' + actor);
      } else if (state === 'eq.validated') {
        assert.equal(url.searchParams.get('id'), 'in.(' + version + ')');
      } else assert.equal(url.searchParams.get('document_id'), 'eq.' + version);
      if (state) assert.equal(url.searchParams.get('deleted_at'), 'is.null');
      return json(visible ? [{ id: version, storage_path: path }] : []);
    };
    assert.equal(
      (await call('createUploadUrl', { versionId: version }, false)).status,
      401,
    );
    visible = false;
    assert.equal(
      (await call('createUploadUrl', { versionId: version })).status,
      403,
    );
    assert.equal(
      (await call('createPreviewUrls', { versionIds: [version] })).status,
      403,
    );
    assert.deepEqual(services, []);
    visible = true;
    const upload = await call('createUploadUrl', {
      versionId: version,
      storagePath: 'ignored',
    });
    assert.equal(upload.status, 200);
    assert.equal((await upload.json()).upload.upsert, false);
    const preview = await call('createPreviewUrls', { versionIds: [version] });
    assert.equal(preview.status, 200);
    assert.equal((await preview.json()).previews[0].versionId, version);
    assert.equal(
      (await call('deleteDocument', { documentId: version })).status,
      403,
    );
    assert.equal(services.length, 2);
    deletionAllowed = true;
    const removed = await call('deleteDocument', { documentId: version });
    assert.equal(removed.status, 200, JSON.stringify(await removed.clone().json()));
    assert.equal((await removed.json()).purged, true);
    assert.equal(services.length, 3);
  } finally {
    globalThis.fetch = previous;
    for (const [key, v] of saved) {
      if (v === undefined) Deno.env.delete(key);
      else Deno.env.set(key, v);
    }
  }
});
