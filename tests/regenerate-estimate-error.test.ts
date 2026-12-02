import { describe, expect, it } from 'vitest';
import { mapDelegatedGenerationFailure } from '../supabase/functions/_shared/regenerate-estimate-error';

describe('regenerate-estimate delegated error mapping', () => {
  it.each([
    [503, 'ai_unavailable', 503, 'ai_unavailable'],
    [429, 'ai_limit_reached', 429, 'ai_limit_reached'],
    [403, 'ai_not_entitled', 403, 'ai_not_entitled'],
    [409, 'duplicate_request', 409, 'duplicate_request'],
  ] as const)('délègue %s/%s sans masquer le motif public', (status, code, expectedStatus, expectedCode) => {
    expect(mapDelegatedGenerationFailure(status, code)).toMatchObject({
      status: expectedStatus,
      code: expectedCode,
    });
  });
});
