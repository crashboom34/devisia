import { analyzePlanPage } from '../analyze-plan-page/handler.ts';

Deno.test('HTTP plan review authenticates and scopes the page, then reserves, classifies, settles and reuses the result', async () => {
  const priorFetch = globalThis.fetch;
  const settings = {
    DEVIZIA_PLAN_AI_ENABLED: 'true',
    PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: 'fixture.invalid',
    SUPABASE_URL: 'https://fixture.invalid',
    SUPABASE_ANON_KEY: 'test-public',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service',
    OPENAI_API_KEY: 'test-provider',
    DEVIZIA_PLAN_DOCUMENT_PILOT_ENABLED: 'true',
    DEVIZIA_PLAN_DOCUMENT_PILOT_ORGANIZATION_ID:
      '00000000-0000-4000-8000-000000000001',
    DEVIZIA_PLAN_DOCUMENT_PILOT_EXPIRES_AT: '2099-01-01T00:00:00Z',
    DEVIZIA_PLAN_DOCUMENT_PILOT_USAGES: 'plan_page_review,plan_analysis',
    DEVIZIA_PLAN_DOCUMENT_PILOT_MODELS: 'gpt-6.1-terra,gpt-6.2-sol',
    DEVIZIA_PLAN_DOCUMENT_PILOT_ROUTING_MODES: 'automatic',
    DEVIZIA_PLAN_DOCUMENT_PILOT_REASONING_EFFORTS: 'low',
    DEVIZIA_PLAN_DOCUMENT_PILOT_MAX_OUTPUT_TOKENS: '2400',
    DEVIZIA_PLAN_DOCUMENT_PILOT_MAX_PAGES_PER_MONTH: '12',
  };
  const previous = new Map(
    Object.keys(settings).map((key) => [key, Deno.env.get(key)]),
  );
  for (const [key, value] of Object.entries(settings)) Deno.env.set(key, value);
  const id = '00000000-0000-4000-8000-000000000001';
  const page = {
    projectId: id,
    versionId: id,
    page: 1,
    excerpts: ['Mur A : 6,00 m'],
    action: 'analyze',
    consent: {
      accepted: true,
      provider: 'openai',
      version: 'plan-document-remote-openai-v1',
    },
  };
  const trace: string[] = [];
  let cached: unknown = null;
  let accessible = true;
  let documentAi = false;
  const getResponse = (data: unknown) =>
    new Response(JSON.stringify(data), {
      headers: { 'Content-Type': 'application/json' },
    });
  const run = (body: unknown = page) =>
    analyzePlanPage(
      new Request('https://edge.invalid/analyze-plan-page', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer fixture-session',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      }),
    );
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const key = url.pathname.split('/').pop()!;
    const b = JSON.parse(String(init?.body || '{}'));
    trace.push(key);
    if (url.hostname === 'api.openai.com' && key === 'responses') {
      if (
        b.store !== false || b.tools?.length || b.model !== 'gpt-6.2-sol' ||
        b.input !== JSON.stringify([{ index: 0, text: page.excerpts[0] }])
      ) throw Error('provider contract');
      return getResponse({
        id: 'simulated',
        object: 'response',
        created_at: 1,
        status: 'completed',
        model: b.model,
        output: [{
          id: 'm',
          type: 'message',
          role: 'assistant',
          status: 'completed',
          content: [{
            type: 'output_text',
            text:
              '{"observations":[{"excerpt":0,"label":"dimension"}],"questions":[]}',
            annotations: [],
          }],
        }],
        usage: { input_tokens: 100, output_tokens: 12, total_tokens: 112 },
      });
    }
    if (url.hostname !== 'fixture.invalid') throw Error('unexpected network');
    if (key === 'user') {
      return getResponse({
        id,
        aud: 'authenticated',
        role: 'authenticated',
        email: 'qa@example.invalid',
        app_metadata: {},
        user_metadata: {},
      });
    }
    if (key === 'get_plan_measurement_capability') {
      return getResponse({ enabled: true, document_ai: documentAi });
    }
    if (key === 'claim_plan_page_review') {
      return getResponse({ id, result: cached });
    }
    if (key === 'reserve_ai_budget') {
      return getResponse({
        allowed: true,
        status: 'reserved',
        reservation_id: id,
      });
    }
    if (key === 'finalize_ai_usage') return getResponse(id);
    if (key === 'finish_plan_page_review') {
      cached = b.p_result;
      return getResponse(true);
    }
    const rows: Record<string, unknown[]> = {
      plan_document_versions: accessible
        ? [{ id, organization_id: id, page_count: 1 }]
        : [],
      ai_user_preferences: [],
      ai_system_settings: [{ default_routing_mode: 'automatic' }],
      organization_members: [{ role: 'owner' }],
      organizations: [{ owner_user_id: id }],
      user_subscriptions: [{ tier_id: id }],
      subscription_tiers: [{
        id,
        name: 'pro',
        ai_model_id: id,
        ai_max_reasoning_effort: 'low',
      }],
      feature_entitlements: [{
        id,
        limits: {
          max_pages_per_project_month: 12,
          max_cost_usd_micros: 800000,
          max_output_tokens: 800,
        },
      }],
      plan_ai_policies: [{
        id,
        primary_model_id: id,
        fallback_model_id: null,
        reasoning_effort: 'low',
        max_output_tokens: 800,
        max_cost_usd_micros: 800000,
        required_capabilities: { structured_outputs: true },
        routing_mode: 'automatic',
      }],
      subscription_tier_ai_models: [{ is_premium: false }],
      ai_providers: [{ key: 'openai' }],
      ai_models: [{
        id,
        provider: 'openai',
        model_id: 'gpt-6.2-sol',
        supports_structured_outputs: true,
        reasoning_efforts: ['low'],
        input_cost_usd_per_million: 2,
        output_cost_usd_per_million: 10,
        pricing_verified_at: '2026-12-03',
        metadata_source: 'https://developers.openai.com/models/gpt-6.2-sol',
        context_window_tokens: 400000,
        max_output_tokens: 32000,
      }],
    };
    if (!(key in rows)) throw Error('unknown fixture operation ' + key);
    if (
      key === 'plan_document_versions' &&
      (url.searchParams.get('project_id') !== 'eq.' + id ||
        url.searchParams.get('validation_status') !== 'eq.validated' ||
        url.searchParams.get('deleted_at') !== 'is.null')
    ) throw Error('scope');
    const one = new Headers(init?.headers).get('accept')?.includes(
      'vnd.pgrst.object',
    );
    return getResponse(one ? rows[key][0] ?? null : rows[key]);
  };
  try {
    Deno.env.set('DEVIZIA_PLAN_AI_ENABLED', 'false');
    if ((await run()).status !== 403 || trace.length) {
      throw Error('feature gate');
    }
    Deno.env.set('DEVIZIA_PLAN_AI_ENABLED', 'true');
    if ((await run()).status !== 403 || trace.includes('reserve_ai_budget')) {
      throw Error('A Plans grant alone must not enable document AI');
    }
    documentAi = true;
    Deno.env.set('DEVIZIA_PLAN_DOCUMENT_PILOT_ENABLED', 'false');
    const closedAt = trace.length;
    if ((await run()).status !== 403 ||
      trace.slice(closedAt).includes('claim_plan_page_review')) {
      throw Error('pilot revocation');
    }
    Deno.env.set('DEVIZIA_PLAN_DOCUMENT_PILOT_ENABLED', 'true');
    accessible = false;
    if ((await run()).status !== 404) throw Error('page visibility');
    accessible = true;
    if ((await run({ ...page, page: 2 })).status !== 404) {
      throw Error('page bounds');
    }
    if ((await run({ ...page, image: 'forbidden' })).status !== 400) {
      throw Error('modality');
    }
    if ((await run({ ...page, consent: undefined })).status !== 400) {
      throw Error('explicit consent');
    }
    const previewStart = trace.length;
    const preview = await run({ ...page, action: 'preview', consent: undefined });
    if (preview.status !== 200) throw Error('preview unavailable');
    const admission = (await preview.json()).admission;
    if (
      admission?.costCeilingUsdMicros !== 800000 ||
      admission?.requiresConsentVersion !== 'plan-document-remote-openai-v1'
    ) throw Error('preview contract');
    if (
      trace.slice(previewStart).some((entry) =>
        ['claim_plan_page_review', 'reserve_ai_budget', 'responses'].includes(entry)
      )
    ) throw Error('preview must not reserve or call provider');
    const res = await run();
    if (res.status !== 200) {
      throw Error(
        'unexpected HTTP ' + res.status + ' after ' + trace.join(','),
      );
    }
    const output = await res.json();
    if (
      output.cached !== false || output.observations[0].excerpt !== 0 ||
      output.processing?.actualCostUsdMicros !== 320 ||
      output.source?.modelId !== 'gpt-6.2-sol'
    ) {
      throw Error('classification');
    }
    const again = await run();
    if (again.status !== 200 || !(await again.json()).cached) {
      throw Error('cache miss');
    }
    const charged = trace.filter((x) =>
      ['reserve_ai_budget', 'responses', 'finalize_ai_usage'].includes(x)
    );
    if (charged.join(',') !== 'reserve_ai_budget,responses,finalize_ai_usage') {
      throw Error('accounting');
    }
  } finally {
    globalThis.fetch = priorFetch;
    for (const [key, value] of previous) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});
