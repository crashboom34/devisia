import type { SupabaseClient } from "npm:@supabase/supabase-js@2.58.0";

export const ARCHIVE_CANDIDATES = [
  "openai/gpt-4.1",
  "openai/gpt-4.1-mini",
  "openai/gpt-5.6-luna",
  "openai/gpt-5.6-terra",
  "openai/gpt-5.6-sol",
  "mistralai/mistral-large-2",
] as const;

interface CandidateModelRow {
  id: string;
  is_active: boolean;
  availability: string;
  catalog_category: string;
  is_default: boolean;
}

export interface CatalogReferenceCounts {
  tierAllowlist: number;
  policyPrimary: number;
  policyFallback: number;
  tierDefault: number;
  tierPremium: number;
  userPreferences: number;
  legacyUserPreferences: number;
  activeApiKeys: number;
  reservedBudgets: number;
}

export interface CatalogInspection {
  ok: true;
  action: "inspect_catalog";
  checkedAt: string;
  emergencyStop: boolean;
  archiveCandidates: {
    expected: number;
    present: number;
    active: number;
    available: number;
    operational: number;
    defaults: number;
  };
  references: CatalogReferenceCounts & { total: number };
}

function safeCount(value: number | null): number {
  if (!Number.isSafeInteger(value) || value === null || value < 0) {
    throw new Error("catalog_count_unavailable");
  }
  return value;
}

async function exactCount(query: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> {
  const { count, error } = await query;
  if (error) throw new Error("catalog_reference_read_failed");
  return safeCount(count);
}

export function summarizeCatalogInspection(
  emergencyStop: boolean,
  models: CandidateModelRow[],
  references: CatalogReferenceCounts,
  checkedAt = new Date().toISOString(),
): CatalogInspection {
  const values = Object.values(references).map((value) => safeCount(value));
  return {
    ok: true,
    action: "inspect_catalog",
    checkedAt,
    emergencyStop,
    archiveCandidates: {
      expected: ARCHIVE_CANDIDATES.length,
      present: models.length,
      active: models.filter((model) => model.is_active).length,
      available: models.filter((model) => model.availability === "available").length,
      operational: models.filter((model) => model.catalog_category === "operational").length,
      defaults: models.filter((model) => model.is_default).length,
    },
    references: { ...references, total: values.reduce((sum, value) => sum + value, 0) },
  };
}

export async function inspectCatalog(supabase: SupabaseClient): Promise<CatalogInspection> {
  const [{ data: settings, error: settingsError }, { data: models, error: modelsError }] = await Promise.all([
    supabase.from("ai_system_settings").select("emergency_stop").eq("id", true).maybeSingle(),
    supabase.from("ai_models")
      .select("id, is_active, availability, catalog_category, is_default")
      .eq("provider", "openrouter")
      .in("model_id", [...ARCHIVE_CANDIDATES]),
  ]);
  if (settingsError || typeof settings?.emergency_stop !== "boolean") {
    throw new Error("catalog_settings_read_failed");
  }
  if (modelsError || !Array.isArray(models)) throw new Error("catalog_models_read_failed");

  const candidateIds = models.map((model) => model.id);
  const countByIds = (table: string, column: string) => candidateIds.length === 0
    ? Promise.resolve(0)
    : exactCount(supabase.from(table).select(column, { count: "exact", head: true }).in(column, candidateIds));

  const [
    tierAllowlist,
    policyPrimary,
    policyFallback,
    tierDefault,
    tierPremium,
    userPreferences,
    legacyUserPreferences,
    activeApiKeys,
    reservedBudgets,
  ] = await Promise.all([
    countByIds("subscription_tier_ai_models", "model_id"),
    countByIds("plan_ai_policies", "primary_model_id"),
    countByIds("plan_ai_policies", "fallback_model_id"),
    countByIds("subscription_tiers", "ai_model_id"),
    countByIds("subscription_tiers", "ai_premium_model_id"),
    countByIds("ai_user_preferences", "preferred_model_id"),
    countByIds("user_preferences", "preferred_model_id"),
    exactCount(supabase.from("api_keys").select("model_id", { count: "exact", head: true })
      .eq("provider", "openrouter").eq("is_active", true).in("model_id", [...ARCHIVE_CANDIDATES])),
    candidateIds.length === 0 ? Promise.resolve(0) : exactCount(
      supabase.from("ai_budget_reservations").select("model_id", { count: "exact", head: true })
        .eq("status", "reserved").in("model_id", candidateIds),
    ),
  ]);

  return summarizeCatalogInspection(settings.emergency_stop, models, {
    tierAllowlist,
    policyPrimary,
    policyFallback,
    tierDefault,
    tierPremium,
    userPreferences,
    legacyUserPreferences,
    activeApiKeys,
    reservedBudgets,
  });
}
