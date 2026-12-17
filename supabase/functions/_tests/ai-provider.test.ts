import { callAiProvider } from '../_shared/ai-provider.ts';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const model = {
  id: 'model', provider: 'openai', model_id: 'gpt-test', display_name: 'GPT Test',
  reasoning_efforts: ['low'], max_output_tokens: 500,
};

Deno.test('OpenAI adapter sends Responses API server contract and parses usage', async () => {
  const originalFetch = globalThis.fetch;
  const captured: Array<{ url: string; headers: Headers; body: Record<string, any> }> = [];
  Deno.env.set('OPENAI_API_KEY', 'unit-test-secret');
  Deno.env.set('OPENAI_PROJECT_ID', 'proj_test');
  globalThis.fetch = async (input, init) => {
    captured.push({
      url: String(input), headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body || '{}')),
    });
    return new Response(JSON.stringify({
      id: 'resp_test', object: 'response', created_at: 1, status: 'completed', model: 'gpt-test',
      output: [{ id: 'msg_test', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: '{"ok":true}', annotations: [], logprobs: [] }] }],
      usage: { input_tokens: 12, output_tokens: 4, total_tokens: 16, input_tokens_details: { cached_tokens: 2 }, output_tokens_details: { reasoning_tokens: 1 } },
      error: null, incomplete_details: null, instructions: null, parallel_tool_calls: true, tools: [],
    }), { status: 200, headers: { 'Content-Type': 'application/json', 'x-request-id': 'req_test' } });
  };
  try {
    const result = await callAiProvider(model, {
      instructions: 'system', input: 'payload', maxOutputTokens: 200, reasoningEffort: 'high',
      responseFormat: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean' } }, required: ['ok'] } } },
    });
    const request = captured[0];
    assert(request?.url === 'https://api.openai.com/v1/responses', 'official Responses endpoint expected');
    assert(request.headers.get('authorization') === 'Bearer unit-test-secret', 'server key header expected');
    assert(request.headers.get('openai-project') === 'proj_test', 'project header expected');
    assert(request.body.store === false && request.body.service_tier === 'default', 'privacy and standard tier settings expected');
    assert(request.body.reasoning?.effort === 'low', 'reasoning effort must be bounded by model metadata');
    assert(result.content === '{"ok":true}' && result.tokensCached === 2 && result.tokensReasoning === 1, 'usage must be parsed');
  } finally {
    globalThis.fetch = originalFetch;
    Deno.env.delete('OPENAI_API_KEY');
    Deno.env.delete('OPENAI_PROJECT_ID');
  }
});

Deno.test('OpenAI adapter redacts provider error bodies and secrets', async () => {
  const originalFetch = globalThis.fetch;
  Deno.env.set('OPENAI_API_KEY', 'never-leak-this-secret');
  globalThis.fetch = async () => new Response(JSON.stringify({
    error: { message: 'never-leak-this-secret internal detail', type: 'invalid_request_error', code: 'invalid_api_key' },
  }), { status: 401, headers: { 'Content-Type': 'application/json' } });
  let message = '';
  try {
    await callAiProvider(model, { instructions: 'i', input: 'x', maxOutputTokens: 10 });
  } catch (error) {
    message = error instanceof Error ? `${error.name}:${error.message}:${(error as any).code}` : String(error);
  } finally {
    globalThis.fetch = originalFetch;
    Deno.env.delete('OPENAI_API_KEY');
  }
  assert(message.includes('authentication_error'), 'sanitized authentication code expected');
  assert(!message.includes('never-leak-this-secret') && !message.includes('internal detail'), 'secret provider body must be redacted');
});

Deno.test('OpenAI adapter keeps HTTP 408 ambiguous for reservation reconciliation', async () => {
  const originalFetch = globalThis.fetch;
  Deno.env.set('OPENAI_API_KEY', 'unit-test-secret');
  globalThis.fetch = async () => new Response(JSON.stringify({
    error: { message: 'request timeout', type: 'timeout', code: 'request_timeout' },
  }), { status: 408, headers: { 'Content-Type': 'application/json' } });
  let error: any;
  try {
    await callAiProvider(model, { instructions: 'i', input: 'x', maxOutputTokens: 10 });
  } catch (caught) {
    error = caught;
  } finally {
    globalThis.fetch = originalFetch;
    Deno.env.delete('OPENAI_API_KEY');
  }
  assert(error?.status === 408 && error?.dispatched === true, 'HTTP 408 must remain a dispatched provider failure');
  assert(error?.definiteRejection === false, 'HTTP 408 may hide interrupted inference and must retain the reservation');
});

Deno.test('OpenAI adapter rejects a known model whose minimum reasoning exceeds authorization', async () => {
  const originalFetch = globalThis.fetch;
  const bodies: Array<Record<string, any>> = [];
  Deno.env.set('OPENAI_API_KEY', 'unit-test-secret');
  globalThis.fetch = async (_input, init) => {
    bodies.push(JSON.parse(String(init?.body || '{}')));
    return new Response(JSON.stringify({
      id: 'resp_test', object: 'response', created_at: 1, status: 'completed', model: 'gpt-test',
      output: [{ id: 'msg_test', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: '{}', annotations: [], logprobs: [] }] }],
      usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 }, error: null, incomplete_details: null,
      instructions: null, parallel_tool_calls: true, tools: [],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  let error: any;
  try {
    await callAiProvider({ ...model, reasoning_efforts: ['high'] }, {
      instructions: 'i', input: 'x', maxOutputTokens: 10, reasoningEffort: 'low',
    });
  } catch (caught) {
    error = caught;
  } finally {
    globalThis.fetch = originalFetch;
    Deno.env.delete('OPENAI_API_KEY');
  }
  assert(error?.code === 'reasoning_effort_unsupported', 'known incompatible reasoning metadata must fail closed');
  assert(bodies.length === 0, 'incompatible reasoning must be rejected before provider dispatch');
});

for (const [reason, expectedCode, retryable] of [
  ['max_output_tokens', 'incomplete_response', true],
  ['content_filter', 'provider_refusal', false],
] as const) {
  Deno.test(`OpenAI adapter classifies incomplete reason ${reason}`, async () => {
    const originalFetch = globalThis.fetch;
    Deno.env.set('OPENAI_API_KEY', 'unit-test-secret');
    globalThis.fetch = async () => new Response(JSON.stringify({
      id: `resp_${reason}`,
      object: 'response',
      created_at: 1,
      status: 'incomplete',
      model: 'gpt-test',
      output: [],
      output_text: '',
      incomplete_details: { reason },
      usage: {
        input_tokens: 1_609,
        output_tokens: 1_600,
        total_tokens: 3_209,
        input_tokens_details: { cached_tokens: 0 },
        output_tokens_details: { reasoning_tokens: 1_217 },
      },
      error: null,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    let error: any;
    try {
      await callAiProvider(model, { instructions: 'i', input: 'x', maxOutputTokens: 1_600 });
    } catch (caught) {
      error = caught;
    } finally {
      globalThis.fetch = originalFetch;
      Deno.env.delete('OPENAI_API_KEY');
    }
    assert(error?.code === expectedCode, `expected ${expectedCode}`);
    assert(error?.retryable === retryable, 'unexpected retry classification');
    assert(error?.usage?.tokensReasoning === 1_217, 'billed reasoning usage must remain attached');
  });
}
