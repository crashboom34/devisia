import { AiBudgetError } from './ai-budget.ts';

export type AiTaskType = 'classification' | 'quote_generation' | 'quote_review' | 'document_extraction'
  | 'plan_page_review' | 'plan_analysis' | 'quantity_takeoff' | 'cctp_analysis' | 'material_research'
  | 'supplier_quote_analysis' | 'commercial_writing' | 'profitability_analysis'
  | 'risk_analysis' | 'assistant' | 'time_extraction' | 'cost_analysis';
export type Complexity = 1 | 2 | 3;
export type AiRoutingMode = 'automatic' | 'economic' | 'performance' | 'manual';
export type AiRoutingProfile = 'automatic' | 'fast' | 'balanced' | 'advanced';

export interface AiRouteRequest {
  taskType: AiTaskType;
  complexity: Complexity;
  organizationId: string;
  adminTier?: string;
  aiMode?: AiRoutingMode;
  routingProfile?: AiRoutingProfile;
  requestedModelId?: string;
  _hasUserRoutingPreference?: boolean;
}
export interface AiRoute {
  tier: string;
  tierId: string;
  taskType: AiTaskType;
  complexity: Complexity;
  reasoningEffort: string;
  maxOutputTokens: number;
  models: any[];
  policyId?: string;
  routingMode: AiRoutingMode;
  maxCostUsdMicros: number | null;
  requiredCapabilities: string[];
}

const AI_MODEL_SAFE_COLUMNS = [
  'id', 'provider', 'model_id', 'display_name', 'description',
  'cost_per_1k_tokens_input', 'cost_per_1k_tokens_output', 'max_tokens', 'capabilities',
  'is_active', 'is_default', 'availability', 'lifecycle_status',
  'input_cost_usd_per_million', 'cached_input_cost_usd_per_million', 'output_cost_usd_per_million',
  'supports_structured_outputs', 'supports_tools', 'supports_vision', 'supports_audio',
  'reasoning_efforts', 'context_window_tokens', 'max_output_tokens',
  'pricing_verified_at', 'metadata_source', 'last_discovered_at', 'pricing_metadata',
].join(', ');

const DEFAULT_TASK_CAPABILITIES: Partial<Record<AiTaskType, string[]>> = {
  classification: ['structured_outputs'],
  quote_generation: ['structured_outputs'],
  quote_review: ['structured_outputs'],
};

function isRoutingMode(value: unknown): value is AiRoutingMode {
  return typeof value === 'string' && ['automatic', 'economic', 'performance', 'manual'].includes(value);
}

async function loadDefaultRoutingMode(supabase: any): Promise<AiRoutingMode> {
  const { data, error } = await supabase.from('ai_system_settings')
    .select('default_routing_mode').eq('id', true).maybeSingle();
  if (error) throw error;
  return isRoutingMode(data?.default_routing_mode) ? data.default_routing_mode : 'automatic';
}

async function resolveTier(supabase: any, userId: string, organizationId: string, adminTier?: string) {
  let requestedTier: string | undefined;
  if (adminTier) {
    const normalized = adminTier.trim().toLowerCase();
    if (!['starter', 'business', 'pro', 'unlimited'].includes(normalized)) throw new Error('Plan de simulation inconnu');
    const { data: admin, error } = await supabase.from('admin_users').select('id, role').eq('user_id', userId).maybeSingle();
    if (error) throw error;
    if (admin?.role === 'super_admin') requestedTier = normalized === 'unlimited' ? 'pro' : normalized;
  }

  const { data: membership, error: membershipError } = await supabase.from('organization_members')
    .select('role').eq('organization_id', organizationId).eq('user_id', userId).maybeSingle();
  if (membershipError) throw membershipError;
  if (!membership) throw new Error('Organisation introuvable ou accès refusé');

  const { data: organization, error: organizationError } = await supabase.from('organizations')
    .select('owner_user_id').eq('id', organizationId).maybeSingle();
  if (organizationError) throw organizationError;
  if (!organization?.owner_user_id) throw new Error('Organisation invalide');

  const { data: subscription, error: subscriptionError } = requestedTier
    ? { data: null, error: null }
    : await supabase.from('user_subscriptions').select('tier_id').eq('user_id', organization.owner_user_id).eq('status', 'active').maybeSingle();
  if (subscriptionError) throw subscriptionError;

  let query = supabase.from('subscription_tiers').select('id, name, ai_model_id, ai_allow_manual_model, ai_max_reasoning_effort').eq('is_active', true);
  query = requestedTier
    ? query.eq('name', requestedTier)
    : subscription?.tier_id
      ? query.eq('id', subscription.tier_id)
      : query.eq('name', 'starter');
  const { data: tier, error: tierError } = await query.maybeSingle();
  if (tierError) throw tierError;
  if (!tier) throw new Error('Plan actif introuvable');
  return tier;
}

