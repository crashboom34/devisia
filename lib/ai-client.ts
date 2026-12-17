export type AiRoutingMode = 'automatic' | 'economic' | 'performance' | 'manual';
export type AiRoutingProfile = 'automatic' | 'fast' | 'balanced' | 'advanced';

export interface AiClientModel {
  id: string;
  display_name?: string;
}

export interface AiClientSettings {
  allowedModes: AiRoutingMode[];
  allowManualModel: boolean;
  showModelNames: boolean;
  models: AiClientModel[];
  selectedMode: AiRoutingMode;
  selectedProfile: AiRoutingProfile;
  selectedModelId?: string;
  requestLimit?: number;
  requestsUsed: number;
  tokenLimit?: number;
  tokensUsed: number;
}

export interface AiRequestPreference {
  aiMode?: AiRoutingMode;
  routingProfile?: Exclude<AiRoutingProfile, 'automatic'>;
  requestedModelId?: string;
}

export type AiPublicErrorCode =
  | 'ai_emergency_stop'
  | 'ai_budget_reached'
  | 'ai_quota_reached'
  | 'ai_limit_reached'
  | 'ai_unavailable'
  | 'ai_control_unavailable'
  | 'ai_incomplete_response'
  | 'ai_refused'
  | 'ai_configuration_error'
  | 'ai_connection_failed'
  | 'ai_auth_required'
  | 'duplicate_request'
  | 'stale_data'
  | 'incomplete_data'
  | 'persistence_failed'
  | 'ai_not_entitled'
  | 'ai_failed';

