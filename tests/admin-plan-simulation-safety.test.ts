import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const dashboard = readFileSync('app/dashboard/page.tsx', 'utf8');
const administration = readFileSync('app/admin/page.tsx', 'utf8');
const preview = readFileSync('components/AdminPlanPreview.tsx', 'utf8');
const legacyAdapter = readFileSync('components/AdminPlanSimulator.tsx', 'utf8');
const hotfixPath = 'supabase/hotfixes/20261216_neutralize_switch_admin_plan.review.sql';
const hotfix = readFileSync(hotfixPath, 'utf8');
const migrationProfiles = readFileSync('scripts/backup/migration_profiles.json', 'utf8');

describe('aperçu administrateur des offres', () => {
  it('retire le simulateur mutateur du dashboard', () => {
    expect(dashboard).not.toContain('AdminPlanSimulator');
    expect(dashboard).not.toContain('Simuler une offre');
    expect(dashboard).not.toContain('showPlan');
    expect(dashboard).not.toContain('switch_admin_plan');
  });

  it('réserve les trois aperçus en lecture seule à la Super Administration', () => {
    expect(administration).toMatch(/Aperçu des offres[^\n]+#simulation[^\n]+true/);
    expect(administration).toContain("panel === 'simulation' && isSuper && <AdminPlanPreview />");
    for (const tier of ['Starter', 'Business', 'Pro']) {
      expect(preview).toContain(`Aperçu ${tier}`);
    }
    expect(preview).toContain('Lecture seule');
    expect(preview).toContain(".rpc('list_commercial_access_admin')");
    expect(preview).not.toContain('switch_admin_plan');
    expect(preview).not.toMatch(/\.(insert|update|upsert|delete)\s*\(/);
  });

  it('conserve un adaptateur historique sans aucun appel mutateur', () => {
    expect(legacyAdapter).not.toContain('switch_admin_plan');
    expect(legacyAdapter).not.toMatch(/\.rpc\s*\(/);
  });
});

describe('hotfix serveur hors registre', () => {
  it('est explicitement séparé des migrations V1.3.8', () => {
    expect(hotfixPath).not.toContain('supabase/migrations/');
    expect(migrationProfiles).not.toContain('20261216');
    expect(hotfix).toContain('DO NOT APPLY WITHOUT EXPLICIT AUTHORIZATION');
  });

  it('neutralise le corps et tous les rôles Data API', () => {
    expect(hotfix).toContain('PLAN_PREVIEW_READ_ONLY');
    expect(hotfix).toContain('748e0f0b3adb20c7822fb889fc0b6432f49994895d9436980020bf03ff89096c');
    expect(hotfix).toContain('switch_admin_plan_overload_count');
    expect(hotfix).toContain('HOTFIX_POSTCONDITION_FAILED');
    expect(hotfix).toContain('REVOKE EXECUTE ON FUNCTION public.switch_admin_plan(uuid, text)');
    expect(hotfix).toContain('FROM PUBLIC, anon, authenticated, service_role');
    expect(hotfix).not.toMatch(/\b(insert|update|delete|merge)\s+(into\s+|from\s+)?public\.user_subscriptions\b/i);
  });
});
