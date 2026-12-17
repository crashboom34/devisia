import assert from 'node:assert/strict';
import {
  INPUT_LIMIT,
  inspectVisual,
  planVisualRoute,
  prepareVisualRequest,
  readVisualReview,
  visualEstimate,
  visualRequest,
} from '../_shared/plan-visual-review.ts';
import type { AiRoute } from '../_shared/ai-router.ts';
import { analyzePlanVisual } from '../analyze-plan-visual/handler.ts';
const model = {
  id: 'fixture',
  display_name: 'Sol',
  provider: 'openai',
  model_id: 'gpt-6.2-sol',
  input_cost_usd_per_million: 2,
  output_cost_usd_per_million: 10,
  pricing_verified_at: '2026-12-16',
  metadata_source: 'https://developers.openai.com/models/gpt-6.2-sol',
  context_window_tokens: 400_000,
  max_output_tokens: 32_000,
  supports_structured_outputs: true,
  supports_vision: true,
};
Deno.test('visual admission prices the maximum counted input and bounded output', () => {
  // Standard 30-minute cache writes can cost more than uncached input.
  assert.equal(visualEstimate(model, '', 800).estimatedCostUsdMicros, 33000);
  assert.equal(visualEstimate({
    ...model, input_cost_usd_per_million: 1, output_cost_usd_per_million: 5,
  }, '', 800).estimatedCostUsdMicros, 16500);
  assert.throws(() => visualEstimate(model, '', 2401));
  const route = {
    tier: 'pro', tierId: 'tier', taskType: 'plan_analysis', complexity: 1,
    reasoningEffort: 'low', maxOutputTokens: 800, models: [model],
    routingMode: 'automatic', policyId: 'policy', maxCostUsdMicros: 40_000,
    requiredCapabilities: ['structured_outputs', 'vision'],
  } satisfies AiRoute;
  assert.equal(planVisualRoute(route), route);
  assert.throws(() => planVisualRoute({ ...route, models: [{ ...model, supports_vision: false }] }));
  assert.throws(() => planVisualRoute({
    ...route,
    tier: 'starter',
    models: [{ ...model, model_id: 'gpt-6-luna' }],
  }));
  assert.throws(() => planVisualRoute({ ...route, models: [{ ...model, pricing_verified_at: null }] }));
  assert.throws(() =>
    readVisualReview(
      '{"document":{"type":"roof_plan","evidence":"visual"},"observations":[{"kind":"dimension","text":"6 m","zone":[0.8,0.2,0.1,0.3],"evidence":"visual"}],"questions":[]}',
    )
  );
  assert.throws(() => readVisualReview(JSON.stringify({
    document: { type: 'roof_plan', evidence: 'visual' },
    observations: Array.from({ length: 7 }, () => ({
      kind: 'annotation', text: 'Repère', zone: [0.1, 0.1, 0.2, 0.2], evidence: 'written',
    })),
    questions: [],
  })));
  assert.throws(() => readVisualReview(JSON.stringify({
    document: { type: 'roof_plan', evidence: 'visual' }, observations: [],
    questions: ['Question 1', 'Question 2', 'Question 3'],
  })));
});