export class AiClientError extends Error {
  constructor(
    message: string,
    public readonly code: AiPublicErrorCode,
    public readonly retryable: boolean,
    public readonly correlationId?: string,
  ) {
    super(correlationId ? `${message} Référence : ${correlationId}.` : message);
    this.name = 'AiClientError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const AI_ERROR_COPY: Record<AiPublicErrorCode, { message: string; retryable: boolean }> = {
  ai_emergency_stop: {
    message: 'Le service IA est temporairement suspendu. Vos données sont conservées. Réessayez après sa réouverture.',
    retryable: true,
  },
  ai_budget_reached: {
    message: 'La limite de consommation IA est atteinte. Consultez votre administrateur.',
    retryable: false,
  },
  ai_quota_reached: {
    message: 'Le nombre de devis autorisés est atteint. Réessayez après le renouvellement du quota.',
    retryable: false,
  },
  ai_limit_reached: {
    message: 'Une limite de consommation ou de fréquence IA est atteinte. Consultez votre administrateur ou réessayez plus tard.',
    retryable: false,
  },
  ai_unavailable: {
    message: 'Le service IA est momentanément indisponible. Vos données sont conservées. Réessayez dans quelques instants.',
    retryable: true,
  },
  ai_control_unavailable: {
    message: 'Le contrôle de consommation IA est momentanément indisponible. Réessayez plus tard.',
    retryable: true,
  },
  ai_incomplete_response: {
    message: 'La réponse IA est incomplète. Vos réponses sont conservées. Reprenez l’analyse ou chiffrez avec les informations disponibles.',
    retryable: true,
  },
  ai_refused: {
    message: 'Le fournisseur IA a refusé cette demande. Vos réponses sont conservées et le chiffrage reste disponible.',
    retryable: false,
  },
  ai_configuration_error: {
    message: 'La configuration IA ne permet pas cette analyse. Vos réponses sont conservées. Contactez votre administrateur.',
    retryable: false,
  },
  ai_connection_failed: {
    message: 'Impossible de joindre le service IA. Vérifiez votre connexion puis réessayez.',
    retryable: true,
  },
  ai_auth_required: {
    message: 'Votre session a expiré. Reconnectez-vous avant de réessayer.',
    retryable: false,
  },
  duplicate_request: {
    message: 'Une demande identique est déjà en cours. Attendez son résultat avant de réessayer.',
    retryable: true,
  },
  stale_data: {
    message: 'Le dossier a changé. Les dernières données ont été rechargées avant une nouvelle demande.',
    retryable: false,
  },
  incomplete_data: {
    message: 'Certaines informations sont incomplètes. Complétez le chantier avant de réessayer.',
    retryable: true,
  },
  persistence_failed: {
    message: 'Le résultat n’a pas pu être enregistré. Vos données sont conservées. Réessayez.',
    retryable: true,
  },
  ai_not_entitled: {
    message: 'Cette fonction IA n’est pas incluse dans votre abonnement.',
    retryable: false,
  },
  ai_failed: {
    message: 'La demande IA n’a pas abouti. Vos données sont conservées. Réessayez.',
    retryable: true,
  },
};

const knownAiCodes = new Set<AiPublicErrorCode>(Object.keys(AI_ERROR_COPY) as AiPublicErrorCode[]);
const correlationIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function aiErrorFromResponse(status: number, payload: unknown): AiClientError {
  const body = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const rawCode = typeof body.code === 'string' ? body.code.toLowerCase() : '';
  const safeMessage = typeof body.error === 'string' ? body.error : '';
  const aliases: Record<string, AiPublicErrorCode> = {
    invalid_answer: 'incomplete_data',
    monthly_limit_unavailable: 'ai_control_unavailable',
    request_budget_exceeded: 'ai_limit_reached',
    credit_balance_exhausted: 'ai_limit_reached',
    rate_limited: 'ai_limit_reached',
    timeout: 'ai_unavailable',
    analysis_failed: 'ai_failed',
    generation_failed: 'ai_failed',
  };
  const code = status === 409 && safeMessage === 'Le dossier a changé. Actualisez-le.'
    ? 'stale_data'
    : aliases[rawCode] ?? (knownAiCodes.has(rawCode as AiPublicErrorCode)
    ? rawCode as AiPublicErrorCode
    : status === 401
      ? 'ai_auth_required'
      : status === 409
        ? 'duplicate_request'
        : status === 429
          ? 'ai_limit_reached'
          : status >= 500
            ? 'ai_unavailable'
            : 'ai_failed');
  const correlationId = typeof body.correlationId === 'string' && correlationIdPattern.test(body.correlationId)
    ? body.correlationId
    : undefined;
  const copy = AI_ERROR_COPY[code];
  return new AiClientError(copy.message, code, copy.retryable, correlationId);
}

export function connectionAiError(): AiClientError {
  const copy = AI_ERROR_COPY.ai_connection_failed;
  return new AiClientError(copy.message, 'ai_connection_failed', copy.retryable);
}

export function shouldRetainAiRequestId(error: unknown): boolean {
  return error instanceof AiClientError && error.retryable && error.code !== 'ai_incomplete_response';
}

export function parseAiRegenerationResult(payload: unknown): {
  newEstimateId: string;
  newTotal: number;
} | null {
  if (!payload || typeof payload !== 'object') return null;
  const result = payload as Record<string, unknown>;
  const newTotal = result.newTotal;
  return typeof result.newEstimateId === 'string' && result.newEstimateId.length > 0
    && typeof newTotal === 'number' && Number.isFinite(newTotal)
    ? { newEstimateId: result.newEstimateId, newTotal }
    : null;
}

export function areSubmittedAnswersPersisted(
  refinement: unknown,
  submitted: readonly { id: string; value: string }[],
): boolean {
  if (submitted.length === 0) return false;
  if (!refinement || typeof refinement !== 'object') return false;
  const questions = (refinement as Record<string, unknown>).questions;
  if (!Array.isArray(questions)) return false;
  return submitted.every((answer) => {
    if (!answer || typeof answer.id !== 'string' || typeof answer.value !== 'string') return false;
    return questions.some((question) => {
      if (!question || typeof question !== 'object') return false;
      const saved = question as Record<string, unknown>;
      return saved.id === answer.id && saved.status === 'ANSWERED'
        && typeof saved.answer === 'string' && saved.answer.trim() === answer.value.trim();
    });
  });
}

export function isValidAiOperationResult(
  operation: string,
  payload: unknown,
  request: Record<string, unknown>,
): boolean {
  if (!payload || typeof payload !== 'object') return false;
  const result = payload as Record<string, unknown>;
  const expectedProjectId = request.projectId;
  if (typeof expectedProjectId !== 'string') return false;

  if (operation === 'refine-project') {
    if (!result.refinement || typeof result.refinement !== 'object') return false;
    const refinement = result.refinement as Record<string, unknown>;
    const expectedVersion = request.expectedVersion;
    const versionDelta = Number(refinement.version) - Number(expectedVersion);
    const submittedAnswers = Array.isArray(request.answers) && request.answers.length > 0;
    return Number.isSafeInteger(expectedVersion) && refinement.project_id === expectedProjectId
      && (versionDelta === 1 || (submittedAnswers && versionDelta === 2))
      && Array.isArray(refinement.facts) && Array.isArray(refinement.questions);
  }

  if (operation === 'generate-estimate') {
    if (result.success !== true || !result.estimate || typeof result.estimate !== 'object') return false;
    const estimate = result.estimate as Record<string, unknown>;
    const estimateData = estimate.estimate_data;
    return typeof estimate.id === 'string' && correlationIdPattern.test(estimate.id)
      && estimate.project_id === expectedProjectId
      && !!estimateData && typeof estimateData === 'object'
      && (estimateData as Record<string, unknown>).refinement_version === request.refinementVersion;
  }

  return false;
}

const modes = new Set<AiRoutingMode>(['automatic', 'economic', 'performance', 'manual']);
const profiles = new Set<AiRoutingProfile>(['automatic', 'fast', 'balanced', 'advanced']);

function finiteNonNegative(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

export function parseAiClientSettings(raw: unknown): AiClientSettings {
  const row = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown> | null;
  if (!row || typeof row !== 'object') throw new Error('Configuration IA indisponible');

  const rawModes = Array.isArray(row.allowed_modes) ? row.allowed_modes : [];
  const allowedModes = rawModes.filter((mode): mode is AiRoutingMode =>
    typeof mode === 'string' && modes.has(mode as AiRoutingMode));
  if (!allowedModes.includes('automatic')) allowedModes.unshift('automatic');

  const rawModels = Array.isArray(row.allowed_models) ? row.allowed_models : [];
  const models = rawModels.flatMap((model) => {
    if (!model || typeof model !== 'object') return [];
    const candidate = model as Record<string, unknown>;
    if (typeof candidate.id !== 'string' || !candidate.id) return [];
    return [{
      id: candidate.id,
      ...(typeof candidate.display_name === 'string' ? { display_name: candidate.display_name } : {}),
    }];
  });
  const allowManualModel = row.allow_manual_model === true && models.length > 0;
  if (!allowManualModel) {
    const index = allowedModes.indexOf('manual');
    if (index >= 0) allowedModes.splice(index, 1);
  }

  const requestedMode = typeof row.preferred_mode === 'string' && modes.has(row.preferred_mode as AiRoutingMode)
    ? row.preferred_mode as AiRoutingMode
    : typeof row.default_mode === 'string' && modes.has(row.default_mode as AiRoutingMode)
      ? row.default_mode as AiRoutingMode
      : 'automatic';
  const selectedMode = allowedModes.includes(requestedMode) ? requestedMode : 'automatic';
  const requestedProfile = typeof row.preferred_profile === 'string'
    && profiles.has(row.preferred_profile as AiRoutingProfile)
    ? row.preferred_profile as AiRoutingProfile
    : 'automatic';
  const selectedProfile = (requestedProfile === 'fast' && !allowedModes.includes('economic'))
    || (requestedProfile === 'advanced' && !allowedModes.includes('performance'))
    ? 'automatic'
    : requestedProfile;
  const preferredModel = typeof row.preferred_model_id === 'string' ? row.preferred_model_id : undefined;
  const selectedModelId = allowManualModel && models.some((model) => model.id === preferredModel)
    ? preferredModel
    : models[0]?.id;

  return {
    allowedModes,
    allowManualModel,
    showModelNames: row.show_model_names === true,
    models,
    selectedMode,
    selectedProfile,
    selectedModelId,
    requestLimit: finiteNonNegative(row.monthly_request_limit),
    requestsUsed: finiteNonNegative(row.monthly_request_used)
      ?? finiteNonNegative(row.monthly_requests_used)
      ?? 0,
    tokenLimit: finiteNonNegative(row.monthly_token_limit),
    tokensUsed: finiteNonNegative(row.monthly_token_used)
      ?? finiteNonNegative(row.monthly_tokens_used)
      ?? 0,
  };
}

export function aiRequestPreference(
  mode: AiRoutingMode,
  modelId?: string,
  profile: AiRoutingProfile = 'automatic',
): AiRequestPreference {
  if (mode === 'manual' && modelId) return { aiMode: mode, requestedModelId: modelId };
  if (profile !== 'automatic') return { routingProfile: profile };
  return { aiMode: mode };
}

export function remainingQuota(limit: number | undefined, used: number): number | undefined {
  return limit === undefined ? undefined : Math.max(0, limit - used);
}

export function createAiRequestId(): string {
  return globalThis.crypto.randomUUID();
}

export function beginAiOperation(inFlight: Set<string>, operationKey: string): boolean {
  if (inFlight.has(operationKey)) return false;
  inFlight.add(operationKey);
  return true;
}

export function endAiOperation(inFlight: Set<string>, operationKey: string): void {
  inFlight.delete(operationKey);
}
