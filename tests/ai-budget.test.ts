import { describe, expect, it } from 'vitest';
import { calculateAiCostMicros, estimateAiRequest, hasUsableAiPricing } from '../supabase/functions/_shared/ai-budget';

describe('AI budget calculations', () => {
  const model = {
    input_cost_usd_per_million: 2,
    cached_input_cost_usd_per_million: 0.5,
    output_cost_usd_per_million: 10,
    context_window_tokens: 10_000,
  };

  it('calcule les micro-dollars depuis les tokens réels et le cache', () => {
    expect(calculateAiCostMicros(model, {
      tokensInput: 1_000, tokensCached: 400, tokensOutput: 200,
    })).toBe(3_400);
  });

  it('réserve une borne UTF-8 incluant le payload et la prime cache maximale', () => {
    const payload = JSON.stringify({ instructions: 'é', input: 'chantier', schema: { type: 'object' } });
    const estimate = estimateAiRequest(model, payload, 100);
    expect(estimate.estimatedInputTokens).toBe(new TextEncoder().encode(payload).byteLength + 1024);
    expect(estimate.estimatedCostUsdMicros).toBeGreaterThan(calculateAiCostMicros(model, {
      tokensInput: estimate.estimatedInputTokens, tokensOutput: 100,
    }));
  });

  it('refuse les payloads qui dépassent le contexte court', () => {
    expect(() => estimateAiRequest({ ...model, context_window_tokens: 50 }, 'x'.repeat(60), 10))
      .toThrow('Contexte IA trop volumineux');
  });

  it('refuse un prix OpenAI non vérifié et distingue les modèles OpenRouter gratuits', () => {
    expect(hasUsableAiPricing({ ...model, provider: 'openai', model_id: 'gpt-test' })).toBe(false);
    expect(hasUsableAiPricing({ ...model, provider: 'openai', model_id: 'gpt-test', pricing_verified_at: '2026-12-01', metadata_source: 'https://openai.com' })).toBe(true);
    expect(hasUsableAiPricing({ provider: 'openrouter', model_id: 'vendor/model:free', cost_per_1k_tokens_input: 0, cost_per_1k_tokens_output: 0 })).toBe(true);
    expect(hasUsableAiPricing({ provider: 'openrouter', model_id: 'vendor/unknown', cost_per_1k_tokens_input: 0, cost_per_1k_tokens_output: 0 })).toBe(false);
  });
});
