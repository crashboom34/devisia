import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const financialMigrations = [
  '20260928170413_ai_routing_job_costing_foundation',
  '20260928201500_harden_job_costing_tenant_links',
  '20260929064354_add_job_intelligence_history',
  '20260929064443_optimize_job_change_order_policies',
  '20260929072006_preserve_time_entry_hourly_snapshot',
  '20260929174152_organization_entitlements_rpc',
  '20261007060051_team_cost_catalog',
  '20261010143718_guard_quote_cost_alignment_and_totals',
];

describe('persistance atomique des propositions IA', () => {
  const db = new PGlite();
  const ownerId = randomUUID();
  const acceptedProjectId = randomUUID();
  const acceptedSourceId = randomUUID();
  const draftProjectId = randomUUID();
  const draftSourceId = randomUUID();

  beforeAll(async () => {
    await db.exec(readFileSync('tests/fixtures/p0-finance-prerequisites.sql', 'utf8'));

    // Restore legacy columns/defaults present in the real schema but omitted by
    // the deliberately minimal finance fixture.
    await db.exec(readFileSync('supabase/migrations/20251107090910_add_scenario_justification.sql', 'utf8'));
    await db.exec(readFileSync('supabase/migrations/20251107112820_add_quote_regeneration_system_v2.sql', 'utf8'));
    await db.exec('alter table public.estimates alter column id set default gen_random_uuid()');
    await db.exec(`create or replace function auth.jwt() returns jsonb language sql stable as $$
      select jsonb_build_object('role', current_setting('test.jwt.role', true))
    $$`);

    for (const migration of financialMigrations) {
      await db.exec(readFileSync(`supabase/migrations/${migration}.sql`, 'utf8'));
    }
    await db.exec(readFileSync('supabase/migrations/20260930113512_replace_active_estimate_atomically.sql', 'utf8'));
    await db.exec(`create unique index if not exists idx_estimates_one_active_per_scenario
      on public.estimates(project_id, scenario_type) where is_active = true`);
    await db.exec(readFileSync('supabase/migrations/20261201120100_ai_estimate_review.sql', 'utf8'));

    await db.query("insert into auth.users(id, email) values ($1, 'owner@example.test')", [ownerId]);
    await db.query("insert into projects(id, user_id, title) values ($1, $2, 'Devis accepté'), ($3, $2, 'Brouillon')", [
      acceptedProjectId,
      ownerId,
      draftProjectId,
    ]);
    await db.query(`insert into estimates(
        id, user_id, project_id, scenario_type, estimate_kind, estimate_number,
        quote_status, is_active, total_ht, total_tva, total_ttc, total_amount, regeneration_count
      ) values
        ($1, $2, $3, 'standard', 'quote', 'ACCEPTED-1', 'accepted', true, 100, 20, 120, 120, 4),
        ($4, $2, $5, 'standard', 'quote', 'DRAFT-1', 'draft', true, 80, 16, 96, 96, 1)`, [
      acceptedSourceId,
      ownerId,
      acceptedProjectId,
      draftSourceId,
      draftProjectId,
    ]);
    await db.query("select set_config('test.jwt.role', 'service_role', false)");
  }, 30_000);

  afterAll(async () => { await db.close(); });

  async function regenerate(projectId: string, sourceId: string, number: string, total: number) {
    const payload = {
      user_id: ownerId,
      project_id: projectId,
      scenario_type: 'standard',
      estimate_kind: 'quote',
      regenerated_from_id: sourceId,
      estimate_number: number,
      quote_status: 'accepted', // untrusted input must never promote the proposal
      total_ht: total,
      total_tva: total * 0.2,
      total_ttc: total * 1.2,
      total_amount: total * 1.2,
    };
    return (await db.query<{
      id: string;
      quote_status: string;
      is_active: boolean;
      regenerated_from_id: string;
      regeneration_count: number;
    }>('select id, quote_status, is_active, regenerated_from_id, regeneration_count from replace_active_estimate($1::jsonb)', [JSON.stringify(payload)])).rows[0];
  }

  it('conserve intégralement un devis accepté actif et range la nouvelle proposition en brouillon inactif', async () => {
    const before = (await db.query(`select quote_status, is_active, total_ttc, regeneration_count
      from estimates where id = $1`, [acceptedSourceId])).rows[0];

    const proposal = await regenerate(acceptedProjectId, acceptedSourceId, 'AI-ACCEPTED-2', 150);

    expect(proposal).toMatchObject({
      quote_status: 'draft',
      is_active: false,
      regenerated_from_id: acceptedSourceId,
      regeneration_count: 5,
    });
    expect((await db.query(`select quote_status, is_active, total_ttc, regeneration_count
      from estimates where id = $1`, [acceptedSourceId])).rows[0]).toEqual(before);
    expect((await db.query('select count(*)::integer as count from estimates where project_id = $1', [acceptedProjectId])).rows)
      .toEqual([{ count: 2 }]);
  });

  it('remplace seulement le brouillon éditable et écrit sa lignée dans la même opération', async () => {
    const proposal = await regenerate(draftProjectId, draftSourceId, 'AI-DRAFT-2', 110);

    expect(proposal).toMatchObject({
      quote_status: 'draft',
      is_active: true,
      regenerated_from_id: draftSourceId,
      regeneration_count: 2,
    });
    expect((await db.query(`select id, quote_status, is_active from estimates
      where project_id = $1 order by estimate_number`, [draftProjectId])).rows).toEqual([
      { id: proposal.id, quote_status: 'draft', is_active: true },
      { id: draftSourceId, quote_status: 'draft', is_active: false },
    ]);
  });

  it('refuse une lignée qui ne correspond pas au projet sans créer de ligne', async () => {
    const before = (await db.query<{ count: number }>(
      'select count(*)::integer as count from estimates where project_id = $1',
      [draftProjectId],
    )).rows[0].count;

    await expect(regenerate(draftProjectId, acceptedSourceId, 'AI-INVALID', 1))
      .rejects.toThrow('Invalid regeneration source');
    expect((await db.query<{ count: number }>(
      'select count(*)::integer as count from estimates where project_id = $1',
      [draftProjectId],
    )).rows[0].count).toBe(before);
  });
});
