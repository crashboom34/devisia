import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPlansRequestClient, PlansApiError } from '@/lib/plans-metres/server-auth';

// The Plans API client must stay small enough to load within the Workers Free CPU budget:
// it talks to PostgREST, Edge Functions and GoTrue directly instead of loading all of supabase-js.
const isolat = 'https://vibvekzkhadsiabfvhkp.supabase.co';
const userId = 'c1100000-0000-4000-8000-0000000000aa';

function stubTarget() {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', isolat);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-public-key');
  vi.stubEnv('PLAN_MEASUREMENTS_BACKEND_ENABLED', 'true');
  vi.stubEnv('PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF', 'vibvekzkhadsiabfvhkp');
  vi.stubEnv('PLAN_MEASUREMENTS_PRODUCTION_RELEASE', '');
}

const request = (authorization?: string) => new Request('http://127.0.0.1/api/projects/x/plans', {
  headers: authorization ? { authorization } : {},
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Plans request client', () => {
  it('refuses a request without a bearer token before any network call', async () => {
    stubTarget();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(createPlansRequestClient(request())).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses an invalid session reported by Auth', async () => {
    stubTarget();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"msg":"invalid JWT"}', { status: 401 })));
    const failure = await createPlansRequestClient(request('Bearer expired')).catch((error) => error);
    expect(failure).toBeInstanceOf(PlansApiError);
    expect(failure.status).toBe(401);
  });

  it('refuses when Auth is unreachable', async () => {
    stubTarget();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network down')));
    await expect(createPlansRequestClient(request('Bearer token'))).rejects.toMatchObject({ status: 401 });
  });

  it('verifies the user with Auth, then queries PostgREST, RPC and Edge Functions with the caller token', async () => {
    stubTarget();
    const calls: Array<{ url: string; method: string; headers: Headers }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const headers = new Headers(input instanceof Request ? input.headers : init?.headers);
      calls.push({ url, method: (input instanceof Request ? input.method : init?.method) || 'GET', headers });
      if (url.endsWith('/auth/v1/user')) return Response.json({ id: userId, email: 'qa@example.test' });
      if (url.includes('/rest/v1/rpc/')) return Response.json({ enabled: true });
      if (url.includes('/rest/v1/')) return Response.json([{ id: 'row' }]);
      return Response.json({ previews: [] });
    }));

    const { client, user } = await createPlansRequestClient(request('Bearer caller-token'));
    expect(user.id).toBe(userId);
    const rows = await client.from('plan_document_versions').select('id').eq('project_id', 'p').is('deleted_at', null);
    const rpc = await client.rpc('get_plan_measurement_capability', { p_project_id: 'p' });
    const edge = await client.functions.invoke('manage-plan-storage', { body: { action: 'createPreviewUrls' } });

    expect(rows.data).toEqual([{ id: 'row' }]);
    expect(rpc.data).toEqual({ enabled: true });
    expect(edge.data).toEqual({ previews: [] });
    expect(calls.map((call) => new URL(call.url).pathname)).toEqual([
      '/auth/v1/user',
      '/rest/v1/plan_document_versions',
      '/rest/v1/rpc/get_plan_measurement_capability',
      '/functions/v1/manage-plan-storage',
    ]);
    for (const call of calls) {
      expect(new URL(call.url).origin).toBe(isolat);
      expect(call.headers.get('apikey')).toBe('anon-public-key');
      expect(call.headers.get('authorization')).toBe('Bearer caller-token');
    }
    expect(calls[2].method).toBe('POST');
    expect(calls[3].method).toBe('POST');
  });

  it('does not load the full supabase-js bundle in the Plans API path', async () => {
    const { readFile } = await import('node:fs/promises');
    for (const file of ['lib/plans-metres/server-auth.ts', 'app/api/projects/[projectId]/plans/route.ts']) {
      const source = await readFile(file, 'utf8');
      expect(source, file).not.toMatch(/from ['"]@supabase\/supabase-js['"]/);
    }
  });

  it('keeps the production project refused before verifying the session', async () => {
    stubTarget();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://fwuwzoxanrmsobwfnbxe.supabase.co');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(createPlansRequestClient(request('Bearer token'))).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
