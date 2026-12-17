import OpenAI from "npm:openai@7.65.0";
import { shouldFallbackAiProvider } from "./ai-usage.ts";

export type AiProviderKey = "openai" | "openrouter";

export interface AiProviderModel {
  id: string;
  provider: string;
  model_id: string;
  display_name: string;
  reasoning_efforts?: string[] | null;
  max_output_tokens?: number | null;
  capabilities?: Record<string, unknown> | null;
}

export interface AiProviderRequest {
  instructions: string;
  input: string;
  maxOutputTokens: number;
  reasoningEffort?: string;
  temperature?: number;
  responseFormat?: {
    type: "json_schema";
    json_schema: { name: string; strict?: boolean; schema: Record<string, unknown> };
  };
  timeoutMs?: number;
}

export interface AiProviderResult {
  content: string;
  providerRequestId: string | null;
  tokensInput: number;
  tokensOutput: number;
  tokensCached: number;
  tokensReasoning: number;
  tokensWritten30m?: number;
  usageReported?: boolean;
}

export class AiProviderError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status?: number,
    public readonly retryable = false,
    public readonly dispatched = false,
    public readonly usage?: AiProviderResult,
    public readonly definiteRejection = false,
  ) {
    super(message);
    this.name = "AiProviderError";
  }
}

function normalizedProvider(model: AiProviderModel): AiProviderKey {
  const provider = (model.provider || "").toLowerCase();
  if (provider === "openai" || provider === "openrouter") return provider;
  throw new AiProviderError("Fournisseur IA non autorisé", "provider_not_allowed");
}

function apiModelId(model: AiProviderModel): string {
  const value = (model.model_id || "").trim();
  if (!value) throw new AiProviderError("Modèle IA invalide", "model_invalid");
  if (normalizedProvider(model) === "openai") return value.replace(/^openai\//, "");
  return value;
}

export function openAiClient(apiKey: string): OpenAI {
  return new OpenAI({
    apiKey,
    baseURL: "https://api.openai.com/v1",
    project: Deno.env.get("OPENAI_PROJECT_ID")?.trim() || undefined,
    organization: Deno.env.get("OPENAI_ORG_ID")?.trim() || undefined,
    maxRetries: 0,
    timeout: 30_000,
    logLevel: "off",
  });
}

function providerKey(provider: AiProviderKey): string {
  const key = provider === "openai"
    ? Deno.env.get("OPENAI_API_KEY")
    : Deno.env.get("OPENROUTER_API_KEY");
  if (!key?.trim()) throw new AiProviderError("Service IA momentanément indisponible", "provider_not_configured");
  return key.trim();
}

function reasoningEffort(value?: string): "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | undefined {
  return ["none", "minimal", "low", "medium", "high", "xhigh", "max"].includes(value || "")
    ? value as "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max"
    : undefined;
}

function isDefinitePreInferenceRejection(status?: number): boolean {
  return status !== undefined && [400, 401, 402, 403, 404, 413, 415, 422, 429].includes(status);
}

async function callOpenAi(
  model: AiProviderModel,
  request: AiProviderRequest,
  key: string,
): Promise<AiProviderResult> {
  try {
    const format = request.responseFormat?.json_schema;
    const response = await openAiClient(key).responses.create({
      model: apiModelId(model),
      instructions: request.instructions,
      input: request.input,
      max_output_tokens: request.maxOutputTokens,
      reasoning: reasoningEffort(request.reasoningEffort)
        ? { effort: reasoningEffort(request.reasoningEffort) }
        : undefined,
      text: format ? {
        format: {
          type: "json_schema",
          name: format.name,
          strict: format.strict ?? true,
          schema: format.schema,
        },
      } : undefined,
      store: false,
      service_tier: "default",
      prompt_cache_options: { mode: "explicit" },
    } as any);
    if (response.status !== "completed" || !response.output_text) {
      const usage = response.usage ? {
        content: response.output_text || "",
        providerRequestId: response._request_id || response.id || null,
        tokensInput: Number(response.usage?.input_tokens || 0),
        tokensOutput: Number(response.usage?.output_tokens || 0),
        tokensCached: Number(response.usage?.input_tokens_details?.cached_tokens || 0),
        tokensReasoning: Number(response.usage?.output_tokens_details?.reasoning_tokens || 0),
        usageReported: true,
      } : undefined;
      const incompleteReason = String((response as any).incomplete_details?.reason || '').toLowerCase();
      const refused = incompleteReason === 'content_filter'
        || (Array.isArray((response as any).output) && (response as any).output.some((item: any) =>
          Array.isArray(item?.content) && item.content.some((content: any) => content?.type === 'refusal')
        ));
      throw new AiProviderError(
        refused ? "Demande refusée par le fournisseur IA" : "Réponse IA incomplète",
        refused ? "provider_refusal" : "incomplete_response",
        undefined,
        !refused,
        true,
        usage,
      );
    }
    return {
      content: response.output_text,
      providerRequestId: response._request_id || response.id || null,
      tokensInput: Number(response.usage?.input_tokens || 0),
      tokensOutput: Number(response.usage?.output_tokens || 0),
      tokensCached: Number(response.usage?.input_tokens_details?.cached_tokens || 0),
      tokensReasoning: Number(response.usage?.output_tokens_details?.reasoning_tokens || 0),
      usageReported: Boolean(response.usage),
    };
  } catch (error) {
    if (error instanceof AiProviderError) throw error;
    const status = typeof error === "object" && error && "status" in error ? Number(error.status) : undefined;
    const providerCode = typeof error === "object" && error && "code" in error ? String(error.code || "") : "";
    const code = providerCode === "credit_balance_exhausted" || providerCode === "insufficient_quota"
      ? "credit_balance_exhausted"
      : status === 401 ? "authentication_error"
      : status === 429 ? "rate_limited"
      : status && status >= 500 ? "provider_unavailable"
      : "provider_error";
    throw new AiProviderError(
      "Appel OpenAI impossible",
      code,
      status,
      shouldFallbackAiProvider(status, code),
      true,
      undefined,
      isDefinitePreInferenceRejection(status),
    );
  }
}

