import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const controlCenter = readFileSync('app/admin/ai/page.tsx', 'utf8');
const legacyModels = readFileSync('app/admin/models/page.tsx', 'utf8');
const legacySubscriptions = readFileSync('app/admin/subscriptions/page.tsx', 'utf8');
const diagnosticFunction = readFileSync('supabase/functions/admin-ai-control/index.ts', 'utf8');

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

  it('keeps the OpenAI credential server-side', () => {
    expect(controlCenter).not.toContain('OPENAI_API_KEY');
    expect(diagnosticFunction).not.toMatch(/apiKey\s*:/);
    expect(diagnosticFunction).not.toMatch(/OPENAI_API_KEY[^\n]*return/);
  });

  it('offers read-only OpenRouter diagnostics without model synchronization', () => {
    expect(controlCenter).toContain("body: { action, provider }");
    expect(controlCenter).toContain("provider.key === 'openai' || provider.key === 'openrouter'");
    expect(controlCenter).toContain("provider.key === 'openai' && <Button");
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
