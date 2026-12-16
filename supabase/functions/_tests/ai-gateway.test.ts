import { executeAiRequest } from '../_shared/ai-gateway.ts';
import { AiProviderError } from '../_shared/ai-provider.ts';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const models = [
  { id: 'primary', provider: 'openai', model_id: 'gpt-test', display_name: 'Primary', input_cost_usd_per_million: 2, output_cost_usd_per_million: 10, context_window_tokens: 10_000, pricing_verified_at: '2026-12-01', metadata_source: 'official' },
  { id: 'fallback', provider: 'openai', model_id: 'gpt-test-mini', display_name: 'Fallback', input_cost_usd_per_million: 0.1, output_cost_usd_per_million: 0.5, context_window_tokens: 10_000, pricing_verified_at: '2026-12-01', metadata_source: 'official' },
];

function createContext(rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: any; error: any }>) {
  return {
    supabase: { rpc }, requestId: '5ea6c7f5-4e1f-4dcf-97cc-e4ef28d3d765',
    organizationId: 'org', userId: 'user', featureKey: 'quote_generation',
    route: {
      tier: 'pro', tierId: 'tier', taskType: 'quote_generation' as const, complexity: 2 as const,
      reasoningEffort: 'medium', maxOutputTokens: 200, models, policyId: 'policy',
      routingMode: 'automatic' as const, maxCostUsdMicros: 100_000, requiredCapabilities: [],
    },
  };
}

function successfulRpc(calls: Array<[string, Record<string, unknown>]>) {
  let reservation = 0;
  return async (name: string, args: Record<string, unknown>) => {
    calls.push([name, args]);
    if (name === 'reserve_ai_budget') return { data: { allowed: true, reservation_id: `r${++reservation}`, status: 'reserved', idempotent: false }, error: null };
    if (name === 'finalize_ai_usage') return { data: 'usage', error: null };
    return { data: null, error: null };
  };
}

Deno.test('AI gateway reserves before dispatch and finalizes actual usage', async () => {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const provider = async () => ({ content: '{"ok":true}', providerRequestId: 'req', tokensInput: 12, tokensOutput: 4, tokensCached: 2, tokensReasoning: 1 });
  const result = await executeAiRequest(createContext(successfulRpc(calls)), { instructions: 'i', input: 'x', maxOutputTokens: 200 }, undefined, provider);
  assert(result.model.id === 'primary', 'primary model expected');
  assert(calls[0][0] === 'reserve_ai_budget' && calls[1][0] === 'finalize_ai_usage', 'reserve must precede finalize');
  assert(calls[1][1].p_input_tokens === 12 && calls[1][1].p_routing_mode === 'automatic', 'actual usage must be finalized');
});

Deno.test('AI gateway settles invalid paid output without an automatic second charge', async () => {
  const calls: Array<[string, Record<string, unknown>]> = [];
  let attempt = 0;
  const provider = async () => ++attempt === 1
    ? { content: 'bad', providerRequestId: 'bad', tokensInput: 10, tokensOutput: 2, tokensCached: 0, tokensReasoning: 0 }
    : { content: '{}', providerRequestId: 'good', tokensInput: 8, tokensOutput: 2, tokensCached: 0, tokensReasoning: 0 };
  let error: any;
  try {
    await executeAiRequest(createContext(successfulRpc(calls)), { instructions: 'i', input: 'x', maxOutputTokens: 200 }, JSON.parse, provider);
  } catch (caught) {
    error = caught;
  }
  const settlements = calls.filter(([name]) => name === 'finalize_ai_usage');
  assert(error?.code === 'invalid_output', 'the paid invalid output must remain explicit');
  assert(attempt === 1, 'no automatic paid fallback expected');
  assert(settlements.length === 1, 'the single billed attempt must be settled');
  assert(settlements[0][1].p_status === 'error' && settlements[0][1].p_error_code === 'invalid_output', 'invalid output must be billed as error');
});

