export interface DelegatedGenerationFailure {
  status: number;
  message: string;
  code: string;
}

export function mapDelegatedGenerationFailure(
  status: number,
  delegatedCode?: string,
): DelegatedGenerationFailure {
  if (delegatedCode === 'ai_emergency_stop') {
    return {
      status: 503,
      message: 'Le service IA est temporairement suspendu. Vos données sont conservées.',
      code: 'ai_emergency_stop',
    };
  }
  if (status === 409 || delegatedCode === 'duplicate_request') {
    return {
      status: 409,
      message: 'Cette régénération est déjà en cours ou terminée.',
      code: 'duplicate_request',
    };
  }
  if (status === 403 || delegatedCode === 'ai_not_entitled') {
    return {
      status: 403,
      message: 'Cette fonction ou ce modèle IA n’est pas inclus dans votre abonnement.',
      code: 'ai_not_entitled',
    };
  }
  if (delegatedCode === 'ai_budget_reached') {
    return {
      status: 429,
      message: 'La limite de consommation IA est atteinte. Consultez votre administrateur.',
      code: 'ai_budget_reached',
    };
  }
  if (delegatedCode === 'ai_quota_reached') {
    return {
      status: 429,
      message: 'Le nombre de demandes IA autorisées est atteint. Réessayez après le renouvellement du quota.',
      code: 'ai_quota_reached',
    };
  }
  if (status === 429 || delegatedCode === 'ai_limit_reached') {
    return {
      status: 429,
      message: 'Une limite de consommation ou de fréquence IA est atteinte. Consultez votre administrateur ou réessayez plus tard.',
      code: 'ai_limit_reached',
    };
  }
  if (delegatedCode === 'persistence_failed') {
    return {
      status: 503,
      message: 'Le résultat n’a pas pu être enregistré. Vos données sont conservées. Réessayez.',
      code: 'persistence_failed',
    };
  }
  if (delegatedCode === 'incomplete_data') {
    return {
      status: 400,
      message: 'Certaines informations sont incomplètes. Complétez le chantier avant de réessayer.',
      code: 'incomplete_data',
    };
  }
  if (status >= 500 || delegatedCode === 'ai_unavailable') {
    return {
      status: 503,
      message: 'Le service IA est temporairement indisponible.',
      code: 'ai_unavailable',
    };
  }
  return {
    status: 400,
    message: 'La nouvelle proposition n’a pas pu être créée.',
    code: 'generation_failed',
  };
}
