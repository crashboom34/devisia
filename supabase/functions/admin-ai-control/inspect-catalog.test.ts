import assert from "node:assert/strict";
import { summarizeCatalogInspection } from "./inspect-catalog.ts";

Deno.test("résume uniquement les compteurs du pré-archivage", () => {
  const result = summarizeCatalogInspection(true, [
    { id: "model-1", is_active: true, availability: "available", catalog_category: "operational", is_default: false },
    { id: "model-2", is_active: false, availability: "unavailable", catalog_category: "archived", is_default: true },
  ], {
    tierAllowlist: 2,
    policyPrimary: 1,
    policyFallback: 1,
    tierDefault: 0,
    tierPremium: 1,
    userPreferences: 0,
    legacyUserPreferences: 0,
    activeApiKeys: 0,
    reservedBudgets: 0,
  }, "2026-12-14T15:00:00.000Z");

  assert.deepEqual(result, {
    ok: true,
    action: "inspect_catalog",
    checkedAt: "2026-12-14T15:00:00.000Z",
    emergencyStop: true,
    archiveCandidates: { expected: 6, present: 2, active: 1, available: 1, operational: 1, defaults: 1 },
    references: {
      tierAllowlist: 2,
      policyPrimary: 1,
      policyFallback: 1,
      tierDefault: 0,
      tierPremium: 1,
      userPreferences: 0,
      legacyUserPreferences: 0,
      activeApiKeys: 0,
      reservedBudgets: 0,
      total: 5,
    },
  });
});

Deno.test("refuse un compteur incomplet ou invalide", () => {
  assert.throws(() => summarizeCatalogInspection(true, [], {
    tierAllowlist: -1,
    policyPrimary: 0,
    policyFallback: 0,
    tierDefault: 0,
    tierPremium: 0,
    userPreferences: 0,
    legacyUserPreferences: 0,
    activeApiKeys: 0,
    reservedBudgets: 0,
  }), /catalog_count_unavailable/);
});