Deno.test('AI gateway settles an incomplete paid response once and waits for explicit user retry', async () => {
  const calls: Array<[string, Record<string, unknown>]> = [];
  let providerCalls = 0;
  let error: any;
  try {
    await executeAiRequest(
      createContext(successfulRpc(calls)),
      { instructions: 'i', input: 'x', maxOutputTokens: 2_400 },
      undefined,
      async () => {
        providerCalls++;
        throw new AiProviderError('incomplete', 'incomplete_response', undefined, true, true, {
          content: '', providerRequestId: 'resp-incomplete', tokensInput: 1_609,
          tokensOutput: 1_600, tokensCached: 0, tokensReasoning: 1_217,
        });
      },
    );
  } catch (caught) {
    error = caught;
  }
  const settlements = calls.filter(([name]) => name === 'finalize_ai_usage');
  assert(error?.code === 'incomplete_response', 'incomplete response must remain distinguishable');
  assert(providerCalls === 1, 'no automatic second provider call expected');
  assert(calls.filter(([name]) => name === 'reserve_ai_budget').length === 1, 'one reservation expected');
  assert(settlements.length === 1 && settlements[0][1].p_error_code === 'incomplete_response', 'usage must be finalized once');
  assert(settlements[0][1].p_reasoning_tokens === 1_217, 'reasoning usage must be conserved');
});

Deno.test('AI gateway tries cheaper candidate after primary reservation cap denial', async () => {
  const calls: Array<[string, Record<string, unknown>]> = [];
  let reservations = 0;
  const rpc = async (name: string, args: Record<string, unknown>) => {
    calls.push([name, args]);
    if (name === 'reserve_ai_budget' && ++reservations === 1) return { data: { allowed: false, code: 'AI_REQUEST_CAP' }, error: null };
    if (name === 'reserve_ai_budget') return { data: { allowed: true, reservation_id: 'r2', status: 'reserved', idempotent: false }, error: null };
    return { data: 'usage', error: null };
  };
  let providerCalls = 0;
  const provider = async () => { providerCalls++; return { content: '{}', providerRequestId: 'req', tokensInput: 2, tokensOutput: 1, tokensCached: 0, tokensReasoning: 0 }; };
  const result = await executeAiRequest(createContext(rpc), { instructions: 'i', input: 'x', maxOutputTokens: 200 }, undefined, provider);
  assert(result.model.id === 'fallback' && providerCalls === 1, 'only cheaper fallback should be dispatched');
});

Deno.test('AI gateway economy mode orders by request-specific input and output cost', async () => {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const context: any = createContext(successfulRpc(calls));
  context.route.routingMode = 'economic';
  context.route.maxCostUsdMicros = 100_000;
  context.route.models = [
    { ...models[0], id: 'cheap-input', input_cost_usd_per_million: 0.01, output_cost_usd_per_million: 100 },
    { ...models[1], id: 'cheap-output', input_cost_usd_per_million: 10, output_cost_usd_per_million: 0.01 },
  ];
  const dispatched: string[] = [];
  const provider = async (model: any) => {
    dispatched.push(model.id);
    return { content: '{}', providerRequestId: 'req', tokensInput: 2, tokensOutput: 1, tokensCached: 0, tokensReasoning: 0 };
  };
  const result = await executeAiRequest(context, { instructions: 'i', input: 'x', maxOutputTokens: 200 }, undefined, provider);
  assert(result.model.id === 'cheap-output', 'economy must include expected output cost for this request');
  assert(dispatched.length === 1 && dispatched[0] === 'cheap-output', 'lowest total expected cost must dispatch first');
});