async function loadModel(supabase: any, id: string | null | undefined) {
  if (!id) return null;
  const { data, error } = await supabase.from('ai_models').select(AI_MODEL_SAFE_COLUMNS)
    .eq('id', id).eq('is_active', true).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { data: provider, error: providerError } = await supabase.from('ai_providers').select('key')
    .eq('key', data.provider).eq('is_active', true).maybeSingle();
  if (providerError) throw providerError;
  return provider ? data : null;
}

function modelInputPrice(model: any): number {
  const current = Number(model.input_cost_usd_per_million || 0);
  return current > 0 ? current : Number(model.cost_per_1k_tokens_input || 0) * 1000;
}

interface ModelTelemetry {
  attempts: number;
  errors: number;
  averageLatencyMs: number | null;
}

async function loadModelTelemetry(supabase: any, modelIds: string[]): Promise<Map<string, ModelTelemetry>> {
  const telemetry = new Map<string, ModelTelemetry>();
  for (const modelId of modelIds) {
    const { data, error } = await supabase.from('ai_usage_events')
      .select('status, latency_ms')
      .eq('model_id', modelId)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throw error;
    const events = Array.isArray(data) ? data : [];
    const latencies = events
      .map((event) => Number(event.latency_ms))
      .filter((latency) => Number.isFinite(latency) && latency >= 0);
    telemetry.set(modelId, {
      attempts: events.length,
      errors: events.filter((event) => event.status !== 'success').length,
      averageLatencyMs: latencies.length
        ? latencies.reduce((sum, latency) => sum + latency, 0) / latencies.length
        : null,
    });
  }
  return telemetry;
}

function orderModels(
  models: any[],
  mode: AiRoutingMode,
  requestedModelId?: string,
  telemetry: Map<string, ModelTelemetry> = new Map(),
): any[] {
  if (mode === 'manual') {
    if (!requestedModelId) throw new Error('Modèle manuel requis');
    const requested = models.find((model) => model.id === requestedModelId);
    if (!requested) throw new Error('Modèle non autorisé par votre abonnement');
    return [requested];
  }
  if (mode === 'economic') return [...models].sort((a, b) => modelInputPrice(a) - modelInputPrice(b));
  if (mode === 'performance') return [...models].sort((a, b) => {
    if (Boolean(a._isPremium) !== Boolean(b._isPremium)) return a._isPremium ? -1 : 1;
    const aTelemetry = telemetry.get(a.id);
    const bTelemetry = telemetry.get(b.id);
    if (Boolean(aTelemetry?.attempts) !== Boolean(bTelemetry?.attempts)) return aTelemetry?.attempts ? -1 : 1;
    if (aTelemetry?.attempts && bTelemetry?.attempts) {
      const errorRateDifference = aTelemetry.errors / aTelemetry.attempts - bTelemetry.errors / bTelemetry.attempts;
      if (errorRateDifference !== 0) return errorRateDifference;
      const aLatency = aTelemetry.averageLatencyMs ?? Number.POSITIVE_INFINITY;
      const bLatency = bTelemetry.averageLatencyMs ?? Number.POSITIVE_INFINITY;
      if (aLatency !== bLatency) return aLatency - bLatency;
    }
    return 0;
  });
  return models;
}

function modelSupports(model: any, capabilities: string[]): boolean {
  return capabilities.every((capability) => {
    if (capability === 'structured_outputs') return model.supports_structured_outputs === true || model.capabilities?.structured_outputs === true;
    if (capability === 'tools') return model.supports_tools === true || model.capabilities?.tools === true;
    if (capability === 'vision') return model.supports_vision === true || model.capabilities?.vision === true;
    if (capability === 'audio') return model.supports_audio === true || model.capabilities?.audio === true;
    return false;
  });
}

function normalizeRequiredCapabilities(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).filter(([, required]) => required === true).map(([name]) => name);
  }
  return [];
}

function requiredCapabilitiesForTask(taskType: AiTaskType, configured: unknown): string[] {
  return Array.from(new Set([
    ...(DEFAULT_TASK_CAPABILITIES[taskType] ?? []),
    ...normalizeRequiredCapabilities(configured),
  ]));
}

function boundedReasoningEffort(requested: string, maximum?: string): string {
  const efforts = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
  const requestedIndex = Math.max(0, efforts.indexOf(requested));
  const maximumIndex = maximum && efforts.includes(maximum) ? efforts.indexOf(maximum) : requestedIndex;
  return efforts[Math.min(requestedIndex, maximumIndex)];
}

