import { describe, expect, it } from 'vitest';
import { toSafeGenerateEstimateError } from '../supabase/functions/_shared/generate-estimate-error';

describe('generate-estimate public errors', () => {
  it('retourne une erreur stable quand aucun modèle ne peut accepter le contexte', () => {
    expect(toSafeGenerateEstimateError(Object.assign(new Error('internal size detail'), { code: 'context_window_exceeded' }))).toEqual({
      status: 400,
      publicMessage: 'Le contenu à analyser est trop volumineux.',
      logMessage: 'AI context window exceeded',
    });
  });

  it('conserve les erreurs utilisateur actionnables', () => {
    expect(toSafeGenerateEstimateError(new Error('Limite mensuelle atteinte (10/10 devis).'))).toEqual({
      status: 429,
      publicMessage: 'Limite mensuelle atteinte (10/10 devis).',
      logMessage: 'Monthly estimate limit reached',
    });
  });

  it('masque les détails internes de base de données', () => {
    const result = toSafeGenerateEstimateError(new Error('Failed to save estimate: relation private.secret does not exist'));

    expect(result).toEqual({
      status: 500,
      publicMessage: 'Génération momentanément indisponible.',
      logMessage: 'Internal generate-estimate error',
    });
    expect(JSON.stringify(result)).not.toContain('private.secret');
  });

  it('rend explicite une route commerciale sans modèle disponible', () => {
    expect(toSafeGenerateEstimateError(
      new Error('Les modèles IA de la politique pro-sol sont indisponibles'),
    )).toMatchObject({
      status: 503,
      publicMessage: 'Service IA momentanément indisponible.',
      publicCode: 'ai_unavailable',
    });
  });

  it('rend explicites les refus d’admission apparus entre routage et réservation', () => {
    expect(toSafeGenerateEstimateError(
      Object.assign(new Error('internal entitlement detail'), { code: 'ai_model_not_entitled' }),
    )).toMatchObject({ status: 403, publicCode: 'ai_not_entitled' });
    expect(toSafeGenerateEstimateError(
      Object.assign(new Error('internal availability detail'), { code: 'ai_model_unavailable' }),
    )).toMatchObject({ status: 503, publicCode: 'ai_unavailable' });
  });
});