Deno.test('AI gateway skips a candidate whose context is too small before reserve or dispatch', async () => {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const context: any = createContext(successfulRpc(calls));
  context.route.models = [
    { ...models[0], context_window_tokens: 100 },
    { ...models[1], context_window_tokens: 10_000 },
  ];
  const dispatched: string[] = [];
  const provider = async (model: any) => {
    dispatched.push(model.id);
    return { content: '{}', providerRequestId: 'req', tokensInput: 2, tokensOutput: 1, tokensCached: 0, tokensReasoning: 0 };
  };
  const result = await executeAiRequest(context, { instructions: 'i', input: 'x', maxOutputTokens: 200 }, undefined, provider);
  assert(result.model.id === 'fallback' && dispatched[0] === 'fallback', 'compatible fallback must be used');
  assert(calls.filter(([name]) => name === 'reserve_ai_budget').length === 1, 'incompatible context must not reserve budget');
});

Deno.test('AI gateway returns a stable context error when every candidate is too small', async () => {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const context: any = createContext(successfulRpc(calls));
  context.route.models = models.map((model) => ({ ...model, context_window_tokens: 100 }));
  let providerCalls = 0;
  let error: any;
  try {
    await executeAiRequest(context, { instructions: 'i', input: 'x', maxOutputTokens: 200 }, undefined, async () => {
      providerCalls++;
      throw new Error('must not dispatch');
    });
  } catch (caught) {
    error = caught;
  }
  assert(error?.code === 'context_window_exceeded' && error?.status === 400, 'stable context error expected');
  assert(providerCalls === 0 && calls.length === 0, 'all context rejections must happen before reserve and network');
});

Deno.test('AI gateway keeps ambiguous dispatched timeout reserved and does not fallback', async () => {
  const calls: Array<[string, Record<string, unknown>]> = [];
  let providerCalls = 0;
  const provider = async () => {
    providerCalls++;
    throw Object.assign(new Error('timeout'), { code: 'timeout', retryable: false, dispatched: true });
  };
  let error: any;
  try {
    await executeAiRequest(createContext(successfulRpc(calls)), { instructions: 'i', input: 'x', maxOutputTokens: 200 }, undefined, provider);
  } catch (caught) {
    error = caught;
  }
  assert(error?.code === 'timeout' && providerCalls === 1, 'ambiguous timeout must not fallback');
  assert(calls.filter(([name]) => name === 'reserve_ai_budget').length === 1, 'ambiguous call must retain its reservation');
  assert(!calls.some(([name]) => name === 'finalize_ai_usage'), 'ambiguous call must not release reserved dollars or tokens');
});

Deno.test('AI gateway settles definite pre-inference rejection at zero and may use authorized fallback', async () => {
  const calls: Array<[string, Record<string, unknown>]> = [];
  let providerCalls = 0;
  const provider = async () => {
    providerCalls++;
    if (providerCalls === 1) {
      throw new AiProviderError('rate limited', 'rate_limited', 429, true, true, undefined, true);
    }
    return { content: '{}', providerRequestId: 'req', tokensInput: 2, tokensOutput: 1, tokensCached: 0, tokensReasoning: 0 };
  };
  const result = await executeAiRequest(createContext(successfulRpc(calls)), { instructions: 'i', input: 'x', maxOutputTokens: 200 }, undefined, provider);
  const settlements = calls.filter(([name]) => name === 'finalize_ai_usage');
  assert(result.model.id === 'fallback' && providerCalls === 2, 'definite rate limit may use the authorized fallback');
  assert(settlements[0][1].p_status === 'rate_limited', 'definite rejection status must remain observable');
  assert(settlements[0][1].p_actual_cost_usd_micros === 0 && settlements[0][1].p_input_tokens === 0, 'pre-inference rejection must settle zero');
});

Deno.test('AI gateway keeps a successful response without usage telemetry reserved', async () => {
  const calls: Array<[string, Record<string, unknown>]> = [];
  let providerCalls = 0;
  const provider = async () => {
    providerCalls++;
    return { content: '{}', providerRequestId: 'req', tokensInput: 0, tokensOutput: 0, tokensCached: 0, tokensReasoning: 0, usageReported: false };
  };
  let error: any;
  try {
    await executeAiRequest(createContext(successfulRpc(calls)), { instructions: 'i', input: 'x', maxOutputTokens: 200 }, undefined, provider);
  } catch (caught) {
    error = caught;
  }
  assert(error?.code === 'provider_usage_missing' && providerCalls === 1, 'missing usage must fail closed without fallback');
  assert(!calls.some(([name]) => name === 'finalize_ai_usage'), 'missing usage must keep the original reservation for audited reconciliation');
});