async function callOpenRouter(
  model: AiProviderModel,
  request: AiProviderRequest,
  key: string,
): Promise<AiProviderResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), request.timeoutMs || 30_000);
  try {
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "HTTP-Referer": Deno.env.get("SUPABASE_URL") || "https://devisia.app",
        "X-Title": "Devisia",
      },
      body: JSON.stringify({
        model: apiModelId(model),
        messages: [
          { role: "system", content: request.instructions },
          { role: "user", content: request.input },
        ],
        temperature: request.temperature,
        max_tokens: request.maxOutputTokens,
        reasoning: reasoningEffort(request.reasoningEffort)
          ? { effort: reasoningEffort(request.reasoningEffort) }
          : undefined,
        response_format: request.responseFormat,
      }),
    });
    if (!response.ok) {
      await response.text();
      throw new AiProviderError(
        "Appel OpenRouter impossible",
        response.status === 429 ? "rate_limited" : response.status === 401 ? "authentication_error" : "provider_error",
        response.status,
        shouldFallbackAiProvider(response.status, response.status === 429 ? "rate_limited" : undefined),
        true,
        undefined,
        isDefinitePreInferenceRejection(response.status),
      );
    }
    const payload = await response.json();
    const usage = payload.usage || {};
    return {
      content: String(payload.choices?.[0]?.message?.content || ""),
      providerRequestId: response.headers.get("x-request-id") || payload.id || null,
      tokensInput: Number(usage.prompt_tokens || usage.input_tokens || 0),
      tokensOutput: Number(usage.completion_tokens || usage.output_tokens || 0),
      tokensCached: Number(usage.prompt_tokens_details?.cached_tokens || 0),
      tokensReasoning: Number(usage.completion_tokens_details?.reasoning_tokens || 0),
      usageReported: Boolean(payload.usage),
    };
  } catch (error) {
    if (error instanceof AiProviderError) throw error;
    const timedOut = controller.signal.aborted;
    throw new AiProviderError(
      timedOut ? "Délai du fournisseur IA dépassé" : "Appel OpenRouter impossible",
      timedOut ? "timeout" : "provider_error",
      undefined,
      false,
      true,
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function callAiProvider(model: AiProviderModel, request: AiProviderRequest): Promise<AiProviderResult> {
  const provider = normalizedProvider(model);
  const effortOrder = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
  const allowedEfforts = Array.isArray(model.reasoning_efforts) ? model.reasoning_efforts : [];
  const legacyReasoning = model.provider === 'openrouter' && model.capabilities?.reasoning === true;
  const requestedIndex = effortOrder.indexOf(request.reasoningEffort || "");
  const authorizedEfforts = allowedEfforts.length && requestedIndex >= 0
    ? [...allowedEfforts].filter((effort) => effortOrder.indexOf(effort) <= requestedIndex)
      .sort((a, b) => effortOrder.indexOf(b) - effortOrder.indexOf(a))
    : [];
  if (allowedEfforts.length && requestedIndex >= 0 && !authorizedEfforts.length) {
    throw new AiProviderError(
      "Effort de raisonnement incompatible avec le plan",
      "reasoning_effort_unsupported",
      undefined,
      true,
      false,
    );
  }
  const boundedEffort = allowedEfforts.length && requestedIndex >= 0
    ? authorizedEfforts[0]
    : legacyReasoning ? request.reasoningEffort : undefined;
  const key = providerKey(provider);
  const effectiveRequest = {
    ...request,
    reasoningEffort: boundedEffort,
    maxOutputTokens: Math.min(request.maxOutputTokens, Number(model.max_output_tokens || request.maxOutputTokens)),
  };
  return provider === "openai"
    ? callOpenAi(model, effectiveRequest, key)
    : callOpenRouter(model, effectiveRequest, key);
}

export function isProviderConfigured(provider: AiProviderKey): boolean {
  const variable = provider === "openai" ? "OPENAI_API_KEY" : "OPENROUTER_API_KEY";
  return Boolean(Deno.env.get(variable)?.trim());
}

export async function listAccessibleOpenAiModels(): Promise<string[]> {
  const client = openAiClient(providerKey("openai"));
  const ids: string[] = [];
  for await (const model of client.models.list()) ids.push(model.id);
  return ids.sort();
}
