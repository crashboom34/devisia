import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import { isProviderConfigured, listAccessibleOpenAiModels } from "../_shared/ai-provider.ts";

import { verifyOpenRouterKey } from "./connection.ts";
import { inspectCatalog } from "./inspect-catalog.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, apikey, x-client-info, Idempotency-Key",
  "Content-Type": "application/json",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers });
}

function displayName(modelId: string): string {
  return modelId.split("-").map((part) => part.toUpperCase() === "GPT" ? "GPT" : part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}

async function persistConnection(supabase: ReturnType<typeof createClient<any>>, provider: "openai" | "openrouter", values: {
  status: "connected" | "error";
  checkedAt: string;
  latencyMs: number;
  errorCode?: string | null;
  errorMessage?: string | null;
}) {
  const { error } = await supabase.from("ai_providers").update({
    connection_status: values.status,
    last_checked_at: values.checkedAt,
    last_latency_ms: values.latencyMs,
    last_error_code: values.errorCode || null,
    last_error_message: values.errorMessage || null,
  }).eq("key", provider);
  return !error;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 200, headers });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const bearer = request.headers.get("Authorization");
  if (!url || !serviceKey) return json({ error: "Configuration indisponible" }, 503);
  if (!bearer?.startsWith("Bearer ")) return json({ error: "Authentification requise" }, 401);

  const supabase = createClient(url, serviceKey);
  const { data: { user }, error: authError } = await supabase.auth.getUser(bearer.slice(7));
  if (authError || !user) return json({ error: "Authentification requise" }, 401);
  const { data: admin, error: adminError } = await supabase.from("admin_users")
    .select("id, role").eq("user_id", user.id).maybeSingle();
  if (adminError || admin?.role !== "super_admin") return json({ error: "Accès Super Administrateur requis" }, 403);

  let action: unknown;
  let provider: unknown;
  try {
    const body = await request.json();
    action = body?.action;
    provider = body?.provider;
  } catch {
    return json({ error: "Requête invalide" }, 400);
  }
  if (action === "inspect_catalog") {
    if (provider !== undefined) return json({ error: "Action ou fournisseur invalide" }, 400);
    try {
      return json(await inspectCatalog(supabase));
    } catch (error) {
      console.error("inspect_catalog", error instanceof Error ? error.message : "unknown");
      return json({ error: "Inspection du catalogue indisponible" }, 503);
    }
  }
  provider ??= "openai";
  if ((provider !== "openai" && provider !== "openrouter")
    || (action !== "test_connection" && !(action === "sync_models" && provider === "openai"))) {
    return json({ error: "Action ou fournisseur invalide" }, 400);
  }
  const diagnosticWriteFailed = () => json({ error: "Enregistrement du diagnostic indisponible" }, 503);
  if (!isProviderConfigured(provider)) {
    const checkedAt = new Date().toISOString();
    if (!await persistConnection(supabase, provider, {
      status: "error", checkedAt, latencyMs: 0,
      errorCode: "provider_not_configured", errorMessage: "Clé fournisseur non configurée",
    })) return diagnosticWriteFailed();
    return json({ ok: false, provider, configured: false, checkedAt, errorCode: "provider_not_configured" }, 503);
  }
  const startedAt = Date.now();
  try {
    if (provider === "openrouter") {
      await verifyOpenRouterKey(Deno.env.get("OPENROUTER_API_KEY")!.trim());
      const checkedAt = new Date().toISOString();
      const latencyMs = Date.now() - startedAt;
      if (!await persistConnection(supabase, provider, { status: "connected", checkedAt, latencyMs })) return diagnosticWriteFailed();
      return json({ ok: true, provider, configured: true, checkedAt, latencyMs });
    }
    const accessible = (await listAccessibleOpenAiModels()).filter((id) => /^gpt-/i.test(id));
    const checkedAt = new Date().toISOString();
    if (action === "test_connection") {
      if (!await persistConnection(supabase, provider, {
        status: "connected", checkedAt, latencyMs: Date.now() - startedAt,
      })) return diagnosticWriteFailed();
      return json({
        ok: true, provider: "openai", configured: true,
        latencyMs: Date.now() - startedAt, checkedAt,
        projectId: Deno.env.get("OPENAI_PROJECT_ID")?.trim() || null,
        projectConfigured: Boolean(Deno.env.get("OPENAI_PROJECT_ID")?.trim()),
        organizationConfigured: Boolean(Deno.env.get("OPENAI_ORG_ID")?.trim()),
        accessibleModelCount: accessible.length,
      });
    }

    const { data: existing, error: readError } = await supabase.from("ai_models")
      .select("id, model_id, is_active, catalog_category").eq("provider", "openai");
    if (readError) throw readError;
    const accessibleSet = new Set(accessible);
    const existingById = new Map((existing || []).map((model) => [model.model_id, model]));
    let updated = 0;
    for (const modelId of accessible) {
      const current = existingById.get(modelId);
      if (current) {
        const { error } = await supabase.from("ai_models").update({
          availability: "available", last_discovered_at: checkedAt,
        }).eq("id", current.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("ai_models").insert({
          provider: "openai", model_id: modelId, display_name: displayName(modelId),
          description: "Modèle découvert via l’API OpenAI. Capacités et tarifs à vérifier avant activation.",
          availability: "available", last_discovered_at: checkedAt, is_active: false,
          catalog_category: "experimental",
          input_cost_usd_per_million: null, cached_input_cost_usd_per_million: null,
          output_cost_usd_per_million: null,
        });
        if (error && error.code !== "23505") throw error;
      }
      updated++;
    }
    const unavailable = (existing || []).filter((model) => !accessibleSet.has(model.model_id));
    for (const model of unavailable) {
      const { error } = await supabase.from("ai_models").update({
        availability: "unavailable", is_active: false, last_discovered_at: checkedAt,
      }).eq("id", model.id);
      if (error) throw error;
      updated++;
    }
    if (!await persistConnection(supabase, provider, {
      status: "connected", checkedAt, latencyMs: Date.now() - startedAt,
    })) return diagnosticWriteFailed();
    return json({
      ok: true, provider: "openai", configured: true,
      discovered: accessible.length, updated,
      checkedAt, latencyMs: Date.now() - startedAt,
      models: accessible.map((modelId) => ({ modelId, available: true })),
      archivedProtected: (existing || []).filter((model) => model.catalog_category === "archived").length,
    });
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number(error.status) : undefined;
    const checkedAt = new Date().toISOString();
    const errorCode = status === 401 ? "authentication_error" : status === 403 ? "permission_denied"
      : status === 429 ? "rate_limited" : "connection_failed";
    if (!await persistConnection(supabase, provider, {
      status: "error", checkedAt, latencyMs: Date.now() - startedAt,
      errorCode, errorMessage: errorCode === "authentication_error" ? "Authentification fournisseur refusée"
        : errorCode === "permission_denied" ? "Permissions fournisseur insuffisantes"
        : errorCode === "rate_limited" ? "Limite fournisseur atteinte" : "Connexion fournisseur indisponible",
    })) return diagnosticWriteFailed();
    return json({
      ok: false, provider, configured: true,
      checkedAt, latencyMs: Date.now() - startedAt, errorCode,
    }, status === 401 ? 401 : status === 403 ? 403 : status === 429 ? 429 : 503);
  }
});
