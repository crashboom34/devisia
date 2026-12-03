import { describe, expect, it } from 'vitest';
import { mapDelegatedGenerationFailure } from '../supabase/functions/_shared/regenerate-estimate-error';

describe('regenerate-estimate delegated error mapping', () => {
  it.each([
    [503, 'ai_unavailable', 503, 'ai_unavailable'],
    [503, 'ai_emergency_stop', 503, 'ai_emergency_stop'],
    [429, 'ai_budget_reached', 429, 'ai_budget_reached'],
    [429, 'ai_quota_reached', 429, 'ai_quota_reached'],
    [429, 'ai_limit_reached', 429, 'ai_limit_reached'],
    [429, undefined, 429, 'ai_limit_reached'],
    [403, 'ai_not_entitled', 403, 'ai_not_entitled'],
    [409, 'duplicate_request', 409, 'duplicate_request'],
    [503, 'persistence_failed', 503, 'persistence_failed'],
    [400, 'incomplete_data', 400, 'incomplete_data'],
  ] as const)('délègue %s/%s sans masquer le motif public', (status, code, expectedStatus, expectedCode) => {
    expect(mapDelegatedGenerationFailure(status, code)).toMatchObject({
      status: expectedStatus,
      code: expectedCode,
    });
  });
});
