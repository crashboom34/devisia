export interface AiCostModel {
  cost_per_1m_tokens_input?: number | string | null;
  cost_per_1m_tokens_output?: number | string | null;
  cost_per_1m_cached_input?: number | string | null;
  cost_per_1k_tokens_input?: number | string | null;
  cost_per_1k_tokens_output?: number | string | null;
  input_cost_usd_per_million?: number | string | null;
  cached_input_cost_usd_per_million?: number | string | null;
  output_cost_usd_per_million?: number | string | null;
  context_window_tokens?: number | string | null;
  provider?: string | null;
  model_id?: string | null;
  pricing_verified_at?: string | null;
  metadata_source?: string | null;
}

export interface AiTokenUsage {
  tokensInput: number;
  tokensOutput: number;
  tokensCached?: number;
  tokensReasoning?: number;
  tokensWritten30m?: number;
}

export class AiBudgetError extends Error {
  constructor(public readonly code: string) {
    super('Budget IA indisponible');
    this.name = 'AiBudgetError';
  }
}

function perMillion(model: AiCostModel, field: keyof AiCostModel, legacy: keyof AiCostModel): number {
  const current = Number(model[field] || 0);
  return current > 0 ? current : Number(model[legacy] || 0) * 1000;
}

export function calculateAiCostMicros(model: AiCostModel, usage: AiTokenUsage): number {
  const cached = Math.min(Math.max(0, usage.tokensCached || 0), Math.max(0, usage.tokensInput));
  const uncached = Math.max(0, usage.tokensInput - cached);
  const inputPrice = Number(model.input_cost_usd_per_million ?? perMillion(model, "cost_per_1m_tokens_input", "cost_per_1k_tokens_input"));
  const outputPrice = Number(model.output_cost_usd_per_million ?? perMillion(model, "cost_per_1m_tokens_output", "cost_per_1k_tokens_output"));
  const cachePrice = Number(model.cached_input_cost_usd_per_million ?? model.cost_per_1m_cached_input ?? inputPrice);
  const written = Math.min(uncached, Math.max(0, usage.tokensWritten30m || 0));
  return Math.max(0, Math.ceil((uncached - written) * inputPrice + written * inputPrice * 1.25 + cached * cachePrice + Math.max(0, usage.tokensOutput) * outputPrice));
}

export function hasUsableAiPricing(model: AiCostModel): boolean {
  const input = Number(model.input_cost_usd_per_million ?? Number(model.cost_per_1k_tokens_input || 0) * 1000);
  const output = Number(model.output_cost_usd_per_million ?? Number(model.cost_per_1k_tokens_output || 0) * 1000);
  if (model.provider === 'openrouter' && model.model_id?.endsWith(':free')) return input === 0 && output === 0;
  if (!(input > 0) || !(output > 0)) return false;
  if (model.provider === 'openai') return Boolean(model.pricing_verified_at && model.metadata_source);
  return true;
}

export function estimateAiRequest(model: AiCostModel, serializedPayload: string, maxOutputTokens: number) {
  const payloadBytes = new TextEncoder().encode(serializedPayload).byteLength;
  const estimatedInputTokens = Math.max(1, payloadBytes + 1024);
  const contextWindow = Math.min(Number(model.context_window_tokens || 250_000), 250_000);
  if (estimatedInputTokens + maxOutputTokens > contextWindow) throw new Error("Contexte IA trop volumineux");
  const baseCost = calculateAiCostMicros(model, {
    tokensInput: estimatedInputTokens,
    tokensOutput: maxOutputTokens,
  });
  return {
    estimatedInputTokens,
    estimatedTokens: estimatedInputTokens + maxOutputTokens,
    estimatedCostUsdMicros: Math.ceil(baseCost * 2.5),
  };
}

export async function reserveAiBudget(supabase: any, params: {
  requestId: string;
  organizationId: string;
  userId: string;
  tierId: string;
  featureKey: string;
  modelId: string;
  policyId?: string;
  estimatedCostUsdMicros: number;
  estimatedTokens: number;
}) {
  const { data, error } = await supabase.rpc("reserve_ai_budget", {
    p_request_id: params.requestId,
    p_organization_id: params.organizationId,
    p_user_id: params.userId,
    p_tier_id: params.tierId,
    p_feature_key: params.featureKey,
    p_model_id: params.modelId,
    p_estimated_cost_usd_micros: params.estimatedCostUsdMicros,
    p_estimated_tokens: params.estimatedTokens,
    p_policy_id: params.policyId || null,
    p_ttl_seconds: 300,
  });
  if (error?.code === '42501' && error.message === 'AI policy mismatch') {
    throw new AiBudgetError('AI_POLICY_CHANGED');
  }
  if (error) throw new AiBudgetError('AI_BUDGET_RPC_ERROR');
  if (data?.allowed === false) throw new AiBudgetError(String(data.code || 'AI_BUDGET_DENIED'));
  if (!data?.reservation_id) throw new AiBudgetError('AI_BUDGET_DENIED');
  if (!data.idempotent && data.status !== "reserved") throw new Error("Budget IA atteint");
  return data as { reservation_id: string; idempotent?: boolean };
}

export async function finalizeAiUsage(supabase: any, params: {
  reservationId: string;
  status: string;
  providerKey: string;
  providerRequestId: string | null;
  usage: AiTokenUsage;
  actualCostUsdMicros: number;
  latencyMs: number;
  errorCode?: string | null;
  errorMessage?: string | null;
  routingMode?: string;
}) {
  const { error } = await supabase.rpc("finalize_ai_usage", {
    p_reservation_id: params.reservationId,
    p_status: params.status,
    p_provider_key: params.providerKey,
    p_provider_request_id: params.providerRequestId,
    p_input_tokens: params.usage.tokensInput,
    p_output_tokens: params.usage.tokensOutput,
    p_cached_input_tokens: params.usage.tokensCached || 0,
    p_reasoning_tokens: params.usage.tokensReasoning || 0,
    p_actual_cost_usd_micros: params.actualCostUsdMicros,
    p_latency_ms: params.latencyMs,
    p_error_code: params.errorCode || null,
    p_error_message: params.errorMessage || null,
    p_routing_mode: params.routingMode || "automatic",
  });
  if (error) throw new Error("Réconciliation du budget IA impossible");
}

export async function releaseAiBudget(supabase: any, reservationId: string, reason: string) {
  await supabase.rpc("release_ai_budget", { p_reservation_id: reservationId, p_reason: reason });
}