function supportsReasoningEffort(model: any, effort: string): boolean {
  const efforts = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
  const maximumIndex = efforts.indexOf(effort);
  const supported = Array.isArray(model.reasoning_efforts)
    ? model.reasoning_efforts.filter((item: unknown): item is string => typeof item === 'string' && efforts.includes(item))
    : [];
  return supported.length === 0 || supported.some((item: string) => efforts.indexOf(item) <= maximumIndex);
}

function requestedMode(request: Pick<AiRouteRequest, 'aiMode' | 'routingProfile'>): AiRoutingMode {
  if (request.aiMode) return request.aiMode;
  if (request.routingProfile === 'fast') return 'economic';
  if (request.routingProfile === 'advanced') return 'performance';
  return 'automatic';
}

async function resolvePreferences(supabase: any, userId: string, request: AiRouteRequest): Promise<AiRouteRequest> {
  const callerSelectedRouting = Boolean(request.aiMode || request.routingProfile || request.requestedModelId);
  if (request.aiMode && request.routingProfile && request.requestedModelId) {
    return { ...request, _hasUserRoutingPreference: true };
  }
  const { data, error } = await supabase.from('ai_user_preferences').select('preferred_mode, preferred_profile, preferred_model_id')
    .eq('organization_id', request.organizationId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return {
    ...request,
    aiMode: request.aiMode || (request.routingProfile ? undefined : data?.preferred_mode) || undefined,
    routingProfile: request.routingProfile || (request.aiMode ? undefined : data?.preferred_profile) || undefined,
    requestedModelId: request.requestedModelId || data?.preferred_model_id || undefined,
    _hasUserRoutingPreference: callerSelectedRouting || Boolean(data),
  };
}

async function loadManualModel(supabase: any, tier: any, modelId?: string) {
  if (!modelId || !tier.ai_allow_manual_model) throw new Error('Choix manuel non autorisé par votre abonnement');
  const { data: entitlement, error } = await supabase.from('subscription_tier_ai_models')
    .select('model_id, is_premium').eq('tier_id', tier.id).eq('model_id', modelId).eq('enabled', true).maybeSingle();
  if (error) throw error;
  if (!entitlement) throw new Error('Modèle non autorisé par votre abonnement');
  const model = await loadModel(supabase, modelId);
  if (!model) throw new Error('Modèle demandé indisponible');
  return { ...model, _isPremium: Boolean(entitlement.is_premium) };
}

async function loadAllowedModel(supabase: any, tierId: string, modelId?: string | null) {
  if (!modelId) return null;
  const { data: entitlement, error } = await supabase.from('subscription_tier_ai_models')
    .select('is_premium').eq('tier_id', tierId).eq('model_id', modelId).eq('enabled', true).maybeSingle();
  if (error) throw error;
  if (!entitlement) return null;
  const model = await loadModel(supabase, modelId);
  return model ? { ...model, _isPremium: Boolean(entitlement.is_premium) } : null;
}

export async function selectAiRoute(supabase: any, userId: string, request: AiRouteRequest): Promise<AiRoute> {
  if (![1, 2, 3].includes(request.complexity)) throw new Error('Complexité IA invalide');
  request = await resolvePreferences(supabase, userId, request);
  const defaultMode = await loadDefaultRoutingMode(supabase);
  let mode = request._hasUserRoutingPreference ? requestedMode(request) : defaultMode;
  if (!isRoutingMode(mode)) throw new Error('Mode IA invalide');
  const tier = await resolveTier(supabase, userId, request.organizationId, request.adminTier);
  const commercialTask = ['classification', 'quote_generation', 'quote_review'].includes(request.taskType);
  if (commercialTask) {
    const { data: allowed, error } = await supabase.rpc('get_ai_commercial_feature_access', {
      p_organization_id: request.organizationId, p_user_id: userId, p_feature_key: request.taskType,
    });
    if (error || typeof allowed !== 'boolean') throw new AiBudgetError('AI_BUDGET_RPC_ERROR');
    if (!allowed) throw new AiBudgetError('AI_FEATURE_NOT_ENTITLED');
  }
  const metadataQuery = supabase.from('feature_entitlements').select('limits')
    .eq('tier_id', tier.id).eq('feature_key', request.taskType);
  const { data: feature, error: featureError } = await (
    commercialTask ? metadataQuery : metadataQuery.eq('enabled', true)
  ).maybeSingle();
  if (featureError) throw featureError;
  if (!commercialTask && !feature) throw new Error('Fonctionnalité IA non autorisée par votre abonnement');

  const { data: policies, error: policyError } = await supabase.from('plan_ai_policies').select('*')
    .eq('tier_id', tier.id).eq('task_type', request.taskType).eq('enabled', true)
    .lte('complexity_min', request.complexity).gte('complexity_max', request.complexity)
    .order('priority', { ascending: true }).limit(1);

  if (policyError) throw policyError;
  const policy = Array.isArray(policies) ? policies[0] : null;
  if (!policy) {
    const featureLimits = feature?.limits && typeof feature.limits === 'object' ? feature.limits : {};
    const requiredCapabilities = requiredCapabilitiesForTask(
      request.taskType,
      featureLimits.required_capabilities,
    );
    const selectedReasoningEffort = boundedReasoningEffort(
      typeof featureLimits.reasoning_effort === 'string' ? featureLimits.reasoning_effort : 'low',
      tier.ai_max_reasoning_effort,
    );
    const model = mode === 'manual'
      ? await loadManualModel(supabase, tier, request.requestedModelId)
      : await loadAllowedModel(supabase, tier.id, tier.ai_model_id);
    if (!model) throw new Error(`Aucun modèle IA actif configuré pour le plan ${tier.name}`);
    if (!modelSupports(model, requiredCapabilities)) {
      throw new Error('Le modèle par défaut ne possède pas les capacités requises');
    }
    if (!supportsReasoningEffort(model, selectedReasoningEffort)) {
      throw new Error('Le modèle par défaut exige un effort de raisonnement supérieur au plan');
    }
    const configuredMaxOutput = Number(featureLimits.max_output_tokens || 6000);
    const maxOutputTokens = Math.min(
      Number.isFinite(configuredMaxOutput) && configuredMaxOutput > 0 ? configuredMaxOutput : 6000,
      Number(model.max_output_tokens || model.max_tokens || 6000),
    );
    const telemetry = mode === 'performance'
      ? await loadModelTelemetry(supabase, [model.id])
      : new Map<string, ModelTelemetry>();
    return {
      tier: tier.name, taskType: request.taskType, complexity: request.complexity,
      tierId: tier.id, reasoningEffort: selectedReasoningEffort, maxOutputTokens,
      models: orderModels([model], mode, request.requestedModelId, telemetry), routingMode: mode,
      maxCostUsdMicros: null, requiredCapabilities,
    };
  }

  if (!request._hasUserRoutingPreference && isRoutingMode(policy.routing_mode)) {
    mode = policy.routing_mode;
  }

  const primary = await loadAllowedModel(supabase, tier.id, policy.primary_model_id);
  const fallback = await loadAllowedModel(supabase, tier.id, policy.fallback_model_id);
  const requiredCapabilities = requiredCapabilitiesForTask(request.taskType, policy.required_capabilities);
  const selectedReasoningEffort = boundedReasoningEffort(policy.reasoning_effort, tier.ai_max_reasoning_effort);
  const candidates = [primary, fallback].filter(Boolean).filter((model, index, all) =>
    all.findIndex((candidate) => candidate.id === model.id) === index
  ).filter((model) => modelSupports(model, requiredCapabilities) && supportsReasoningEffort(model, selectedReasoningEffort));
  if (!candidates.length && mode !== 'manual') throw new Error(`Les modèles IA de la politique ${policy.id} sont indisponibles`);
  if (mode === 'manual' && tier.ai_allow_manual_model && request.requestedModelId
      && ![policy.primary_model_id, policy.fallback_model_id].includes(request.requestedModelId)) {
    throw new Error('Modèle non autorisé pour cette fonctionnalité');
  }
  const unorderedModels = mode === 'manual'
    ? [await loadManualModel(supabase, tier, request.requestedModelId)]
    : candidates;
  if (!unorderedModels.every((model) => supportsReasoningEffort(model, selectedReasoningEffort))) {
    throw new Error('Le modèle demandé exige un effort de raisonnement supérieur au plan');
  }
  const telemetry = mode === 'performance'
    ? await loadModelTelemetry(supabase, unorderedModels.map((model) => model.id))
    : new Map<string, ModelTelemetry>();
  const models = orderModels(unorderedModels, mode, request.requestedModelId, telemetry);
  if (!models.every((model) => modelSupports(model, requiredCapabilities))) {
    throw new Error('Le modèle demandé ne possède pas les capacités requises');
  }
  return {
    tier: tier.name, taskType: request.taskType, complexity: request.complexity,
    tierId: tier.id,
    reasoningEffort: selectedReasoningEffort,
    maxOutputTokens: policy.max_output_tokens,
    models,
    policyId: policy.id,
    routingMode: mode,
    maxCostUsdMicros: policy.max_cost_usd_micros == null ? null : Number(policy.max_cost_usd_micros),
    requiredCapabilities,
  };
}
