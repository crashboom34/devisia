import { describe, expect, it } from 'vitest';
import {
  activeModelsAllowedForTier,
  commercialReferenceFor,
  canSelectCommercialDefault,
  policyConfigurationWarnings,
  tierConfigurationWarnings,
} from '../lib/ai-commercial-policy';

const models = [
  { id: 'luna', model_id: 'gpt-6-luna', provider: 'openai', is_active: true, availability: 'available' },
  { id: 'terra', model_id: 'gpt-6.1-terra', provider: 'openai', is_active: true, availability: 'available' },
  { id: 'sol', model_id: 'gpt-6.2-sol', provider: 'openai', is_active: true, availability: 'available' },
  { id: 'astra', model_id: 'gpt-6.2-astra', provider: 'openai', is_active: true, availability: 'available' },
];

const tier = (name: string, defaultId: string, allowed: string[], premium: string | null = null) => ({
  id: name,
  name,
  ai_model_id: defaultId,
  ai_allowed_model_ids: allowed,
  ai_premium_model_id: premium,
  ai_allow_manual_model: false,
});

describe('commercial AI configuration warnings', () => {
  it('identifies only the three OpenAI references, including one in need of repair', () => {
    expect(models.map(commercialReferenceFor)).toEqual(['starter', 'business', 'pro', undefined]);
    expect(commercialReferenceFor({ ...models[0], is_active: false })).toBe('starter');
    expect(commercialReferenceFor({ ...models[2], provider: 'openrouter' })).toBeUndefined();
  });

  it('rejects stray entitlements and does not create Business/Sol rights', () => {
    expect(canSelectCommercialDefault('business', models[2])).toBe(false);
    expect(canSelectCommercialDefault('business', models[1])).toBe(true);
    expect(canSelectCommercialDefault('starter', { ...models[0], provider: 'openrouter' })).toBe(false);
    expect(activeModelsAllowedForTier(tier('starter', 'luna', ['luna', 'sol', 'astra']), models)).toEqual([models[0]]);
    expect(activeModelsAllowedForTier(tier('business', 'terra', ['terra']), models)).toEqual([models[1]]);
  });

  it('accepts the initial Luna, Terra and Sol subscription matrix', () => {
    expect(tierConfigurationWarnings(tier('starter', 'luna', ['luna']), models)).toEqual([]);
    expect(tierConfigurationWarnings(tier('business', 'terra', ['terra']), models)).toEqual([]);
    expect(tierConfigurationWarnings(tier('business', 'terra', ['terra', 'sol'], 'sol'), models)).toEqual([]);
    expect(tierConfigurationWarnings(tier('pro', 'sol', ['sol']), models)).toEqual([]);
  });

  it('warns about forbidden downgrade and fallback combinations', () => {
    expect(tierConfigurationWarnings(tier('business', 'terra', ['luna', 'terra']), models))
      .toContain('Business autorise initialement Terra, avec Sol comme seule extension compatible.');
    expect(policyConfigurationWarnings({
      tier_id: 'pro', primary_model_id: 'sol', fallback_model_id: 'terra', enabled: true,
    }, tier('pro', 'sol', ['sol']), models)).toEqual(expect.arrayContaining([
      'Le modèle de secours n’est pas autorisé par cet abonnement.',
      'Une règle Pro doit utiliser Sol exclusivement et sans secours.',
    ]));
  });

  it('warns when the Sol identifier belongs to another provider', () => {
    const aliases = models.map((model) => ({ ...model, provider: 'openrouter' }));
    expect(tierConfigurationWarnings(tier('pro', 'sol', ['sol']), aliases))
      .toContain('Pro doit utiliser Sol exclusivement, sans secours ni choix manuel.');
  });

  it('restricts policy selectors to active models explicitly authorized by the tier', () => {
    expect(activeModelsAllowedForTier(tier('business', 'terra', ['terra', 'sol']), models)
      .map((model) => model.model_id)).toEqual(['gpt-6.1-terra', 'gpt-6.2-sol']);
  });

  it('warns when every configured route would be unavailable', () => {
    const unavailable = models.map((model) => ({ ...model, is_active: false }));
    expect(tierConfigurationWarnings(tier('starter', 'luna', ['luna']), unavailable))
      .toContain('Un modèle configuré est inactif ou indisponible. Les demandes concernées seront refusées.');
    expect(tierConfigurationWarnings(tier('starter', '', []), models)).toEqual(expect.arrayContaining([
      'Aucun modèle par défaut n’est configuré.',
      'Aucun modèle n’est autorisé pour cet abonnement.',
    ]));
  });
});
