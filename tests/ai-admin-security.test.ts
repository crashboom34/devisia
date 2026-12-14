import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const controlCenter = readFileSync('app/admin/ai/page.tsx', 'utf8');
const legacyModels = readFileSync('app/admin/models/page.tsx', 'utf8');
const legacySubscriptions = readFileSync('app/admin/subscriptions/page.tsx', 'utf8');
const diagnosticFunction = readFileSync('supabase/functions/admin-ai-control/index.ts', 'utf8');
const catalogInspection = readFileSync('supabase/functions/admin-ai-control/inspect-catalog.ts', 'utf8');
const catalogMigration = readFileSync('supabase/migrations/20261214080000_ai_model_catalog_categories.sql', 'utf8');

describe('AI administration security boundaries', () => {
  it('requires the super administrator role in the UI and Edge Function', () => {
    expect(controlCenter).toContain('requireSuperAdmin: true');
    expect(diagnosticFunction).toContain('admin?.role !== "super_admin"');
  });

  it('never selects every ai_models column from the authenticated browser', () => {
    for (const source of [controlCenter, legacyModels, legacySubscriptions]) {
      expect(source).not.toMatch(/from\(['"]ai_models['"]\)[\s\S]{0,100}select\(['"]\*['"]\)/);
    }
  });

  it('consolidates legacy assignment and model URLs in the audited administrator centre', () => {
    expect(legacyModels).toContain("redirect('/admin/ai#modeles')");
    expect(legacySubscriptions).toContain('/admin/ai#abonnements');
    expect(legacySubscriptions).not.toContain('set_subscription_tier_model');
    expect(legacySubscriptions).not.toContain("from('ai_models')");
    expect(legacySubscriptions).not.toContain('formData.ai_model_id');
    expect(legacySubscriptions).not.toMatch(/\.update\(\{[^}]*ai_model_id/s);
  });

  it('only adds catalog entries inactive and never exposes physical deletion', () => {
    expect(controlCenter).toContain("catalog_category: 'experimental'");
    expect(controlCenter).toContain('is_active: false');
    expect(controlCenter).not.toMatch(/from\(['"]ai_models['"]\)\.delete\(/);
    expect(catalogMigration).toContain('revoke all on public.ai_models from authenticated');
    expect(catalogMigration).not.toMatch(/grant delete on public\.ai_models to authenticated/);
  });

  it('requires server-side preparation before a new activation', () => {
    expect(catalogMigration).toContain('AI model activation requires attested provider availability');
    expect(catalogMigration).toContain('AI model activation requires sourced metadata, pricing and limits');
    expect(catalogMigration).toContain('AI model activation requires an attested capability profile');
    expect(catalogMigration).toContain('GPT-6.3 Astra activation is not authorized');
    expect(catalogMigration).toContain('Provider discovery fields are server-managed');
    expect(controlCenter).toContain('modelActivationBlockers');
  });

  it('keeps the OpenAI credential server-side', () => {
    expect(controlCenter).not.toContain('OPENAI_API_KEY');
    expect(diagnosticFunction).not.toMatch(/apiKey\s*:/);
    expect(diagnosticFunction).not.toMatch(/OPENAI_API_KEY[^\n]*return/);
  });

  it('offers a bounded read-only catalog inspection before any provider branch', () => {
    expect(diagnosticFunction.indexOf('action === "inspect_catalog"')).toBeGreaterThan(-1);
    expect(diagnosticFunction.indexOf('action === "inspect_catalog"')).toBeLessThan(
      diagnosticFunction.indexOf('isProviderConfigured(provider)'),
    );
    expect(diagnosticFunction).toContain('inspectCatalog(supabase)');
    expect(catalogInspection).toContain('.from("ai_system_settings")');
    expect(catalogInspection).toContain('.from("ai_models")');
    expect(catalogInspection).toContain('.from("api_keys")');
    expect(catalogInspection).toContain('.from("ai_budget_reservations")');
    expect(catalogInspection).not.toContain('OPENAI_API_KEY');
    expect(catalogInspection).not.toContain('OPENROUTER_API_KEY');
    expect(catalogInspection).not.toMatch(/\.insert\(|\.update\(|\.delete\(|\.upsert\(/);
  });

  it('offers read-only OpenRouter diagnostics without model synchronization', () => {
    expect(controlCenter).toContain("body: { action, provider }");
    expect(controlCenter).toContain("provider.key === 'openai' || provider.key === 'openrouter'");
    expect(controlCenter).toContain("provider.key === 'openai' && <Button");
  });

  it('keeps provider synchronization from activating archived or newly discovered models', () => {
    expect(diagnosticFunction).toContain('.select("id, model_id, is_active, catalog_category")');
    expect(diagnosticFunction).toContain('catalog_category: "experimental"');
    expect(diagnosticFunction).toContain('is_active: false');
    expect(diagnosticFunction).not.toMatch(/accessible[\s\S]{0,1600}is_active:\s*true/);
  });

  it('reads and writes tier AI rights through atomic super-admin RPCs', () => {
    expect(controlCenter).toContain("rpc('admin_list_ai_tier_entitlements')");
    expect(controlCenter).toContain("rpc('admin_update_tier_ai_entitlements'");
    expect(controlCenter).not.toContain("from('subscription_tier_ai_models')");
  });

  it('does not present token-derived costs as the OpenAI invoice', () => {
    expect(controlCenter).toContain('Coût facturé vérifié : indisponible');
    expect(controlCenter).toContain('Crédits promotionnels : voir le relevé OpenAI');
    expect(controlCenter).toContain('Marge après coût IA estimée');
    expect(controlCenter).toContain('Taux manuel : 1 EUR en USD');
  });

  it('requires evidence and the audited RPC to reconcile an expired hold', () => {
    expect(controlCenter).toContain("rpc('admin_reconcile_stale_ai_reservation'");
    expect(controlCenter).toContain('3 à 200 caractères sûrs');
    expect(controlCenter).toContain(".eq('status', 'reserved')");
    expect(controlCenter).toContain(".lte('expires_at'");
  });
});
