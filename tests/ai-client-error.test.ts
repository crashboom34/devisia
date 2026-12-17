import { describe, expect, it } from 'vitest';
import {
  areSubmittedAnswersPersisted,
  aiErrorFromResponse,
  beginAiOperation,
  connectionAiError,
  endAiOperation,
  isValidAiOperationResult,
  parseAiRegenerationResult,
  shouldRetainAiRequestId,
} from '../lib/ai-client';

describe('AI client errors', () => {
  it('préserve une référence de corrélation sûre et l’action utile', () => {
    const error = aiErrorFromResponse(503, {
      code: 'ai_emergency_stop',
      error: 'Le service IA est temporairement suspendu. Vos données sont conservées.',
      correlationId: '4bf92f35-fd8f-4ca4-bbbe-9f130f3dadc0',
    });

    expect(error).toMatchObject({
      code: 'ai_emergency_stop',
      retryable: true,
      correlationId: '4bf92f35-fd8f-4ca4-bbbe-9f130f3dadc0',
    });
    expect(error.message).toContain('Réessayez après sa réouverture');
  });

  it('masque les codes et références non reconnus', () => {
    const error = aiErrorFromResponse(500, {
      code: 'private_database_error',
      error: 'relation private.secret does not exist',
      correlationId: '<script>',
    });

    expect(error.code).toBe('ai_unavailable');
    expect(error.correlationId).toBeUndefined();
    expect(error.message).not.toContain('private.secret');
  });

  it('rend une coupure réseau actionnable', () => {
    expect(connectionAiError()).toMatchObject({ code: 'ai_connection_failed', retryable: true });
  });

  it('ne transforme pas un HTTP 429 inconnu en quota de devis', () => {
    expect(aiErrorFromResponse(429, {})).toMatchObject({ code: 'ai_limit_reached' });
  });

  it('demande une reconnexion après une réponse 401', () => {
    expect(aiErrorFromResponse(401, {})).toMatchObject({ code: 'ai_auth_required', retryable: false });
  });

  it('distingue un conflit de version d’une demande identique', () => {
    expect(aiErrorFromResponse(409, { error: 'Le dossier a changé. Actualisez-le.' }))
      .toMatchObject({ code: 'stale_data', retryable: false });
    expect(aiErrorFromResponse(409, { code: 'duplicate_request' }))
      .toMatchObject({ code: 'duplicate_request', retryable: true });
  });

  it('conserve la clé uniquement quand une nouvelle tentative peut être ambiguë', () => {
    expect(shouldRetainAiRequestId(connectionAiError())).toBe(true);
    expect(shouldRetainAiRequestId(aiErrorFromResponse(409, { code: 'duplicate_request' }))).toBe(true);
    expect(shouldRetainAiRequestId(aiErrorFromResponse(503, {}))).toBe(true);
    expect(shouldRetainAiRequestId(aiErrorFromResponse(429, { code: 'ai_budget_reached' }))).toBe(false);
    expect(shouldRetainAiRequestId(new Error('avant envoi'))).toBe(false);
  });

  it('distingue sortie incomplète, refus et configuration et renouvelle la clé après règlement', () => {
    const incomplete = aiErrorFromResponse(502, { code: 'ai_incomplete_response' });
    expect(incomplete).toMatchObject({ code: 'ai_incomplete_response', retryable: true });
    expect(shouldRetainAiRequestId(incomplete)).toBe(false);
    expect(aiErrorFromResponse(422, { code: 'ai_refused' }))
      .toMatchObject({ code: 'ai_refused', retryable: false });
    expect(aiErrorFromResponse(503, { code: 'ai_configuration_error' }))
      .toMatchObject({ code: 'ai_configuration_error', retryable: false });
  });

  it.each([
    ['invalid_answer', 'incomplete_data'],
    ['monthly_limit_unavailable', 'ai_control_unavailable'],
    ['request_budget_exceeded', 'ai_limit_reached'],
    ['timeout', 'ai_unavailable'],
  ] as const)('préserve la compatibilité du code historique %s', (code, expected) => {
    expect(aiErrorFromResponse(500, { code })).toMatchObject({ code: expected });
  });

  it('refuse une réponse 2xx de régénération sans résultat persistant valide', () => {
    expect(parseAiRegenerationResult({})).toBeNull();
    expect(parseAiRegenerationResult({ newEstimateId: 'estimate-1', newTotal: 'NaN' })).toBeNull();
    expect(parseAiRegenerationResult({ newEstimateId: 'estimate-1', newTotal: null })).toBeNull();
    expect(parseAiRegenerationResult({ newEstimateId: 'estimate-1', newTotal: false })).toBeNull();
    expect(parseAiRegenerationResult({ newEstimateId: 'estimate-1', newTotal: '1250.5' })).toBeNull();
    expect(parseAiRegenerationResult({ newEstimateId: 'estimate-1', newTotal: 1250.5 }))
      .toEqual({ newEstimateId: 'estimate-1', newTotal: 1250.5 });
  });

  it.each(['refine-project', 'generate-estimate'])('bloque deux clics immédiats pour %s', (operation) => {
    const inFlight = new Set<string>();
    expect(beginAiOperation(inFlight, operation)).toBe(true);
    expect(beginAiOperation(inFlight, operation)).toBe(false);
    endAiOperation(inFlight, operation);
    expect(beginAiOperation(inFlight, operation)).toBe(true);
  });

  it('ne confirme un brouillon que si toutes les réponses soumises ont été persistées', () => {
    const anotherTab = {
      version: 3,
      questions: [{ id: 'toiture', status: 'ANSWERED', answer: 'Tuiles' }],
    };
    expect(areSubmittedAnswersPersisted(anotherTab, [])).toBe(false);
    expect(areSubmittedAnswersPersisted(anotherTab, [{ id: 'acces', value: 'Échafaudage' }])).toBe(false);
    expect(areSubmittedAnswersPersisted(anotherTab, [{ id: 'toiture', value: 'Ardoises' }])).toBe(false);
    expect(areSubmittedAnswersPersisted({
      ...anotherTab,
      questions: [
        ...anotherTab.questions,
        { id: 'acces', status: 'ANSWERED', answer: 'Échafaudage' },
      ],
    }, [
      { id: 'toiture', value: 'Tuiles' },
      { id: 'acces', value: 'Échafaudage' },
    ])).toBe(true);
  });

  it('refuse les 2xx vides ou incohérents pour affinage et génération', () => {
    const projectId = 'c65c5caf-fc63-4c64-b9a4-93dc997528ad';
    expect(isValidAiOperationResult('refine-project', {}, { projectId, expectedVersion: 2 })).toBe(false);
    expect(isValidAiOperationResult('refine-project', {
      refinement: { project_id: projectId, version: 3, facts: [], questions: [] },
    }, { projectId, expectedVersion: 2 })).toBe(true);
    expect(isValidAiOperationResult('refine-project', {
      refinement: { project_id: projectId, version: 4, facts: [], questions: [] },
    }, { projectId, expectedVersion: 2, answers: [{ id: 'q', value: 'r' }] })).toBe(true);
    expect(isValidAiOperationResult('refine-project', {
      refinement: { project_id: projectId, version: 5, facts: [], questions: [] },
    }, { projectId, expectedVersion: 2, answers: [{ id: 'q', value: 'r' }] })).toBe(false);

    expect(isValidAiOperationResult('generate-estimate', {}, { projectId, refinementVersion: 3 })).toBe(false);
    expect(isValidAiOperationResult('generate-estimate', {
      success: true,
      estimate: {
        id: 'f4ce888d-0c84-43bb-8437-264c125372ed',
        project_id: projectId,
        estimate_data: { refinement_version: 3 },
      },
    }, { projectId, refinementVersion: 3 })).toBe(true);
    expect(isValidAiOperationResult('generate-estimate', {
      success: true,
      estimate: {
        id: 'f4ce888d-0c84-43bb-8437-264c125372ed',
        project_id: projectId,
        estimate_data: { refinement_version: 2 },
      },
    }, { projectId, refinementVersion: 3 })).toBe(false);
  });
});
