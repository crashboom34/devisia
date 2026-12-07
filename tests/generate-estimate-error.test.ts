import { describe, expect, it } from 'vitest';
import { toSafeGenerateEstimateError } from '../supabase/functions/_shared/generate-estimate-error';

describe('generate-estimate public errors', () => {
  it('explique explicitement l’arrêt d’urgence sans exposer de détail interne', () => {
    expect(toSafeGenerateEstimateError(
      Object.assign(new Error('Budget IA indisponible'), { code: 'AI_EMERGENCY_STOP' }),
    )).toEqual({
      status: 503,
      publicMessage: 'Le service IA est temporairement suspendu. Vos données sont conservées.',
      logMessage: 'AI emergency stop is active',
      publicCode: 'ai_emergency_stop',
    });
  });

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
      publicMessage: 'Limite mensuelle atteinte (10/10 devis). Vous pourrez réessayer au prochain renouvellement.',
      logMessage: 'Monthly estimate limit reached',
      publicCode: 'ai_quota_reached',
    });
  });

  it('masque les détails internes de base de données', () => {
    const result = toSafeGenerateEstimateError(new Error('Failed to save estimate: relation private.secret does not exist'));

    expect(result).toEqual({
      status: 503,
      publicMessage: 'Le résultat n’a pas pu être enregistré. Vos données sont conservées. Réessayez.',
      logMessage: 'Estimate persistence failed',
      publicCode: 'persistence_failed',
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

  it('refuse la génération lorsque le plan n’inclut pas la fonctionnalité', () => {
    expect(toSafeGenerateEstimateError(
      new Error('Fonctionnalité IA non autorisée par votre abonnement'),
    )).toMatchObject({ status: 403, publicCode: 'ai_not_entitled' });
  });

  it.each([
    ['AI_MONTHLY_BUDGET', 429, 'ai_budget_reached'],
    ['AI_PLAN_REQUEST_QUOTA', 429, 'ai_quota_reached'],
    ['AI_CONCURRENCY_LIMIT', 429, 'ai_limit_reached'],
    ['CREDIT_BALANCE_EXHAUSTED', 429, 'ai_limit_reached'],
    ['AI_SETTINGS_NOT_CONFIGURED', 503, 'ai_control_unavailable'],
    ['DUPLICATE_REQUEST', 409, 'duplicate_request'],
    ['AI_BUDGET_RPC_ERROR', 503, 'ai_control_unavailable'],
  ] as const)('normalise le code budgétaire %s', (code, status, publicCode) => {
    expect(toSafeGenerateEstimateError(Object.assign(new Error('detail interne'), { code })))
      .toMatchObject({ status, publicCode });
  });

  it('distingue un échec de persistance du résultat', () => {
    expect(toSafeGenerateEstimateError(new Error('Failed to save estimate: private detail')))
      .toMatchObject({ status: 503, publicCode: 'persistence_failed' });
  });
});
