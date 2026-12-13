import { describe, expect, it } from 'vitest';
import {
  AI_FEATURE_LABELS,
  AI_ADMIN_HASH_TARGETS,
  createAiUsageCsv,
  estimateAiMargin,
  groupAiUsage,
  modelActivationBlockers,
  parseAiFailureDiagnostic,
  simulateModelPreparation,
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

describe('catalogue administrateur IA', () => {
  const readyModel = {
    model_id: 'gpt-test-ready',
    display_name: 'GPT Test Ready',
    availability: 'available',
    catalog_category: 'experimental' as const,
    input_cost_usd_per_million: 1,
    output_cost_usd_per_million: 5,
    pricing_verified_at: '2026-12-13T00:00:00Z',
    metadata_source: 'https://example.test/model',
    context_window_tokens: 128_000,
    max_output_tokens: 16_000,
    supports_structured_outputs: true,
    supports_tools: true,
    supports_vision: false,
    supports_audio: false,
    reasoning_efforts: ['medium'],
    last_discovered_at: '2026-12-13T00:00:00Z',
    provider_connection_status: 'connected',
  };

  it('simule une préparation sans activer ni modifier le modèle', () => {
    const snapshot = structuredClone(readyModel);
    const result = simulateModelPreparation(readyModel, {
      structuredOutputs: true,
      tools: true,
      vision: false,
      audio: false,
    });

    expect(result.ready).toBe(true);
    expect(result.blockers).toEqual([]);
    expect(readyModel).toEqual(snapshot);
  });

  it('refuse en simulation les archives, métadonnées incomplètes et capacités absentes', () => {
    const result = simulateModelPreparation({
      ...readyModel,
      catalog_category: 'archived',
      metadata_source: null,
    }, {
      structuredOutputs: true,
      tools: true,
      vision: true,
      audio: false,
    });

    expect(result.ready).toBe(false);
    expect(result.blockers).toEqual(expect.arrayContaining([
      expect.stringContaining('archivé'),
      expect.stringContaining('Tarifs'),
      expect.stringContaining('vision'),
    ]));
  });

  it('refuse l’activation tant que le classement ou l’attestation fournisseur manque', () => {
    expect(modelActivationBlockers(readyModel)).toContain('Classez le modèle comme opérationnel avant de l’activer.');
    expect(modelActivationBlockers({
      ...readyModel,
      catalog_category: 'operational',
      provider_connection_status: 'unknown',
    })).toContain('La disponibilité fournisseur n’est pas attestée par une synchronisation connectée.');
    expect(modelActivationBlockers({ ...readyModel, catalog_category: 'operational' })).toEqual([]);
  });

  it('ne prépare jamais GPT-6.3 Astra', () => {
    const result = simulateModelPreparation({
      ...readyModel,
      model_id: 'gpt-6.3-astra',
      display_name: 'GPT-6.3 Astra',
      catalog_category: 'operational',
    }, { structuredOutputs: true, tools: false, vision: false, audio: false });

    expect(result.ready).toBe(false);
    expect(result.blockers).toContain('GPT-6.3 Astra n’est pas autorisé dans ce candidat.');
  });

  it('expose les cinq fragments de navigation sans ajouter de route', () => {
    expect(AI_ADMIN_HASH_TARGETS).toEqual({
      abonnements: { tab: 'plans', sectionId: 'abonnements' },
      modeles: { tab: 'models', sectionId: 'modeles' },
      consommation: { tab: 'usage', sectionId: 'consommation' },
      budgets: { tab: 'budgets', sectionId: 'budgets' },
      securite: { tab: 'budgets', sectionId: 'securite' },
      parametres: { tab: 'modes', sectionId: 'parametres' },
    });
  });
});