Deno.test('visual output adapts to reasoning, route and the admitted financial ceiling', () => {
  const route = {
    tier: 'pro', tierId: 'tier', taskType: 'plan_analysis', complexity: 1,
    reasoningEffort: 'low', maxOutputTokens: 2_400, models: [model],
    routingMode: 'automatic', policyId: 'policy', maxCostUsdMicros: 40_000,
    requiredCapabilities: ['structured_outputs', 'vision'],
  } satisfies AiRoute;
  const sol = prepareVisualRequest(route);
  assert.equal(sol.request.maxOutputTokens, 1_500);
  assert.equal(sol.request.reasoningEffort, 'low');
  assert.equal(sol.route.maxOutputTokens, 1_500);
  assert.equal(visualEstimate(model, '', sol.request.maxOutputTokens).estimatedCostUsdMicros, 40_000);

  const terraModel = {
    ...model,
    display_name: 'Terra', model_id: 'gpt-6.1-terra',
    input_cost_usd_per_million: 1, output_cost_usd_per_million: 5,
  };
  const terra = prepareVisualRequest({ ...route, tier: 'business', models: [terraModel] });
  assert.equal(terra.request.maxOutputTokens, 1_500);
  assert.equal(terra.request.reasoningEffort, 'low');
  assert.equal(visualEstimate(terraModel, '', terra.request.maxOutputTokens).estimatedCostUsdMicros, 20_000);

  assert.throws(() => prepareVisualRequest({ ...route, maxOutputTokens: 800 }));
  const limited = { ...model, max_output_tokens: undefined, max_tokens: 800 };
  assert.throws(() => prepareVisualRequest({ ...route, models: [limited] }));
  assert.throws(() => prepareVisualRequest({ ...route, maxCostUsdMicros: 39_999 }));
  assert.throws(() => prepareVisualRequest({ ...route, reasoningEffort: 'minimal' }));
});
Deno.test('a visual preflight covers the exact same file and schema; an oversized count prevents inference', async () => {
  const previous = globalThis.fetch;
  const key = Deno.env.get('OPENAI_API_KEY');
  Deno.env.set('OPENAI_API_KEY', 'fixture');
  const observed: string[] = [];
  let count = 100;
  let counted = '';
  let responseStatus = 'completed';
  const review = {
    document: { type: 'roof_plan', evidence: 'visual' },
    observations: [{
      kind: 'dimension',
      text: '6 m',
      evidence: 'written',
      classification: 'to_verify',
      zone: [0.1, 0.1, 0.3, 0.2],
    }],
    questions: [],
  };
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init),
      path = new URL(req.url).pathname,
      body = await req.json();
    observed.push(path);
    assert.equal(new URL(req.url).origin, 'https://api.openai.com');
    assert.equal(body.model, model.model_id);
    assert.equal(body.input[0].content[1].type, 'input_file');
    assert.equal(
      body.input[0].content[1].file_data,
      'data:application/pdf;base64,AQI=',
    );
    assert.equal(body.text.format.strict, true);
    assert.equal(body.reasoning.effort, visualRequest.reasoningEffort);
    if (path.endsWith('/input_tokens')) {
      counted = JSON.stringify([
        body.instructions,
        body.reasoning,
        body.text,
        body.input,
      ]);
      return Response.json({
        object: 'response.input_tokens',
        input_tokens: count,
      });
    }
    assert.equal(
      counted,
      JSON.stringify([
        body.instructions,
        body.reasoning,
        body.text,
        body.input,
      ]),
    );
    assert.equal(body.store, false);
    assert.equal(body.service_tier, 'default');
    assert.equal(body.tools, undefined);
    return Response.json({
      object: 'response',
      id: 'resp_synthetic',
      model: model.model_id,
      status: responseStatus,
      output: [{
        id: 'm',
        type: 'message',
        role: 'assistant',
        content: [{
          type: 'output_text',
          text: JSON.stringify(review),
          annotations: [],
        }],
      }],
      usage: {
        input_tokens: 100,
        output_tokens: 32,
        total_tokens: 132,
        input_tokens_details: { cached_tokens: 0 },
        output_tokens_details: { reasoning_tokens: 1 },
      },
    });
  };
  try {
    const run = () =>
      inspectVisual(
        model,
        visualRequest,
        new Uint8Array([1, 2]),
        'application/pdf',
      );
    assert.deepEqual(readVisualReview((await run()).content), review);
    const classified = readVisualReview(JSON.stringify({
      document: { type: 'structural_plan', evidence: 'uncertain' },
      observations: [
        { kind: 'element', text: 'Poutre probable', evidence: 'visual', zone: [0.1, 0.1, 0.2, 0.2] },
        { kind: 'contradiction', text: 'Deux repères diffèrent', evidence: 'uncertain', zone: [0.2, 0.2, 0.3, 0.3] },
      ],
      questions: [],
    }));
    assert.deepEqual(
      classified.observations.map((observation) => observation.classification),
      ['estimated', 'contradictory'],
    );
    responseStatus = 'incomplete';
    await assert.rejects(run, (error) =>
      error instanceof Error && error.message === 'Lecture visuelle incomplète'
    );
    responseStatus = 'completed';
    count = INPUT_LIMIT + 1;
    await assert.rejects(run, /Limite/);
    assert.deepEqual(observed, [
      '/v1/responses/input_tokens',
      '/v1/responses',
      '/v1/responses/input_tokens',
      '/v1/responses',
      '/v1/responses/input_tokens',
    ]);
  } finally {
    globalThis.fetch = previous;
    if (key === undefined) Deno.env.delete('OPENAI_API_KEY');
    else Deno.env.set('OPENAI_API_KEY', key);
  }
});
Deno.test('production ref is refused even with visual flags enabled', async () => {
  const v = {
    SUPABASE_URL: 'https://fwuwzoxanrmsobwfnbxe.supabase.co',
    PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: 'fwuwzoxanrmsobwfnbxe',
    DEVIZIA_PLAN_VISION_ENABLED: 'true',
    PLAN_MEASUREMENTS_BACKEND_ENABLED: 'true',
  };
  const old = Object.fromEntries(
    Object.keys(v).map((k) => [k, Deno.env.get(k)]),
  );
  try {
    for (const [k, val] of Object.entries(v)) Deno.env.set(k, val);
    const res = await analyzePlanVisual(
      new Request('https://edge.invalid', { method: 'POST' }),
    );
    assert.equal(res.status, 403);
  } finally {
    for (const [k, val] of Object.entries(old)) {
      if (val === undefined) Deno.env.delete(k);
      else Deno.env.set(k, val);
    }
  }
});
