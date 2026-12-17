import { describe, expect, it } from 'vitest';
import { toSafeRefinementError } from '../supabase/functions/_shared/refinement-error';

describe('refine-project public errors', () => {
  it.each([
    ['AI_EMERGENCY_STOP', 503, 'ai_emergency_stop'],
    ['AI_MONTHLY_BUDGET', 429, 'ai_budget_reached'],
    ['AI_PLAN_REQUEST_QUOTA', 429, 'ai_quota_reached'],
    ['AI_RATE_LIMIT', 429, 'ai_limit_reached'],
    ['CREDIT_BALANCE_EXHAUSTED', 429, 'ai_limit_reached'],
    ['AI_GLOBAL_BUDGET_NOT_CONFIGURED', 503, 'ai_control_unavailable'],
    ['DUPLICATE_REQUEST', 409, 'duplicate_request'],
    ['AI_BUDGET_RPC_ERROR', 503, 'ai_control_unavailable'],
  ] as const)('normalise le code %s', (code, status, publicCode) => {
    expect(toSafeRefinementError(Object.assign(new Error('detail interne'), { code })))
      .toMatchObject({ status, publicCode });
  });

  it('signale un échec de persistance sans exposer le détail SQL', () => {
    const result = toSafeRefinementError(new Error('duplicate key value violates private index'));
    expect(result).toMatchObject({ status: 503, publicCode: 'persistence_failed' });
    expect(JSON.stringify(result)).not.toContain('private');
  });

  it.each([
    ['INCOMPLETE_RESPONSE', 502, 'ai_incomplete_response'],
    ['INVALID_OUTPUT', 502, 'ai_incomplete_response'],
    ['PROVIDER_REFUSAL', 422, 'ai_refused'],
    ['PROVIDER_NOT_CONFIGURED', 503, 'ai_configuration_error'],
    ['MODEL_INVALID', 503, 'ai_configuration_error'],
  ] as const)('distingue la panne affinage %s', (code, status, publicCode) => {
    expect(toSafeRefinementError(Object.assign(new Error('detail fournisseur'), { code })))
      .toMatchObject({ status, publicCode });
  });
});
