import assert from 'node:assert/strict';
import {
  INPUT_LIMIT,
  inspectVisual,
  readVisualReview,
  visualEstimate,
  visualRequest,
} from '../_shared/plan-visual-review.ts';
import { analyzePlanVisual } from '../analyze-plan-visual/handler.ts';
const model = {
  id: 'fixture',
  display_name: 'Sol',
  provider: 'openai',
  model_id: 'gpt-6.2-sol',
  input_cost_usd_per_million: 2,
  output_cost_usd_per_million: 10,
};
Deno.test('visual admission prices the maximum counted input and bounded output', () => {
  assert.equal(visualEstimate(model, '', 800).estimatedCostUsdMicros, 38000);
  assert.throws(() => visualEstimate(model, '', 801));
  assert.throws(() =>
    readVisualReview(
      '{"observations":[{"kind":"dimension","text":"6 m","zone":[0.8,0.2,0.1,0.3]}],"questions":[]}',
    )
  );
});
Deno.test('a visual preflight covers the exact same file and schema; an oversized count prevents inference', async () => {
  const previous = globalThis.fetch;
  const key = Deno.env.get('OPENAI_API_KEY');
  Deno.env.set('OPENAI_API_KEY', 'fixture');
  const observed: string[] = [];
  let count = 100;
  let counted = '';
  const review = {
    observations: [{
      kind: 'dimension',
      text: '6 m',
      evidence: 'written',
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
      status: 'completed',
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
    count = INPUT_LIMIT + 1;
    await assert.rejects(run, /Limite/);
    assert.deepEqual(observed, [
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
