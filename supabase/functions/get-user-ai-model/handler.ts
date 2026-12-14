export interface AuthenticatedUser {
  id: string;
}

export interface ScopedSupabaseClient {
  auth: {
    getUser: (token: string) => Promise<{
      data: { user: AuthenticatedUser | null };
      error: unknown;
    }>;
  };
  rpc: (
    name: string,
    parameters: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: unknown }>;
}

export type ScopedClientFactory = (
  authorization: string,
) => ScopedSupabaseClient;

interface ModelRoute {
  model_id: string;
  model_identifier: string;
  provider: string;
  max_tokens: number;
}

const COMMERCIAL_ROUTES: Record<string, string> = {
  "gpt-6-luna": "Offre Starter — IA Devisia",
  "gpt-6.1-terra": "Offre Business — IA Devisia",
  "gpt-6.2-sol": "Offre Pro — IA Devisia",
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-Client-Info, Apikey",
};

const jsonHeaders = {
  ...corsHeaders,
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

export function createGetUserAiModelHandler(
  createScopedClient: ScopedClientFactory,
) {
  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 200, headers: corsHeaders });
    }

    if (request.method !== "GET" && request.method !== "POST") {
      return json({ error: "Méthode refusée" }, 405);
    }

    const authorization = request.headers.get("Authorization")?.trim() ?? "";
    const match = /^Bearer\s+(\S+)$/i.exec(authorization);
    if (!match) return json({ error: "Authentification requise" }, 401);

    try {
      const client = createScopedClient(authorization);
      const { data: authData, error: authError } = await client.auth.getUser(
        match[1],
      );
      if (authError || !authData.user?.id) {
        return json({ error: "Authentification refusée" }, 401);
      }

      const { data, error } = await client.rpc("get_user_ai_model", {
        p_user_id: authData.user.id,
      });
      const model = singleCommercialRoute(data, error);
      if (!model) return json({ error: "Routage IA indisponible" }, 503);

      return json({
        model_id: model.model_id,
        model_identifier: model.model_identifier,
        provider: model.provider,
        max_tokens: model.max_tokens,
        tier_info: COMMERCIAL_ROUTES[model.model_identifier],
      });
    } catch (error) {
      console.error(
        "get-user-ai-model",
        error instanceof Error ? error.name : "unknown",
      );
      return json({ error: "Routage IA indisponible" }, 503);
    }
  };
}

function singleCommercialRoute(
  data: unknown,
  error: unknown,
): ModelRoute | null {
  if (error || !Array.isArray(data) || data.length !== 1) return null;
  const candidate = data[0];
  if (!candidate || typeof candidate !== "object") return null;

  const row = candidate as Record<string, unknown>;
  const modelId = typeof row.model_id === "string" ? row.model_id : "";
  const modelIdentifier = typeof row.model_identifier === "string"
    ? row.model_identifier
    : "";
  const provider = typeof row.provider === "string"
    ? row.provider.toLowerCase()
    : "";
  const maxTokens = Number(row.max_tokens);

  if (
    !isUuid(modelId) || provider !== "openai" ||
    !Object.hasOwn(COMMERCIAL_ROUTES, modelIdentifier) ||
    !Number.isInteger(maxTokens) || maxTokens <= 0 || maxTokens > 2_000_000
  ) return null;

  return {
    model_id: modelId,
    model_identifier: modelIdentifier,
    provider,
    max_tokens: maxTokens,
  };
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    .test(value);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}
