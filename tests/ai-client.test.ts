import { describe, expect, it } from 'vitest';
import { aiRequestPreference, parseAiClientSettings, remainingQuota } from '../lib/ai-client';

describe('AI client settings', () => {
  it('keeps only server-authorized modes and models', () => {
    expect(parseAiClientSettings({
      allowed_modes: ['economic', 'manual', 'unknown'],
      allow_manual_model: true,
      show_model_names: true,
      allowed_models: [{ id: 'model-a', display_name: 'GPT autorisé' }, { display_name: 'invalide' }],
      preferred_mode: 'manual',
      preferred_profile: 'balanced',
      preferred_model_id: 'model-a',
      monthly_request_limit: 100,
      monthly_request_used: 24,
    })).toMatchObject({
      allowedModes: ['automatic', 'economic', 'manual'],
      selectedMode: 'manual',
      selectedProfile: 'balanced',
      selectedModelId: 'model-a',
      requestLimit: 100,
      requestsUsed: 24,
    });
  });

  it('falls back to automatic and removes manual mode without an allowed model', () => {
    const settings = parseAiClientSettings({
      allowed_modes: ['manual', 'performance'],
      allow_manual_model: true,
      allowed_models: [],
      preferred_mode: 'manual',
    });
    expect(settings.allowedModes).toEqual(['automatic', 'performance']);
    expect(settings.selectedMode).toBe('automatic');
    expect(settings.allowManualModel).toBe(false);
  });

  it('only sends an explicit model in manual mode', () => {
    expect(aiRequestPreference('performance', 'model-a')).toEqual({ aiMode: 'performance' });
    expect(aiRequestPreference('automatic', undefined, 'balanced')).toEqual({ routingProfile: 'balanced' });
    expect(aiRequestPreference('manual', 'model-a')).toEqual({ aiMode: 'manual', requestedModelId: 'model-a' });
    expect(remainingQuota(10, 14)).toBe(0);
  });

  it('keeps null quotas unlimited instead of turning them into zero', () => {
    const settings = parseAiClientSettings({
      allowed_modes: ['automatic'],
      allow_manual_model: false,
      allowed_models: [],
      monthly_request_limit: null,
      monthly_token_limit: null,
    });
    expect(settings.requestLimit).toBeUndefined();
    expect(settings.tokenLimit).toBeUndefined();
  });
});
