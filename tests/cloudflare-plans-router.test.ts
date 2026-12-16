import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/projects/[projectId]/plans/route';
import { routePlans } from '@/cloudflare/plans-router';

const projectId = 'c1100000-0000-4000-8000-000000000001';
const versionId = 'c1100000-0000-4000-8000-000000000002';
const pendingId = 'c1100000-0000-4000-8000-000000000003';
const documentId = 'c1100000-0000-4000-8000-000000000004';
const recoveryId = 'c1100000-0000-4000-8000-000000000005';
const targetVersionId = 'c1100000-0000-4000-8000-000000000006';
const requestId = 'c1100000-0000-4000-8000-000000000007';
const endpoint = 'https://qualification.example.test/api/projects/' + projectId + '/plans';
const isolatedOrigin = 'https://synthetic-qualification.supabase.co';
const plansEnv = {
  NEXT_PUBLIC_SUPABASE_URL: isolatedOrigin,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'public-test-key',
  PLAN_MEASUREMENTS_BACKEND_ENABLED: 'true',
  PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: 'synthetic-qualification',
  PLAN_SCAN_QUEUE_ENABLED: 'true',
};
const testAuthorization = 'Bearer caller-token';

function makeRequest(view = '', body?: unknown) {
  return new Request(endpoint + view, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: testAuthorization, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

interface SupabaseRequest {
  url: URL;
  method: string;
  body?: unknown;
}

function interceptSupabase(reply: (request: SupabaseRequest) => Response) {
  const calls: SupabaseRequest[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const headers = new Headers(input instanceof Request ? input.headers : init?.headers);
    expect(url.origin).toBe(isolatedOrigin);
    expect(headers.get('apikey')).toBe('public-test-key');
    expect(headers.get('authorization')).toBe(testAuthorization);
    const call = {
      url,
      method: (input instanceof Request ? input.method : init?.method) ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    return reply(call);
  }));
  return calls;
}

const capabilityPath = '/rest/v1/rpc/get_plan_measurement_capability';
const authPath = '/auth/v1/user';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Plans Worker router', () => {
  it('lets other paths and methods keep their Next.js handling', async () => {
    for (const [url, method] of [
      [endpoint + '/export', 'GET'],
      [endpoint + '/', 'GET'],
      [endpoint, 'HEAD'],
      [endpoint, 'OPTIONS'],
      [endpoint, 'PUT'],
      ['https://qualification.example.test/api/projects/%ZZ/plans', 'GET'],
    ]) {
      await expect(routePlans(new Request(url, { method }), plansEnv)).resolves.toBeNull();
    }
  });

  it('returns private no-store for unauthenticated and refused targets without a network call', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    for (const [request, env, status] of [
      [new Request(endpoint), plansEnv, 401],
      [makeRequest(), {}, 503],
      [makeRequest(), {
        ...plansEnv,
        NEXT_PUBLIC_SUPABASE_URL: 'https://fwuwzoxanrmsobwfnbxe.supabase.co',
        PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: 'fwuwzoxanrmsobwfnbxe',
      }, 503],
    ] as const) {
      const response = await routePlans(request, env);
      expect(response?.status).toBe(status);
      expect(response?.headers.get('cache-control')).toBe('private, no-store');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('validates the JWT in GoTrue before touching any database or Edge endpoint', async () => {
    const calls = interceptSupabase(() => Response.json({ message: 'invalid JWT' }, { status: 401 }));
    expect((await routePlans(makeRequest(), plansEnv))?.status).toBe(401);
    expect(calls.map(call => call.url.pathname)).toEqual([authPath]);
  });

  it('blocks reads and writes when the capability RPC denies access across companies', async () => {
    const calls = interceptSupabase(({ url, body }) => {
      if (url.pathname === authPath) return Response.json({ id: 'user-id' });
      expect(url.pathname).toBe(capabilityPath);
      expect(body).toEqual({ p_project_id: projectId });
      return Response.json({ code: '42501', message: 'internal policy denial' }, { status: 403 });
    });
    for (const request of [makeRequest(), makeRequest('', { action: 'finalizeUpload', versionId })]) {
      const response = await routePlans(request, plansEnv);
      expect(response?.status).toBe(403);
      expect(response?.headers.get('cache-control')).toBe('private, no-store');
      expect(await response?.json()).toEqual({ error: 'Accès au projet refusé.' });
    }
    expect(calls.map(call => call.url.pathname)).toEqual([authPath, capabilityPath, authPath, capabilityPath]);
  });

  it('keeps the existing Next and Worker capability response identical', async () => {
    for (const [key, value] of Object.entries(plansEnv)) vi.stubEnv(key, value);
    const calls = interceptSupabase(({ url, body }) => {
      if (url.pathname === authPath) return Response.json({ id: 'user-id' });
      expect(url.pathname).toBe(capabilityPath);
      expect(body).toEqual({ p_project_id: projectId });
      return Response.json({ enabled: true, document_ai: false, maxPages: 12, auto_takeoff: true });
    });
    const direct = await routePlans(makeRequest('?view=capability'), plansEnv);
    const legacy = await GET(makeRequest('?view=capability'), { params: Promise.resolve({ projectId }) });
    expect(direct?.status).toBe(legacy.status);
    expect(direct?.headers.get('cache-control')).toBe(legacy.headers.get('cache-control'));
    expect(await direct?.json()).toEqual(await legacy.json());
    expect(calls.map(call => call.url.pathname)).toEqual([authPath, capabilityPath, authPath, capabilityPath]);
  });

  it('reads with caller RLS and signs only validated versions when projecting a snapshot', async () => {
    const versionRow = {
      id: versionId,
      validation_status: 'validated',
      plan_documents: { original_file_name: 'fixture.pdf', media_type: 'application/pdf', classification: 'plan' },
    };
    const calls = interceptSupabase(({ url, body }) => {
      if (url.pathname === authPath) return Response.json({ id: 'user-id' });
      if (url.pathname === capabilityPath) return Response.json({ enabled: true });
      if (url.pathname.endsWith('/rpc/get_plan_scan_status')) {
        expect(body).toEqual({ p_project_id: projectId });
        return Response.json([{ version_id: pendingId, status: 'queued' }]);
      }
      if (url.pathname.endsWith('/manage-plan-storage')) {
        expect(body).toEqual({ action: 'createPreviewUrls', projectId, versionIds: [versionId] });
        return Response.json({ previews: [
          { versionId, signedUrl: isolatedOrigin + '/temporary-preview' },
          { versionId: pendingId, signedUrl: isolatedOrigin + '/must-not-leak' },
        ] });
      }
      expect(url.pathname).toBe('/rest/v1/projects');
      expect(url.searchParams.get('id')).toBe('eq.' + projectId);
      expect(url.searchParams.get('select')).toContain('plan_document_versions!plan_document_versions_project_id_fkey(');
      expect(url.searchParams.get('select')).toContain('plan_measurements!plan_measurements_project_id_fkey(');
      expect(url.searchParams.get('select')).toContain('plan_quote_proposals!plan_quote_proposals_project_id_fkey(');
      expect(url.searchParams.get('select')).toContain('plan_documents!inner(original_file_name,media_type,classification)');
      expect(url.searchParams.get('plan_document_versions.deleted_at')).toBe('is.null');
      expect(url.searchParams.get('plan_document_versions.order')).toBe('created_at.desc');
      expect(url.searchParams.get('plan_measurements.order')).toBe('updated_at.desc');
      expect(url.searchParams.get('plan_quote_proposals.order')).toBe('created_at.desc');
      return Response.json([{
        plan_document_versions: [versionRow, { ...versionRow, id: pendingId, validation_status: 'quarantined' }],
        plan_measurements: [],
        plan_quote_proposals: [],
      }]);
    });
    const response = await routePlans(makeRequest(), plansEnv);
    expect(response?.status).toBe(200);
    expect(response?.headers.get('cache-control')).toBe('private, no-store');
    const result = await response?.json();
    expect(result.documents[0].previewUrl).toBe(isolatedOrigin + '/temporary-preview');
    expect(result.documents[1].scanStatus).toBe('waiting');
    expect(result.documents[1].previewUrl).toBeUndefined();
    expect(calls.map(call => call.url.pathname)).toEqual([
      authPath, capabilityPath, '/rest/v1/projects', '/rest/v1/rpc/get_plan_scan_status', '/functions/v1/manage-plan-storage',
    ]);
  });

  it('skips scan jobs and signatures when the snapshot has no pending or validated version', async () => {
    const calls = interceptSupabase(({ url }) => {
      if (url.pathname === authPath) return Response.json({ id: 'user-id' });
      if (url.pathname === capabilityPath) return Response.json({ enabled: true });
      expect(url.pathname).toBe('/rest/v1/projects');
      return Response.json([{
        plan_document_versions: [],
        plan_measurements: [],
        plan_quote_proposals: [],
      }]);
    });
    const response = await routePlans(makeRequest(), plansEnv);
    expect(response?.status).toBe(200);
    expect(await response?.json()).toMatchObject({ documents: [], measurements: [], quoteProposals: [] });
    expect(calls.map(call => call.url.pathname)).toEqual([authPath, capabilityPath, '/rest/v1/projects']);
  });

  it('keeps quarantine enabled with the Worker binding and skips legacy validation', async () => {
    const calls = interceptSupabase(({ url, body }) => {
      if (url.pathname === authPath) return Response.json({ id: 'user-id' });
      if (url.pathname === capabilityPath) return Response.json({ enabled: true });
      expect(url.pathname).toBe('/rest/v1/rpc/enqueue_plan_scan');
      expect(body).toEqual({ p_project_id: projectId, p_version_id: versionId });
      return Response.json([]);
    });
    vi.stubEnv('PLAN_SCAN_QUEUE_ENABLED', 'false');
    const response = await routePlans(makeRequest('', { action: 'finalizeUpload', versionId }), plansEnv);
    expect(response?.status).toBe(202);
    expect(response?.headers.get('cache-control')).toBe('private, no-store');
    expect(await response?.json()).toMatchObject({ queued: true, version: { validationStatus: 'quarantined' } });
    expect(calls.map(call => call.url.pathname)).toEqual([authPath, capabilityPath, '/rest/v1/rpc/enqueue_plan_scan']);
  });

  it('uses the atomic recovery RPC and signs only its target through the Worker route', async () => {
    const calls = interceptSupabase(({ url, body }) => {
      if (url.pathname === authPath) return Response.json({ id: 'user-id' });
      if (url.pathname === capabilityPath) return Response.json({ enabled: true });
      if (url.pathname === '/rest/v1/rpc/prepare_expired_plan_scan_recovery') {
        expect(body).toEqual({
          p_project_id: projectId,
          p_document_id: documentId,
          p_expired_version_id: versionId,
          p_request_id: requestId,
        });
        return Response.json([{
          recovery_id: recoveryId,
          request_id: requestId,
          project_id: projectId,
          document_id: documentId,
          source_version_id: versionId,
          target_version_id: targetVersionId,
          target_version_number: 2,
          recovery_state: 'upload_required',
          upload_required: true,
          idempotent: false,
          scanner_last_poll_at: '2026-12-16T08:30:00Z',
        }]);
      }
      expect(url.pathname).toBe('/functions/v1/manage-plan-storage');
      expect(body).toEqual({ action: 'createUploadUrl', projectId, versionId: targetVersionId });
      return Response.json({ upload: {
        bucket: 'project-plans', path: 'fixture', token: 'signed-token', signedUrl: isolatedOrigin + '/upload',
      } });
    });
    const response = await routePlans(makeRequest('', {
      action: 'prepareExpiredScanRecovery', documentId, expiredVersionId: versionId, requestId,
    }), plansEnv);
    expect(response?.status).toBe(200);
    expect(response?.headers.get('cache-control')).toBe('private, no-store');
    expect(await response?.json()).toMatchObject({
      recovery: { targetVersionId, uploadRequired: true, idempotent: false },
      upload: { bucket: 'project-plans', token: 'signed-token' },
    });
    expect(calls.map(call => call.url.pathname)).toEqual([
      authPath, capabilityPath, '/rest/v1/rpc/prepare_expired_plan_scan_recovery', '/functions/v1/manage-plan-storage',
    ]);
  });
});
