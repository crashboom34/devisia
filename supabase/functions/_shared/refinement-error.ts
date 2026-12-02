export interface SafeRefinementError {
  status: number;
  publicMessage: string;
  publicCode: string;
}

function errorCode(error: unknown): string {
  return typeof error === 'object' && error && 'code' in error
    ? String((error as { code?: unknown }).code || '').toLowerCase()
    : '';
}

export function toSafeRefinementError(error: unknown): SafeRefinementError {
  const message = error instanceof Error ? error.message : '';
  const code = errorCode(error);

  if (/Question inconnue|Réponse vide|Répondez à/.test(message)) {
    return { status: 400, publicMessage: message, publicCode: 'invalid_answer' };
  }
  if (code === 'duplicate_request') {
    return {
      status: 409,
      publicMessage: 'Cette analyse IA est déjà en cours ou terminée.',
      publicCode: 'duplicate_request',
    };
  }
  if ([
    'ai_monthly_budget', 'ai_plan_budget', 'ai_request_cap', 'ai_feature_call_cap',
    'request_budget_exceeded', 'credit_balance_exhausted', 'rate_limited',
  ].includes(code)) {
    return {
      status: 429,
      publicMessage: 'Le budget ou quota IA disponible est atteint.',
      publicCode: 'ai_limit_reached',
    };
  }
  if (['ai_model_not_entitled', 'ai_feature_not_entitled', 'ai_policy_changed'].includes(code)
      || /non autorisé par votre abonnement|Choix manuel non autorisé|Modèle non autorisé/.test(message)) {
    return {
      status: 403,
      publicMessage: 'Cette fonction ou ce modèle IA n’est pas inclus dans votre abonnement.',
      publicCode: 'ai_not_entitled',
    };
  }
  if ([
    'authentication_error', 'provider_error', 'provider_unavailable', 'model_unavailable',
    'ai_model_unavailable',
    'timeout', 'pricing_unverified', 'usage_settlement_failed', 'provider_usage_missing',
  ].includes(code) || /Aucun modèle IA actif|modèles IA .* indisponibles|modèle .* indisponible|capacités requises|effort de raisonnement/i.test(message)) {
    return {
      status: 503,
      publicMessage: 'Le service IA requis pour analyser ce chantier est momentanément indisponible.',
      publicCode: 'ai_unavailable',
    };
  }
  return {
    status: 500,
    publicMessage: 'Analyse momentanément indisponible.',
    publicCode: 'analysis_failed',
  };
}
