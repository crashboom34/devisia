import assert from 'node:assert/strict';
import { analyzePlanVisual } from '../analyze-plan-visual/handler.ts';

Deno.test('a visual selection binds the session, project, version, format right and stored bytes before any external request', async () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const env = {
    SUPABASE_URL: 'https://fixture.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service',
    SUPABASE_ANON_KEY: 'test-public',
    DEVIZIA_PLAN_VISION_ENABLED: 'true',
    PLAN_MEASUREMENTS_BACKEND_ENABLED: 'true',
    PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: 'fixture.invalid',
    DEVIZIA_PLAN_DOCUMENT_PILOT_ENABLED: 'true',
    DEVIZIA_PLAN_DOCUMENT_PILOT_ORGANIZATION_ID: id,
    DEVIZIA_PLAN_DOCUMENT_PILOT_EXPIRES_AT: '2099-01-01T00:00:00Z',
    DEVIZIA_PLAN_DOCUMENT_PILOT_USAGES: 'plan_page_review,plan_analysis',
    DEVIZIA_PLAN_DOCUMENT_PILOT_MODELS: 'gpt-6.1-terra,gpt-6.2-sol',
    DEVIZIA_PLAN_DOCUMENT_PILOT_ROUTING_MODES: 'automatic',
    DEVIZIA_PLAN_DOCUMENT_PILOT_REASONING_EFFORTS: 'low',
    DEVIZIA_PLAN_DOCUMENT_PILOT_MAX_OUTPUT_TOKENS: '2400',
    DEVIZIA_PLAN_DOCUMENT_PILOT_MAX_PAGES_PER_MONTH: '12',
  };
  const settings = Object.entries(env).map(([k, v]) => {
    const old = Deno.env.get(k);
    Deno.env.set(k, v);
    return [k, old] as const;
  });
  const oldFetch = globalThis.fetch;
  let visible = false, entitled = false, cached = false;
  let outputCap = 800, inputCap = 12000;
  const calls: string[] = [];
  globalThis.fetch = async (input, init) => {
    const u = new URL(input instanceof Request ? input.url : String(input));
    assert.equal(u.hostname, 'fixture.invalid');
    const k = u.pathname.split('/').pop()!;
    calls.push(k);
    if (k === 'user') {
      return Response.json({
        id,
        role: 'authenticated',
        aud: 'authenticated',
        app_metadata: {},
        user_metadata: {},
      });
    }
    if (k === 'get_plan_measurement_capability') {
      return Response.json({ enabled: true, document_ai: true });
    }
    if (k === 'claim_plan_page_review') {
      return Response.json({
        id,
        result: cached ? { observations: [], questions: [] } : null,
      });
    }
    if (k === 'fixture.png') return new Response(new Uint8Array([0]));
    let rows: unknown[];
    switch (k) {
      case 'plan_document_versions':
        assert.equal(u.searchParams.get('project_id'), 'eq.' + id);
        assert.equal(u.searchParams.get('id'), 'eq.' + id);
        assert.equal(u.searchParams.get('validation_status'), 'eq.validated');
        assert.equal(u.searchParams.get('deleted_at'), 'is.null');
        rows = visible
          ? [{
            id,
            organization_id: id,
            page_count: 1,
            file_size_bytes: 1,
            sha256_hex: 'a'.repeat(64),
            storage_path: 'fixture.png',
            plan_documents: { media_type: 'image/png' },
          }]
          : [];
        break;
      case 'ai_user_preferences':
        rows = [];
        break;
      case 'ai_system_settings':
        rows = [{ default_routing_mode: 'automatic' }];
        break;
      case 'organization_members':
        rows = [{ role: 'owner' }];
        break;
      case 'organizations':
        rows = [{ owner_user_id: id }];
        break;
      case 'user_subscriptions':
        rows = [{ tier_id: id }];
        break;
      case 'subscription_tiers':
        rows = [{
          id,
          name: 'pro',
          ai_model_id: id,
          ai_max_reasoning_effort: 'low',
        }];
        break;
      case 'subscription_tier_ai_models':
        rows = [{ is_premium: false }];
        break;
      case 'ai_providers':
        rows = [{ key: 'openai' }];
        break;
      case 'feature_entitlements': {
        const feature = u.searchParams.get('feature_key');
        assert.ok(
          ['eq.plan_analysis', 'eq.plan_visual_image'].includes(
            String(feature),
          ),
        );
        rows = feature === 'eq.plan_analysis' || entitled
          ? [{
            id,
            limits: {
              max_cost_usd_micros: 40000,
              max_input_tokens: inputCap,
              max_pages_per_request: 1,
              max_file_bytes: 2000000,
              max_output_tokens: outputCap,
              max_pages_per_project_month: 12,
            },
          }]
          : [];
        break;
      }
      case 'plan_ai_policies':
        assert.equal(u.searchParams.get('order'), 'priority.asc');
        assert.equal(u.searchParams.get('limit'), '1');
        rows = [{
          id,
          primary_model_id: id,
          reasoning_effort: 'low',
          max_output_tokens: 1500,
          max_cost_usd_micros: 800000,
          routing_mode: 'automatic',
        }];
        break;
      case 'ai_models':
        rows = [{
          id,
          provider: 'openai',
          model_id: 'gpt-6.2-sol',
          supports_vision: true,
          supports_structured_outputs: true,
          reasoning_efforts: ['low'],
          input_cost_usd_per_million: 2,
          output_cost_usd_per_million: 10,
          pricing_verified_at: '2026-12-16',
          metadata_source:
            'https://developers.openai.com/models/gpt-6.2-sol',
          context_window_tokens: 400000,
          max_output_tokens: 32000,
        }];
        break;
      default:
        throw Error('Unexpected operation ' + k);
    }
    const one = new Headers(init?.headers).get('accept')?.includes(
      'vnd.pgrst.object',
    );
    return Response.json(one ? rows[0] ?? null : rows);
  };
  const run = (overrides: Record<string, unknown> = {}) =>
    analyzePlanVisual(
      new Request('https://edge.invalid', {
        method: 'POST',
        headers: { Authorization: 'Bearer fixture-session' },
        body: JSON.stringify({
          projectId: id,
          versionId: id,
          page: 1,
          action: 'analyze',
          consent: {
            accepted: true,
            provider: 'openai',
            version: 'plan-document-remote-openai-v1',
          },
          ...overrides,
        }),
      }),
    );
  try {
    assert.equal((await run()).status, 404);
    visible = true;
    assert.equal((await run()).status, 403);
    assert.ok(!calls.includes('claim_plan_page_review'));
    entitled = true;
    Deno.env.set('DEVIZIA_PLAN_DOCUMENT_PILOT_ENABLED', 'false');
    const revokedAt = calls.length;
    assert.equal((await run()).status, 403);
    assert.ok(!calls.slice(revokedAt).includes('claim_plan_page_review'));
    Deno.env.set('DEVIZIA_PLAN_DOCUMENT_PILOT_ENABLED', 'true');
    assert.equal((await run({ consent: undefined })).status, 400);
    const blockedStart = calls.length;
    assert.equal((await run({ action: 'preview', consent: undefined })).status, 403);
    outputCap = 1500;
    inputCap = 9999;
    assert.equal((await run()).status, 403);
    assert.ok(!calls.slice(blockedStart).some(entry =>
      ['claim_plan_page_review', 'fixture.png', 'reserve_ai_budget'].includes(entry)));
    inputCap = 10000;
    const previewStart = calls.length;
    const preview = await run({ action: 'preview', consent: undefined });
    assert.equal(preview.status, 200);
    const previewBody = await preview.json();
    assert.equal(previewBody.admission.costCeilingUsdMicros, 40000);
    assert.equal(previewBody.admission.estimatedCostUsdMicros, 40000);
    assert.ok(
      !calls.slice(previewStart).some((entry) =>
        ['claim_plan_page_review', 'fixture.png', 'reserve_ai_budget'].includes(entry)
      ),
    );
    assert.equal((await run()).status, 422);
    cached = true;
    const r = await run();
    assert.equal(r.status, 200);
    assert.equal((await r.json()).cached, true);
    assert.equal(calls.filter((k) => k === 'fixture.png').length, 1);
    assert.ok(!calls.includes('reserve_ai_budget'));
  } finally {
    globalThis.fetch = oldFetch;
    for (const [k, v] of settings) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
});
