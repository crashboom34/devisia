import {
  planExcerpts,
  planReviewRequest,
  planReviewRoute,
  readPlanReview,
} from '../_shared/plan-page-review.ts';
import { executeAiRequest } from '../_shared/ai-gateway.ts';
import type { AiRoute } from '../_shared/ai-router.ts';

function check(value: unknown) {
  if (!value) throw new Error('assertion');
}
function rejects(fn: () => unknown) {
  try {
    fn();
  } catch {
    return;
  }
  throw new Error('refusal expected');
}
const model = {
  id: 'model',
  model_id: 'gpt-6.2-sol',
  provider: 'openai',
  supports_structured_outputs: true,
  input_cost_usd_per_million: 2,
  output_cost_usd_per_million: 10,
  pricing_verified_at: '2026-12-03',
  metadata_source: 'official',
};
const route: AiRoute = {
  tier: 'pro',
  tierId: 'tier',
  taskType: 'plan_page_review',
  complexity: 1,
  reasoningEffort: 'low',
  maxOutputTokens: 1000,
  models: [model],
  routingMode: 'automatic',
  policyId: 'policy',
  maxCostUsdMicros: 800000,
  requiredCapabilities: ['structured_outputs'],
};

Deno.test('only selected text and known labels are allowed, with no tool or file input', () => {
  const text = planExcerpts(['Longueur : 6 m']);
  const request = planReviewRequest(text, route);
  check(
    request.maxOutputTokens === 800 &&
      JSON.parse(request.input)[0].text === text[0],
  );
  rejects(() => planExcerpts([{ url: 'https://example.invalid' }]));
  rejects(() => planExcerpts(Array(33).fill('a')));
  rejects(() => planExcerpts(['a'.repeat(161)]));
  rejects(() =>
    readPlanReview(
      '{"observations":[{"excerpt":4,"label":"dimension"}],"questions":[]}',
      1,
    )
  );
  rejects(() =>
    readPlanReview(
      '{"observations":[{"excerpt":0,"label":"constructor"}],"questions":[]}',
      1,
    )
  );
  rejects(() => readPlanReview('{"observations":[],"questions":["buy"]}', 1));
  check(
    readPlanReview(
      '{"observations":[{"excerpt":0,"label":"dimension"}],"questions":[]}',
      1,
    ).observations[0].excerpt === 0,
  );
});

Deno.test('incompatible tiers, unqualified price caps, vision-only routes and fallback are refused', () => {
  check(planReviewRoute(route) === route);
  for (
    const candidate of [
      { ...route, tier: 'starter' },
      { ...route, policyId: undefined },
      { ...route, maxCostUsdMicros: null },
      { ...route, models: [model, model] },
      { ...route, models: [{ ...model, supports_structured_outputs: false }] },
      { ...route, models: [{ ...model, model_id: 'gpt-6.2-astra' }] },
    ]
  ) rejects(() => planReviewRoute(candidate));
});

Deno.test('documentary request reserves before provider, settles actuals and blocks duplicates or budget refusal', async () => {
  for (const mode of ['success', 'duplicate', 'budget']) {
    const trace: string[] = [];
    const supabase = {
      rpc: (name: string) => {
        trace.push(name);
        return Promise.resolve({
          error: null,
          data: name === 'reserve_ai_budget'
            ? (mode === 'budget'
              ? { allowed: false, code: 'AI_MONTHLY_BUDGET' }
              : {
                allowed: true,
                reservation_id: 'r',
                status: 'reserved',
                idempotent: mode === 'duplicate',
              })
            : true,
        });
      },
    };
    const context = {
      supabase,
      requestId: 'review123',
      organizationId: 'org',
      userId: 'actor',
      featureKey: 'plan_page_review',
      route,
    };
    try {
      await executeAiRequest(
        context,
        planReviewRequest(['6 m'], route),
        (c) => readPlanReview(c, 1),
        async () => {
          trace.push('mock');
          return {
            content: '{"observations":[],"questions":[]}',
            providerRequestId: 'mock',
            tokensInput: 5,
            tokensOutput: 8,
            tokensCached: 0,
            tokensReasoning: 0,
          };
        },
      );
      check(mode === 'success');
    } catch (error) {
      if (mode === 'success') throw error;
    }
    check(
      JSON.stringify(trace) === JSON.stringify(
        mode === 'success'
          ? ['reserve_ai_budget', 'mock', 'finalize_ai_usage']
          : ['reserve_ai_budget'],
      ),
    );
  }
});
