export interface SafeGenerateEstimateError {
  status: number;
  publicMessage: string;
  logMessage: string;
  publicCode?: string;
}

export function toSafeGenerateEstimateError(error: unknown): SafeGenerateEstimateError {
  const message = error instanceof Error ? error.message : '';
  const code = typeof error === 'object' && error && 'code' in error
    ? String(error.code || '').toLowerCase()
    : '';

  if (code === 'ai_emergency_stop') {
    return {
      status: 503,
      publicMessage: 'Le service IA est temporairement suspendu. Vos données sont conservées.',
      logMessage: 'AI emergency stop is active',
      publicCode: 'ai_emergency_stop',
    };
  }

  if (/^(Missing authorization header|Unauthorized)$/.test(message)) {
    return { status: 401, publicMessage: 'Authentification requise.', logMessage: 'Authentication failed' };
  }
  if (message === 'Projet introuvable ou accès refusé') {
    return { status: 404, publicMessage: message, logMessage: 'Project not found or access denied' };
  }
  if (/^Dossier modifié|^Le dossier a changé/.test(message)) {
    return { status: 409, publicMessage: message, logMessage: 'Project changed during estimate generation' };
  }
  if (/^Limite mensuelle atteinte/.test(message)) {
    return {
      status: 429,
      publicMessage: `${message} Vous pourrez réessayer au prochain renouvellement.`,
      logMessage: 'Monthly estimate limit reached',
      publicCode: 'ai_quota_reached',
    };
  }
  if (/^Limite d'utilisation équitable atteinte/.test(message)) {
    return { status: 429, publicMessage: message, logMessage: 'Fair-use estimate limit reached' };
  }
  if (code === 'monthly_limit_unavailable') {
    return {
      status: 503,
      publicMessage: 'Service IA momentanément indisponible.',
      logMessage: 'Monthly estimate limit unavailable',
    };
  }
  if (['ai_monthly_budget', 'ai_plan_budget', 'ai_request_cap', 'ai_feature_call_cap'].includes(code)
      || (!code && /^Budget IA/.test(message))) {
    return {
      status: 429,
      publicMessage: 'La limite de consommation IA est atteinte. Consultez votre administrateur.',
      logMessage: `AI budget blocked: ${code || 'application_budget'}`,
      publicCode: 'ai_budget_reached',
    };
  }
  if (['request_budget_exceeded', 'credit_balance_exhausted', 'rate_limited',
    'ai_rate_limit', 'ai_concurrency_limit'].includes(code)) {
    return {
      status: 429,
      publicMessage: 'Une limite de consommation ou de fréquence IA est atteinte. Consultez votre administrateur ou réessayez plus tard.',
      logMessage: `AI limit blocked: ${code}`,
      publicCode: 'ai_limit_reached',
    };
  }
  if (['ai_plan_request_quota', 'ai_plan_token_quota'].includes(code)) {
    return {
      status: 429,
      publicMessage: 'Le nombre de demandes IA autorisées est atteint. Réessayez après le renouvellement du quota.',
      logMessage: `AI quota blocked: ${code}`,
      publicCode: 'ai_quota_reached',
    };
  }
  if (['ai_budget_rpc_error', 'ai_budget_denied', 'ai_settings_not_configured',
    'ai_global_budget_not_configured'].includes(code)) {
    return {
      status: 503,
      publicMessage: 'Le contrôle de consommation IA est momentanément indisponible. Réessayez plus tard.',
      logMessage: `AI admission control unavailable: ${code}`,
      publicCode: 'ai_control_unavailable',
    };
  }
  if (code === 'duplicate_request') {
    return {
      status: 409,
      publicMessage: 'Une demande identique est déjà en cours. Attendez son résultat avant de réessayer.',
      logMessage: 'Duplicate AI request',
      publicCode: 'duplicate_request',
    };
  }
  if (code === 'context_window_exceeded') {
    return { status: 400, publicMessage: 'Le contenu à analyser est trop volumineux.', logMessage: 'AI context window exceeded' };
  }
  if (['authentication_error', 'provider_error', 'provider_unavailable', 'model_unavailable', 'ai_model_unavailable', 'timeout'].includes(code)) {
    return { status: 503, publicMessage: 'Service IA momentanément indisponible.', logMessage: `AI provider unavailable: ${code}`, publicCode: 'ai_unavailable' };
  }
  if (['ai_model_not_entitled', 'ai_feature_not_entitled', 'ai_policy_changed'].includes(code)
      || /non autorisée? par votre abonnement|Choix manuel non autorisé|Modèle non autorisé/.test(message)) {
    return {
      status: 403,
      publicMessage: 'Cette fonction ou ce modèle IA n’est pas inclus dans votre abonnement.',
      logMessage: 'AI route not entitled',
      publicCode: 'ai_not_entitled',
    };
  }
  if (/Aucun modèle IA actif|modèles IA .* indisponibles|modèle .* indisponible|capacités requises|effort de raisonnement/i.test(message)) {
    return {
      status: 503,
      publicMessage: 'Service IA momentanément indisponible.',
      logMessage: 'AI route unavailable',
      publicCode: 'ai_unavailable',
    };
  }
  if (/^Service IA momentanément indisponible|^All models failed/.test(message)) {
    return {
      status: 503,
      publicMessage: 'Service IA momentanément indisponible.',
      logMessage: 'AI models unavailable',
      publicCode: 'ai_unavailable',
    };
  }
  if (/^(Missing required fields|Invalid scenario type|Version du dossier ou scénario invalide|Identifiant de requête IA invalide)/.test(message)) {
    return {
      status: 400,
      publicMessage: 'Certaines informations sont incomplètes. Vérifiez le chantier avant de réessayer.',
      logMessage: 'Invalid estimate request',
      publicCode: 'incomplete_data',
    };
  }
  if (/^Failed to save estimate:/.test(message)) {
    return {
      status: 503,
      publicMessage: 'Le résultat n’a pas pu être enregistré. Vos données sont conservées. Réessayez.',
      logMessage: 'Estimate persistence failed',
      publicCode: 'persistence_failed',
    };
  }

  return {
    status: 500,
    publicMessage: 'Génération momentanément indisponible.',
    logMessage: 'Internal generate-estimate error',
  };
}