Deno.test('AI gateway stops fallback when usage settlement fails after dispatch', async () => {
  const calls: Array<[string, Record<string, unknown>]> = [];
  let providerCalls = 0;
  const rpc = async (name: string, args: Record<string, unknown>) => {
    calls.push([name, args]);
    if (name === 'reserve_ai_budget') {
      return { data: { allowed: true, reservation_id: 'r1', status: 'reserved', idempotent: false }, error: null };
    }
    if (name === 'finalize_ai_usage') return { data: null, error: { message: 'database unavailable' } };
    return { data: null, error: null };
  };
  const provider = async () => {
    providerCalls++;
    throw new AiProviderError('incomplete response', 'incomplete_response', undefined, true, true, {
      content: '', providerRequestId: 'req', tokensInput: 3, tokensOutput: 1, tokensCached: 0, tokensReasoning: 0,
    });
  };
  let error: any;
  try {
    await executeAiRequest(createContext(rpc), { instructions: 'i', input: 'x', maxOutputTokens: 200 }, undefined, provider);
  } catch (caught) {
    error = caught;
  }
  assert(error?.code === 'usage_settlement_failed', 'settlement failure must be explicit and fail closed');
  assert(providerCalls === 1, 'a second paid provider call must not start after settlement failure');
  assert(calls.filter(([name]) => name === 'reserve_ai_budget').length === 1, 'no fallback reservation expected');
});

Deno.test('OpenAI project quota exhaustion stops an otherwise authorized paid fallback', async () => {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const context = createContext(successfulRpc(calls));
  context.route.models = [models[0], { ...models[1], provider: 'openrouter' }];
  const originalFetch = globalThis.fetch;
  const previousKey = Deno.env.get('OPENAI_API_KEY');
  Deno.env.set('OPENAI_API_KEY', 'unit-test-only');
  let dispatches = 0;
  globalThis.fetch = async (input) => {
    dispatches++;
    assert(String(input) === 'https://api.openai.com/v1/responses', 'unexpected secondary provider');
    return Response.json({ error: { type: 'insufficient_quota', code: 'insufficient_quota', message: 'Unit test' } }, { status: 429 });
  };
  let caught: unknown;
  try {
    await executeAiRequest(context, { instructions: 'test', input: 'test', maxOutputTokens: 32 });
  } catch (error) {
    caught = error;
  } finally {
    globalThis.fetch = originalFetch;
    if (previousKey === undefined) Deno.env.delete('OPENAI_API_KEY');
    else Deno.env.set('OPENAI_API_KEY', previousKey);
  }
  assert(caught instanceof AiProviderError && caught.code === 'credit_balance_exhausted', 'expected a credit denial');
  assert(dispatches === 1 && calls.map(([name]) => name).join(',') === 'reserve_ai_budget,finalize_ai_usage', 'unexpected retry or fallback reservation');
  assert(calls[1][1].p_actual_cost_usd_micros === 0, 'a definite pre-inference rejection must settle at zero');
});

Deno.test('a policy changed after routing rejects admission without dispatch or fallback', async () => {
  let attempts = 0;
  let providerCalls = 0;
  const context = createContext(async () => {
    attempts++;
    return { data: null, error: { code: '42501', message: 'AI policy mismatch' } };
  });
  let code = '';
  try {
    await executeAiRequest(context, { instructions: 'i', input: 'x', maxOutputTokens: 200 }, undefined, async () => {
      providerCalls++;
      throw new Error('unexpected dispatch');
    });
  } catch (error) {
    if (error instanceof AiProviderError) code = error.code;
  }
  assert(code === 'ai_policy_changed' && attempts === 1 && providerCalls === 0, 'policy change must stop admission');
});
