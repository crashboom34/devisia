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

  if (code === 'ai_emergency_stop') {
    return {
      status: 503,
      publicMessage: 'Le service IA est temporairement suspendu. Vos réponses sont conservées.',
      publicCode: 'ai_emergency_stop',
    };
  }

  if (/Question inconnue|Réponse vide|Répondez à/.test(message)) {
    return { status: 400, publicMessage: message, publicCode: 'invalid_answer' };
  }
  if (code === 'refinement_conflict') {
    return {
      status: 409,
      publicMessage: 'Le dossier a changé. Actualisez-le avant de répondre.',
      publicCode: 'stale_data',
    };
  }
  if (code === 'duplicate_request') {
    return {
      status: 409,
      publicMessage: 'Cette analyse IA est déjà en cours ou terminée.',
      publicCode: 'duplicate_request',
    };
  }
  if (['ai_monthly_budget', 'ai_plan_budget', 'ai_request_cap', 'ai_feature_call_cap'].includes(code)) {
    return {
      status: 429,
      publicMessage: 'La limite de consommation IA est atteinte. Consultez votre administrateur.',
      publicCode: 'ai_budget_reached',
    };
  }
  if (['request_budget_exceeded', 'credit_balance_exhausted', 'rate_limited',
    'ai_rate_limit', 'ai_concurrency_limit'].includes(code)) {
    return {
      status: 429,
      publicMessage: 'Une limite de consommation ou de fréquence IA est atteinte. Consultez votre administrateur ou réessayez plus tard.',
      publicCode: 'ai_limit_reached',
    };
  }
  if (['ai_plan_request_quota', 'ai_plan_token_quota'].includes(code)) {
    return {
      status: 429,
      publicMessage: 'Le nombre de demandes IA autorisées est atteint. Réessayez après le renouvellement du quota.',
      publicCode: 'ai_quota_reached',
    };
  }
  if (['ai_budget_rpc_error', 'ai_budget_denied', 'ai_settings_not_configured',
    'ai_global_budget_not_configured'].includes(code)) {
    return {
      status: 503,
      publicMessage: 'Le contrôle de consommation IA est momentanément indisponible. Réessayez plus tard.',
      publicCode: 'ai_control_unavailable',
    };
  }
  if (['incomplete_response', 'invalid_output'].includes(code)) {
    return {
      status: 502,
      publicMessage: 'La réponse IA est incomplète. Vos réponses sont conservées. Vous pouvez reprendre l’analyse ou chiffrer avec les informations disponibles.',
      publicCode: 'ai_incomplete_response',
    };
  }
  if (code === 'provider_refusal') {
    return {
      status: 422,
      publicMessage: 'Le fournisseur IA a refusé cette demande. Vos réponses sont conservées et le chiffrage reste disponible.',
      publicCode: 'ai_refused',
    };
  }
  if (['provider_not_configured', 'provider_not_allowed', 'model_invalid',
    'reasoning_effort_unsupported'].includes(code)) {
    return {
      status: 503,
      publicMessage: 'La configuration IA ne permet pas cette analyse. Vos réponses sont conservées. Contactez votre administrateur.',
      publicCode: 'ai_configuration_error',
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
  if (code === 'persistence_failed' || /duplicate key|violates .*constraint|save_project_refinement/i.test(message)) {
    return {
      status: 503,
      publicMessage: 'L’analyse n’a pas pu être enregistrée. Vos réponses sont conservées. Réessayez.',
      publicCode: 'persistence_failed',
    };
  }
  return {
    status: 500,
    publicMessage: 'Analyse momentanément indisponible.',
    publicCode: 'analysis_failed',
  };
}
