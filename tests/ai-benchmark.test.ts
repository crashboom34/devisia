import { describe, expect, it } from 'vitest';
import { cases, models, score, summarize } from '../scripts/ai-benchmark.mjs';

import { budgetPlan, measureUsage } from '../scripts/ai-benchmark-run.mjs';

describe('banc BTP hors ligne', () => {
  const { id, brief, ...expected } = cases[0];
  const observation = { model: models[0], caseId: id, status: 'success', output: expected };
  it('distingue douze mesures absentes des erreurs et des zéros mesurés', () => {
    const rows = score([]);
    expect(rows).toHaveLength(12);
    expect(summarize(rows)[0]).toMatchObject({ casesMeasured: 0, errorRate: null, businessPassRate: null });
    expect(score([{ ...observation, estimatedUsd: 0 }])[0]).toMatchObject({ estimatedUsd: 0, latencyMs: null });
  });
  it('borne la série et valorise uniquement la télémétrie fournie', () => {
    expect(budgetPlan().totalMaxUsd).toBeCloseTo(0.448362, 8);
    expect(measureUsage(models[0], { usageReported: false, tokensInput: 0 })).toEqual({});
    expect(measureUsage(models[0], { usageReported: true, tokensInput: 100, tokensCached: 10,
      tokensOutput: 10, tokensReasoning: 5 }).estimatedUsd).toBeCloseTo(0.0000141, 10);
  });
  it('note séparément le contrat et les faits métier', () => {
    expect(score([observation])[0]).toMatchObject({ exactFields: 5, businessPass: true });
    expect(score([{ ...observation, output: { ...expected, supply: 'entreprise' } }])[0])
      .toMatchObject({ schemaValid: true, exactFields: 4, businessPass: false });
    expect(score([{ ...observation, output: { ...expected, prixInvente: 100 } }])[0]).toMatchObject({ schemaValid: false });
  });
  it('compte les erreurs et refuse un double comptage', () => {
    expect(summarize(score([{ ...observation, status: 'error' }]))[0].errorRate).toBe(1);
    expect(() => score([observation, observation])).toThrow('double');
  });
});
