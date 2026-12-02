export interface DelegatedGenerationFailure {
  status: number;
  message: string;
  code: string;
}

export function mapDelegatedGenerationFailure(
  status: number,
  delegatedCode?: string,
): DelegatedGenerationFailure {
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
  if (status === 429 || delegatedCode === 'ai_limit_reached') {
    return {
      status: 429,
      message: 'Le quota ou le budget IA disponible est atteint.',
      code: 'ai_limit_reached',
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
