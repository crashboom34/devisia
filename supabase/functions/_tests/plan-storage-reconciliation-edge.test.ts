import { reconcilePlanStorage } from '../reconcile-plan-storage/handler.ts';
import { strict as assert } from 'node:assert';

Deno.test('storage reconciliation is service-only, bounded, dry-run capable and receipt-backed', async () => {
  const env = {
    PLAN_MEASUREMENTS_BACKEND_ENABLED: 'true',
    PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: 'fixture.invalid',
    SUPABASE_URL: 'https://fixture.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service',
  };
  const saved = new Map(Object.keys(env).map((key) => [key, Deno.env.get(key)]));
  const previous = globalThis.fetch;
  const receipt = '00000000-0000-4000-8000-000000000001';
  const version = '00000000-0000-4000-8000-000000000002';
  const path = 'org/project/document/version';
  const calls: string[] = [];
  const invoke = (body: unknown, token = 'test-service') => reconcilePlanStorage(new Request('https://edge.invalid/reconcile', {
    method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body),
  }));
  try {
    for (const [key,value] of Object.entries(env)) Deno.env.set(key,value);
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const headers = new Headers(init?.headers);
      assert.equal(url.hostname,'fixture.invalid');
      assert.equal(headers.get('apikey'),'test-service');
      calls.push(url.pathname);
      if (url.pathname.endsWith('/count_stale_plan_storage')) return Response.json(2);
      if (url.pathname.endsWith('/claim_stale_plan_storage')) return Response.json([{receipt_id:receipt,version_id:version,storage_path:path}]);
      if (url.pathname.endsWith('/finish_plan_storage_purge')) return Response.json(true);
      assert.equal(url.pathname,'/storage/v1/object/project-plans');
      assert.deepEqual(JSON.parse(String(init?.body)),{prefixes:[path]});
      return Response.json([]);
    };
    assert.equal((await invoke({},'wrong')).status,401);
    assert.equal(calls.length,0);
    assert.equal((await invoke({limit:101,dryRun:false})).status,400);
    const preview=await invoke({limit:5});
    assert.equal(preview.status,200);
    const previewBody=await preview.json();
    assert.equal(previewBody.dryRun,true);
    assert.equal(previewBody.eligible,2);
    assert.equal(previewBody.claimed,0);
    assert.match(previewBody.cutoff,/^\d{4}-\d{2}-\d{2}T/);
    const active=await invoke({limit:1,dryRun:false});
    assert.equal(active.status,200);
    const activeBody=await active.json();
    assert.deepEqual({dryRun:activeBody.dryRun,eligible:activeBody.eligible,claimed:activeBody.claimed,purged:activeBody.purged,retry:activeBody.retry},
      {dryRun:false,eligible:1,claimed:1,purged:1,retry:0});
    assert(calls.some((call)=>call.endsWith('/claim_stale_plan_storage')));
    assert(calls.some((call)=>call.endsWith('/finish_plan_storage_purge')));
  } finally {
    globalThis.fetch=previous;
    for (const [key,value] of saved) value === undefined ? Deno.env.delete(key) : Deno.env.set(key,value);
  }
});
