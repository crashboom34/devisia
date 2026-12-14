export interface CommercialAiModel {
  id: string;
  model_id: string;
  provider: string;
  is_active: boolean;
  availability: string;
}

export interface CommercialAiTier {
  id: string;
  name: string;
  ai_model_id: string | null;
  ai_allowed_model_ids: string[];
  ai_premium_model_id: string | null;
  ai_allow_manual_model: boolean;
}

export interface CommercialAiPolicy {
  tier_id: string;
  primary_model_id: string;
  fallback_model_id: string | null;
  enabled: boolean;
}

const EXPECTED_MODEL_IDS: Record<string, string> = {
  starter: 'gpt-6-luna',
  business: 'gpt-6.1-terra',
  pro: 'gpt-6.2-sol',
};

function commercialApiId(model: CommercialAiModel | undefined): string | undefined {
  if (!model) return undefined;
  return model.provider === 'openai' ? model.model_id : `${model.provider}/${model.model_id}`;
}

export function commercialReferenceFor(model: CommercialAiModel): string | undefined {
  if (model.provider !== 'openai') return undefined;
  return Object.keys(EXPECTED_MODEL_IDS).find((tier) => EXPECTED_MODEL_IDS[tier] === model.model_id);
}

export function canSelectCommercialDefault(tier: string, model: CommercialAiModel): boolean {
  return commercialReferenceFor(model) === tier && model.is_active && model.availability === 'available';
}

function unique(values: Array<string | null | undefined>): string[] {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value))));
}

export function effectiveTierModelIds(tier: CommercialAiTier): string[] {
  return unique([
    ...tier.ai_allowed_model_ids,
    tier.ai_model_id,
    tier.ai_premium_model_id,
  ]);
}

export function activeModelsAllowedForTier<T extends CommercialAiModel>(
  tier: CommercialAiTier | undefined,
  models: T[],
): T[] {
  if (!tier) return [];
  const allowed = new Set(effectiveTierModelIds(tier));
  return models.filter((model) =>
    allowed.has(model.id) && model.is_active && model.availability === 'available' && (
      canSelectCommercialDefault(tier.name, model)
      || (tier.name === 'business' && commercialReferenceFor(model) === 'pro' && tier.ai_allowed_model_ids.includes(model.id))
    )
  );
}

export function tierConfigurationWarnings(
  tier: CommercialAiTier,
  models: CommercialAiModel[],
): string[] {
  const byId = new Map(models.map((model) => [model.id, model]));
  const configuredIds = effectiveTierModelIds(tier);
  const configuredApiIds = configuredIds.map((id) => commercialApiId(byId.get(id)) ?? id);
  const expectedApiId = EXPECTED_MODEL_IDS[tier.name];
  const warnings: string[] = [];

  if (!tier.ai_model_id) warnings.push('Aucun modèle par défaut n’est configuré.');
  if (configuredIds.length === 0) warnings.push('Aucun modèle n’est autorisé pour cet abonnement.');

  const unavailable = configuredIds
    .map((id) => byId.get(id))
    .filter((model) => !model || !model.is_active || model.availability !== 'available');
  if (unavailable.length > 0) {
    warnings.push('Un modèle configuré est inactif ou indisponible. Les demandes concernées seront refusées.');
  }

  const defaultApiId = tier.ai_model_id ? commercialApiId(byId.get(tier.ai_model_id)) : null;
  if (expectedApiId && defaultApiId !== expectedApiId) {
    warnings.push(`La configuration commerciale initiale prévoit ${expectedApiId} comme modèle par défaut.`);
  }

  if (tier.name === 'starter' && configuredApiIds.some((id) => id !== 'gpt-6-luna')) {
    warnings.push('Starter doit initialement autoriser Luna uniquement.');
  }
  if (tier.name === 'business') {
    if (!configuredApiIds.includes('gpt-6.1-terra')) {
      warnings.push('Business doit autoriser Terra au minimum.');
    }
    if (configuredApiIds.some((id) => !['gpt-6.1-terra', 'gpt-6.2-sol'].includes(id))) {
      warnings.push('Business autorise initialement Terra, avec Sol comme seule extension compatible.');
    }
  }
  if (tier.name === 'pro' && (
    configuredApiIds.length !== 1 || configuredApiIds[0] !== 'gpt-6.2-sol' ||
    tier.ai_premium_model_id !== null || tier.ai_allow_manual_model
  )) {
    warnings.push('Pro doit utiliser Sol exclusivement, sans secours ni choix manuel.');
  }

  return unique(warnings);
}

export function policyConfigurationWarnings(
  policy: CommercialAiPolicy,
  tier: CommercialAiTier | undefined,
  models: CommercialAiModel[],
): string[] {
  if (!tier) return ['L’abonnement associé à cette règle est introuvable.'];
  if (!policy.enabled) return [];

  const byId = new Map(models.map((model) => [model.id, model]));
  const allowed = new Set(effectiveTierModelIds(tier));
  const warnings: string[] = [];

  if (!allowed.has(policy.primary_model_id)) {
    warnings.push('Le modèle principal n’est pas autorisé par cet abonnement.');
  }
  if (policy.fallback_model_id && !allowed.has(policy.fallback_model_id)) {
    warnings.push('Le modèle de secours n’est pas autorisé par cet abonnement.');
  }

  for (const id of unique([policy.primary_model_id, policy.fallback_model_id])) {
    const model = byId.get(id);
    if (!model || !model.is_active || model.availability !== 'available') {
      warnings.push('Un modèle de la règle est inactif ou indisponible.');
      break;
    }
  }

  const primaryApiId = commercialApiId(byId.get(policy.primary_model_id));
  const fallbackApiId = policy.fallback_model_id
    ? commercialApiId(byId.get(policy.fallback_model_id))
    : null;
  if (tier.name === 'starter' && (primaryApiId !== 'gpt-6-luna' || fallbackApiId !== null)) {
    warnings.push('La configuration Starter initiale utilise Luna sans modèle de secours.');
  }
  if (tier.name === 'business' && (
    !['gpt-6.1-terra', 'gpt-6.2-sol'].includes(primaryApiId ?? '') ||
    (fallbackApiId !== null && !['gpt-6.1-terra', 'gpt-6.2-sol'].includes(fallbackApiId ?? ''))
  )) {
    warnings.push('Une règle Business ne doit pas router vers Luna, Astra ou un autre modèle non autorisé.');
  }
  if (tier.name === 'pro' && (primaryApiId !== 'gpt-6.2-sol' || fallbackApiId !== null)) {
    warnings.push('Une règle Pro doit utiliser Sol exclusivement et sans secours.');
  }

  return unique(warnings);
}
