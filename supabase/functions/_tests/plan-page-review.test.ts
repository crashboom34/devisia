import {
  planExcerpts,
  planReviewRequest,
  planReviewRoute,
  readPlanReview,
} from '../_shared/plan-page-review.ts';
import {
  PLAN_REMOTE_CONSENT_VERSION,
  planDocumentAdmission,
  readPlanRemoteConsent,
} from '../_shared/plan-document-ai.ts';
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
  metadata_source: 'https://developers.openai.com/models/gpt-6.2-sol',
  context_window_tokens: 400_000,
  max_output_tokens: 32_000,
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
  const review = readPlanReview(
    '{"observations":[{"excerpt":0,"label":"dimension"},{"excerpt":0,"label":"contradiction"}],"questions":[]}',
    1,
  );
  check(
    review.observations[0].excerpt === 0 &&
      review.observations[0].classification === 'to_verify' &&
      review.observations[1].classification === 'contradictory',
  );
});

Deno.test('remote document consent is versioned and the admission preview names its strict ceiling', () => {
  const consent = readPlanRemoteConsent({
    accepted: true,
    provider: 'openai',
    version: PLAN_REMOTE_CONSENT_VERSION,
  });
  check(consent.version === PLAN_REMOTE_CONSENT_VERSION);
  rejects(() => readPlanRemoteConsent(true));
  rejects(() =>
    readPlanRemoteConsent({
      accepted: true,
      provider: 'openai',
      version: 'obsolete',
    })
  );
  const preview = planDocumentAdmission({
    costCeilingUsdMicros: 40_000,
    estimatedCostUsdMicros: 32_000,
    transmission: 'selected_excerpts',
  });
  check(
    preview.remoteProcessing === true && preview.store === false &&
      preview.maxAbuseMonitoringDays === 30 &&
      preview.requiresConsentVersion === PLAN_REMOTE_CONSENT_VERSION &&
      preview.costCeilingUsdMicros === 40_000 &&
      preview.estimatedCostUsdMicros === 32_000,
  );
});

Deno.test('incompatible tiers, unverified prices, unknown capacity and fallback are refused', () => {
  check(planReviewRoute(route) === route);
  const starterRoute = { ...route, tier: 'starter' };
  check(planReviewRoute(starterRoute) === starterRoute);
  for (
    const candidate of [
      { ...route, policyId: undefined },
      { ...route, maxCostUsdMicros: null },
      { ...route, models: [model, model] },
      { ...route, models: [{ ...model, supports_structured_outputs: false }] },
      { ...route, models: [{ ...model, model_id: 'gpt-6.2-astra' }] },
      { ...route, models: [{ ...model, pricing_verified_at: null }] },
      { ...route, models: [{ ...model, metadata_source: null }] },
      { ...route, models: [{ ...model, max_output_tokens: null }] },
      { ...route, models: [{ ...model, context_window_tokens: 100 }] },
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
