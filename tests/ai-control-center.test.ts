import { describe, expect, it } from 'vitest';
import {
  AI_FEATURE_LABELS,
  createAiUsageCsv,
  estimateAiMargin,
  groupAiUsage,
  parseAiFailureDiagnostic,
  summarizeAiUsage,
  usdInputToMicros,
  usdMicrosToInput,
  type AiUsageEvent,
} from '../lib/ai-control-center';

const baseEvent: AiUsageEvent = {
  id: 'event-1',
  organization_id: 'org-1',
  user_id: 'user-1',
  tier_id: 'tier-1',
  feature_key: 'quote_generation',
  provider_key: 'openai',
  model_id: 'model-1',
  request_id: 'request-1',
  status: 'success',
  input_tokens: 100,
  output_tokens: 50,
  cached_input_tokens: 20,
  reasoning_tokens: 10,
  estimated_cost_usd_micros: 2500,
  actual_cost_usd_micros: 2400,
  latency_ms: 750,
  error_code: null,
  created_at: '2026-12-01T10:00:00.000Z',
};

describe('summarizeAiUsage', () => {
  it('distinguishes pre-call estimates from post-call token calculations', () => {
    const summary = summarizeAiUsage([
      baseEvent,
      {
        ...baseEvent,
        id: 'event-2',
        request_id: 'request-2',
        status: 'error',
        actual_cost_usd_micros: null,
        latency_ms: 250,
      },
    ]);

    expect(summary).toMatchObject({
      requests: 2,
      failures: 1,
      inputTokens: 200,
      estimatedCostUsdMicros: 5000,
      actualCostUsdMicros: 2400,
      actualCostCoverage: 0.5,
      averageLatencyMs: 500,
    });
  });
});

describe('createAiUsageCsv', () => {
  it('escapes spreadsheet formula prefixes and quotes', () => {
    const csv = createAiUsageCsv([{ ...baseEvent, error_code: '=HYPERLINK("bad")' }]);

    expect(csv).toContain('"\'=HYPERLINK(""bad"")"');
    expect(csv).toContain('"request-1"');
  });
});

describe('parseAiFailureDiagnostic', () => {
  it('extrait uniquement une référence et un code structurés', () => {
    expect(parseAiFailureDiagnostic({
      id: 'log-1',
      endpoint: 'generate-estimate',
      created_at: '2026-12-03T08:00:00Z',
      error_message: 'AIREF:4bf92f35-fd8f-4ca4-bbbe-9f130f3dadc0|ai_emergency_stop|internal detail',
    })).toMatchObject({
      correlationId: '4bf92f35-fd8f-4ca4-bbbe-9f130f3dadc0',
      code: 'ai_emergency_stop',
    });
    expect(parseAiFailureDiagnostic({
      id: 'log-2', endpoint: 'generate-estimate', created_at: '', error_message: 'raw database detail',
    })).toBeNull();
  });
});

describe('groupAiUsage', () => {
  it('groups events without merging missing and named dimensions', () => {
    const rows = groupAiUsage([
      baseEvent,
      { ...baseEvent, id: 'event-2', request_id: 'request-2', organization_id: null },
    ], (event) => event.organization_id);

    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'org-1', requests: 1 }),
      expect.objectContaining({ key: 'Non renseigné', requests: 1 }),
    ]));
  });
});

describe('USD micros conversion', () => {
  it('round-trips decimal USD values', () => {
    expect(usdInputToMicros('30')).toBe(30_000_000);
    expect(usdInputToMicros('0,015')).toBe(15_000);
    expect(usdInputToMicros('-1')).toBeNull();
    expect(usdMicrosToInput(15_000)).toBe('0.015');
  });
});

describe('estimateAiMargin', () => {
  it('converts calculated USD cost with a dated manual rate', () => {
    expect(estimateAiMargin({
      revenueEur: 100,
      apiCostUsdMicros: 10_000_000,
      usdPerEur: 2,
      fxDate: '2026-12-01',
    })).toEqual({ apiCostEur: 5, marginEur: 95, marginPercent: 95 });
  });

  it('stays unavailable without a valid dated FX input', () => {
    expect(estimateAiMargin({ revenueEur: 100, apiCostUsdMicros: 10, usdPerEur: null, fxDate: '' })).toBeNull();
    expect(estimateAiMargin({ revenueEur: 100, apiCostUsdMicros: 10, usdPerEur: 0, fxDate: '2026-12-01' })).toBeNull();
  });

  it('guards the percentage when revenue is zero', () => {
    expect(estimateAiMargin({
      revenueEur: 0,
      apiCostUsdMicros: 1_000_000,
      usdPerEur: 1,
      fxDate: '2026-12-01',
    })).toEqual({ apiCostEur: 1, marginEur: -1, marginPercent: null });
  });
});

describe('identifiants de fonctionnalités métier', () => {
  it('propose la clé réellement utilisée par le classement BTP', () => {
    expect(AI_FEATURE_LABELS.classification).toBe('Classification des travaux');
  });
});
