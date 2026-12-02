export interface SafeGenerateEstimateError {
  status: number;
  publicMessage: string;
  logMessage: string;
  publicCode?: string;
}

export function toSafeGenerateEstimateError(error: unknown): SafeGenerateEstimateError {
  const message = error instanceof Error ? error.message : '';
  const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : '';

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
    return { status: 429, publicMessage: message, logMessage: 'Monthly estimate limit reached' };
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
  if ([
    'request_budget_exceeded', 'credit_balance_exhausted', 'rate_limited',
    'ai_monthly_budget', 'ai_plan_budget', 'ai_request_cap', 'ai_feature_call_cap',
  ].includes(code) || /^Budget IA/.test(message)) {
    return {
      status: 429,
      publicMessage: 'Budget ou quota IA atteint.',
      logMessage: `AI budget blocked: ${code || 'application_budget'}`,
      publicCode: 'ai_limit_reached',
    };
  }
  if (code === 'duplicate_request') {
    return { status: 409, publicMessage: 'Cette demande IA est déjà en cours ou terminée.', logMessage: 'Duplicate AI request' };
  }
  if (code === 'context_window_exceeded') {
    return { status: 400, publicMessage: 'Le contenu à analyser est trop volumineux.', logMessage: 'AI context window exceeded' };
  }
  if (['authentication_error', 'provider_error', 'provider_unavailable', 'model_unavailable', 'ai_model_unavailable', 'timeout'].includes(code)) {
    return { status: 503, publicMessage: 'Service IA momentanément indisponible.', logMessage: `AI provider unavailable: ${code}`, publicCode: 'ai_unavailable' };
  }
  if (['ai_model_not_entitled', 'ai_feature_not_entitled', 'ai_policy_changed'].includes(code)
      || /non autorisé par votre abonnement|Choix manuel non autorisé|Modèle non autorisé/.test(message)) {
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
    return { status: 400, publicMessage: 'Requête de génération invalide.', logMessage: 'Invalid estimate request' };
  }

  return {
    status: 500,
    publicMessage: 'Génération momentanément indisponible.',
    logMessage: 'Internal generate-estimate error',
  };
}
