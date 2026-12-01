import { describe, expect, it } from 'vitest';
import { aiAttemptDurationMs, classifyAiUsageStatus, resolveAiRequestId, safeAiErrorMessage, shouldFallbackAiProvider } from '../supabase/functions/_shared/ai-usage';

describe('AI usage observability', () => {
  it('classe les succès, limites et timeouts sans dépendre du corps fournisseur', () => {
    expect(classifyAiUsageStatus(200)).toBe('success');
    expect(classifyAiUsageStatus(429)).toBe('rate_limited');
    expect(classifyAiUsageStatus(500)).toBe('error');
    expect(classifyAiUsageStatus(undefined, true)).toBe('timeout');
  });

  it('ne replie pas une authentification, un crédit épuisé ou un réseau ambigu', () => {
    expect(shouldFallbackAiProvider(401, 'authentication_error')).toBe(false);
    expect(shouldFallbackAiProvider(429, 'credit_balance_exhausted')).toBe(false);
    expect(shouldFallbackAiProvider(undefined, 'network_error')).toBe(false);
    expect(shouldFallbackAiProvider(404, 'model_unavailable')).toBe(true);
    expect(shouldFallbackAiProvider(429, 'rate_limited')).toBe(true);
  });

  it('borne la clé de rejeu à un UUID canonique', () => {
    expect(resolveAiRequestId('A0EBC0E7-47EA-4D7B-8BFE-F99782E760B4'))
      .toBe('a0ebc0e7-47ea-4d7b-8bfe-f99782e760b4');
    expect(() => resolveAiRequestId('not-a-uuid')).toThrow('invalide');
    expect(() => resolveAiRequestId('x'.repeat(200))).toThrow('invalide');
  });

  it('produit une durée non négative et un message sans donnée sensible', () => {
    expect(aiAttemptDurationMs(100, 145)).toBe(45);
    expect(aiAttemptDurationMs(145, 100)).toBe(0);
    expect(safeAiErrorMessage('error', 502)).toBe('AI provider returned HTTP 502');
    expect(safeAiErrorMessage('success')).toBeNull();
  });
});
