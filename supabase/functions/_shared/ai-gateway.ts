import { AiBudgetError, calculateAiCostMicros, estimateAiRequest, finalizeAiUsage, hasUsableAiPricing, reserveAiBudget } from "./ai-budget.ts";
import { AiProviderError, callAiProvider, type AiProviderRequest, type AiProviderResult } from "./ai-provider.ts";
import type { AiRoute } from "./ai-router.ts";

export interface AiGatewayContext {
  supabase: any;
  requestId: string;
  organizationId: string;
  userId: string;
  featureKey: string;
  route: AiRoute;
}

export interface AiGatewayResult extends AiProviderResult {
  model: any;
  fallbackUsed: boolean;
  costUsdMicros: number;
  latencyMs: number;
}

export async function executeAiRequest(
  context: AiGatewayContext,
  request: AiProviderRequest,
  validate?: (content: string) => void,
  providerCall: typeof callAiProvider = callAiProvider,
  estimateRequest: typeof estimateAiRequest = estimateAiRequest,
): Promise<AiGatewayResult> {
  let lastError: AiProviderError | null = null;
  let accumulatedCostUsdMicros = 0;
  const models = context.route.routingMode === 'economic'
    ? [...context.route.models].sort((a, b) => {
        const estimateCost = (model: any) => {
          try {
            const modelRequest = {
              ...request,
              maxOutputTokens: Math.min(request.maxOutputTokens, Number(model.max_output_tokens || request.maxOutputTokens)),
            };
            return estimateRequest(model, JSON.stringify(modelRequest), modelRequest.maxOutputTokens).estimatedCostUsdMicros;
          } catch {
            return Number.POSITIVE_INFINITY;
          }
        };
        return estimateCost(a) - estimateCost(b);
      })
    : context.route.models;

  for (const [index, model] of models.entries()) {
    if (!hasUsableAiPricing(model)) {
      lastError = new AiProviderError("Tarification du modèle non vérifiée", "pricing_unverified");
      continue;
    }
    const modelRequest = {
      ...request,
      maxOutputTokens: Math.min(request.maxOutputTokens, Number(model.max_output_tokens || request.maxOutputTokens)),
    };
    let estimate: ReturnType<typeof estimateAiRequest>;
    try {
      estimate = estimateRequest(model, JSON.stringify(modelRequest), modelRequest.maxOutputTokens);
    } catch (error) {
      if (error instanceof Error && error.message === 'Contexte IA trop volumineux') {
        lastError = new AiProviderError('Contexte IA trop volumineux', 'context_window_exceeded', 400);
        continue;
      }
      throw error;
    }
    if (context.route.maxCostUsdMicros !== null
        && accumulatedCostUsdMicros + estimate.estimatedCostUsdMicros > context.route.maxCostUsdMicros) {
      lastError = new AiProviderError("Plafond par requête dépassé", "request_budget_exceeded");
      continue;
    }

    let reservation: { reservation_id: string; idempotent?: boolean };
    try {
      reservation = await reserveAiBudget(context.supabase, {
        requestId: `${context.requestId}:${index}`,
        organizationId: context.organizationId,
        userId: context.userId,
        tierId: context.route.tierId,
        featureKey: context.featureKey,
        modelId: model.id,
        policyId: context.route.policyId,
        estimatedCostUsdMicros: estimate.estimatedCostUsdMicros,
        estimatedTokens: estimate.estimatedTokens,
      });
    } catch (error) {
      if (!(error instanceof AiBudgetError)) throw error;
      lastError = new AiProviderError("Budget ou quota IA atteint", error.code.toLowerCase(), 429);
      if (!['AI_MONTHLY_BUDGET','AI_PLAN_BUDGET','AI_REQUEST_CAP','AI_FEATURE_CALL_CAP','AI_MODEL_UNAVAILABLE','AI_MODEL_NOT_ENTITLED'].includes(error.code)) break;
      continue;
    }
    if (reservation.idempotent) {
      throw new AiProviderError("Requête IA déjà en cours ou terminée", "duplicate_request", 409);
    }

    const startedAt = Date.now();
    let providerResult: AiProviderResult | null = null;
    try {
      const result = await providerCall(model, modelRequest);
      if (result.usageReported === false) {
        throw new AiProviderError("Télémétrie fournisseur manquante", "provider_usage_missing", undefined, false, true);
      }
      providerResult = result;
      try {
        validate?.(result.content);
      } catch {
        const latencyMs = Date.now() - startedAt;
        const costUsdMicros = calculateAiCostMicros(model, result);
        accumulatedCostUsdMicros += costUsdMicros;
        await finalizeAiUsage(context.supabase, {
          reservationId: reservation.reservation_id,
          status: "error",
          providerKey: model.provider,
          providerRequestId: result.providerRequestId,
          usage: result,
          actualCostUsdMicros: costUsdMicros,
          latencyMs,
          errorCode: "invalid_output",
          errorMessage: "Sortie IA invalide",
          routingMode: context.route.routingMode,
        });
        lastError = new AiProviderError("Sortie IA invalide", "invalid_output", undefined, true, true, result);
        // A provider result with usage is already a paid attempt. A second model
        // must require a new, explicit user action rather than an automatic bill.
        break;
      }
      const latencyMs = Date.now() - startedAt;
      const costUsdMicros = calculateAiCostMicros(model, result);
      await finalizeAiUsage(context.supabase, {
        reservationId: reservation.reservation_id,
        status: "success",
        providerKey: model.provider,
        providerRequestId: result.providerRequestId,
        usage: result,
        actualCostUsdMicros: costUsdMicros,
        latencyMs,
        routingMode: context.route.routingMode,
      });
      return { ...result, model, fallbackUsed: index > 0, costUsdMicros: accumulatedCostUsdMicros + costUsdMicros, latencyMs };
    } catch (error) {
      if (providerResult) {
        throw new AiProviderError("Réconciliation du budget IA impossible", "usage_settlement_failed", undefined, false, true, providerResult);
      }
      const providerError = error instanceof AiProviderError
        ? error
        : typeof error === 'object' && error && 'code' in error
          ? new AiProviderError(
              error instanceof Error ? error.message : 'Appel IA impossible',
              String(error.code),
              'status' in error ? Number(error.status) : undefined,
              'retryable' in error && error.retryable === true,
              'dispatched' in error && error.dispatched === true,
              'usage' in error ? error.usage as AiProviderResult : undefined,
              'definiteRejection' in error && error.definiteRejection === true,
            )
          : new AiProviderError("Appel IA impossible", "provider_error");
      if (providerError.dispatched && !providerError.usage && !providerError.definiteRejection) {
        throw providerError;
      }
      const latencyMs = Date.now() - startedAt;
      const usage = providerError.usage || { tokensInput: 0, tokensOutput: 0 };
      const actualCostUsdMicros = providerError.usage
        ? calculateAiCostMicros(model, providerError.usage)
        : 0;
      accumulatedCostUsdMicros += actualCostUsdMicros;
      try {
        await finalizeAiUsage(context.supabase, {
          reservationId: reservation.reservation_id,
          status: providerError.code === "rate_limited" ? "rate_limited"
            : providerError.code === "timeout" ? "timeout" : "error",
          providerKey: model.provider,
          providerRequestId: providerError.usage?.providerRequestId ?? null,
          usage,
          actualCostUsdMicros,
          latencyMs,
          errorCode: providerError.code,
          errorMessage: providerError.message,
          routingMode: context.route.routingMode,
        });
      } catch {
        throw new AiProviderError("Réconciliation du budget IA impossible", "usage_settlement_failed", undefined, false, true, providerError.usage);
      }
      lastError = providerError;
      // Usage proves inference occurred and was settled. Do not silently add a
      // second paid attempt; only definite zero-usage rejections may fallback.
      if (providerError.usage || !providerError.retryable) break;
    }
  }

  throw lastError || new AiProviderError("Aucun modèle IA disponible", "model_unavailable");
}
