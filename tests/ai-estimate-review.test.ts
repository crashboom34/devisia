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

  it('réserve atomiquement le dernier emplacement, finalise avec le devis et rejette les replays', async () => {
    const projectId = randomUUID();
    const firstRequest = randomUUID();
    const secondRequest = randomUUID();
    const thirdRequest = randomUUID();
    await db.query("insert into projects(id, user_id, title) values ($1, $2, 'Quota atomique')", [projectId, ownerId]);
    const existing = (await db.query<{ count: number }>(
      `select count(*)::integer as count from estimates
       where user_id=$1 and created_at >= date_trunc('month', now() at time zone 'UTC')`,
      [ownerId],
    )).rows[0].count;
    const limit = existing + 1;
    const reserve = async (requestId: string) => (await db.query<{ result: Record<string, unknown> }>(
      'select reserve_monthly_estimate_slot($1,$2,$3,900) as result',
      [requestId, ownerId, limit],
    )).rows[0].result;

    const firstReservation = await reserve(firstRequest);
    expect(firstReservation).toMatchObject({ allowed: true, used: existing, limit });
    expect(await reserve(firstRequest)).toMatchObject({ allowed: false, code: 'DUPLICATE_REQUEST', status: 'reserved' });
    expect(await reserve(secondRequest)).toMatchObject({ allowed: false, code: 'MONTHLY_ESTIMATE_LIMIT', used: limit });
    expect((await db.query<{ released: boolean }>(
      'select release_monthly_estimate_slot($1,$2,$3) as released',
      [firstRequest, ownerId, firstReservation.lease_token],
    )).rows[0].released).toBe(true);
    const secondReservation = await reserve(secondRequest);
    expect(secondReservation).toMatchObject({ allowed: true, used: existing, limit });

    const payload = {
      user_id: ownerId,
      project_id: projectId,
      scenario_type: 'eco',
      estimate_kind: 'quote',
      estimate_number: 'ATOMIC-SLOT-1',
      total_ht: 10,
      total_tva: 2,
      total_ttc: 12,
      total_amount: 12,
      monthly_slot_request_id: secondRequest,
      monthly_slot_lease_token: secondReservation.lease_token,
    };
    const estimate = (await db.query<{ id: string }>(
      'select id from replace_active_estimate($1::jsonb)', [JSON.stringify(payload)],
    )).rows[0];
    expect((await db.query(`select status, estimate_id from private.monthly_estimate_slots
      where user_id=$1 and request_id=$2`, [ownerId, secondRequest])).rows).toEqual([
      { status: 'finalized', estimate_id: estimate.id },
    ]);
    expect((await db.query<{ released: boolean }>(
      'select release_monthly_estimate_slot($1,$2,$3) as released',
      [secondRequest, ownerId, secondReservation.lease_token],
    )).rows[0].released).toBe(false);
    expect(await reserve(secondRequest)).toMatchObject({ allowed: false, code: 'DUPLICATE_REQUEST', status: 'finalized' });
    expect(await reserve(thirdRequest)).toMatchObject({ allowed: false, code: 'MONTHLY_ESTIMATE_LIMIT', used: limit });
  });

  it('expire un emplacement abandonné avant de compter la nouvelle admission', async () => {
    const existing = (await db.query<{ count: number }>(
      `select count(*)::integer as count from estimates
       where user_id=$1 and created_at >= date_trunc('month', now() at time zone 'UTC')`,
      [ownerId],
    )).rows[0].count;
    const abandoned = randomUUID();
    const replacement = randomUUID();
    const limit = existing + 1;
    await db.query('select reserve_monthly_estimate_slot($1,$2,$3,900)', [abandoned, ownerId, limit]);
    await db.query(`update private.monthly_estimate_slots set expires_at=now()-interval '1 second'
      where user_id=$1 and request_id=$2`, [ownerId, abandoned]);
    const result = (await db.query<{ result: Record<string, unknown> }>(
      'select reserve_monthly_estimate_slot($1,$2,$3,900) as result', [replacement, ownerId, limit],
    )).rows[0].result;
    expect(result).toMatchObject({ allowed: true, used: existing, limit });
    expect((await db.query('select status from private.monthly_estimate_slots where request_id=$1', [abandoned])).rows)
      .toEqual([{ status: 'expired' }]);
    await db.query('select release_monthly_estimate_slot($1,$2,$3)', [replacement, ownerId, result.lease_token]);
  });

  it('empêche un ancien worker de libérer ou finaliser une nouvelle tentative du même requestId', async () => {
    const projectId = randomUUID();
    const requestId = randomUUID();
    await db.query("insert into projects(id, user_id, title) values ($1, $2, 'Jeton de possession')", [projectId, ownerId]);
    const existing = (await db.query<{ count: number }>(
      `select count(*)::integer as count from estimates
       where user_id=$1 and created_at >= date_trunc('month', now() at time zone 'UTC')`,
      [ownerId],
    )).rows[0].count;
    const reserve = async () => (await db.query<{ result: Record<string, unknown> }>(
      'select reserve_monthly_estimate_slot($1,$2,$3,900) as result',
      [requestId, ownerId, existing + 1],
    )).rows[0].result;

    const oldReservation = await reserve();
    expect((await db.query<{ released: boolean }>(
      'select release_monthly_estimate_slot($1,$2,$3) as released',
      [requestId, ownerId, oldReservation.lease_token],
    )).rows[0].released).toBe(true);
    const currentReservation = await reserve();
    expect(currentReservation.lease_token).not.toBe(oldReservation.lease_token);
    expect((await db.query<{ released: boolean }>(
      'select release_monthly_estimate_slot($1,$2,$3) as released',
      [requestId, ownerId, oldReservation.lease_token],
    )).rows[0].released).toBe(false);

    const stalePayload = {
      user_id: ownerId,
      project_id: projectId,
      scenario_type: 'eco',
      estimate_kind: 'quote',
      estimate_number: 'STALE-WORKER',
      total_ht: 10,
      total_tva: 2,
      total_ttc: 12,
      total_amount: 12,
      monthly_slot_request_id: requestId,
      monthly_slot_lease_token: oldReservation.lease_token,
    };
    await expect(db.query('select id from replace_active_estimate($1::jsonb)', [JSON.stringify(stalePayload)]))
      .rejects.toThrow('Monthly estimate reservation missing or expired');
    expect((await db.query<{ count: number }>(
      "select count(*)::integer as count from estimates where estimate_number='STALE-WORKER'",
    )).rows[0].count).toBe(0);
    expect((await db.query('select status from private.monthly_estimate_slots where request_id=$1', [requestId])).rows)
      .toEqual([{ status: 'reserved' }]);
    await db.query('select release_monthly_estimate_slot($1,$2,$3)', [requestId, ownerId, currentReservation.lease_token]);
  });

  it('annule la persistance si une réservation appartient à un mois UTC clos', async () => {
    const projectId = randomUUID();
    const requestId = randomUUID();
    await db.query("insert into projects(id, user_id, title) values ($1, $2, 'Passage de mois')", [projectId, ownerId]);
    const existing = (await db.query<{ count: number }>(
      `select count(*)::integer as count from estimates
       where user_id=$1 and created_at >= date_trunc('month', now() at time zone 'UTC')`,
      [ownerId],
    )).rows[0].count;
    const reservation = (await db.query<{ result: Record<string, unknown> }>(
      'select reserve_monthly_estimate_slot($1,$2,$3,900) as result', [requestId, ownerId, existing + 1],
    )).rows[0].result;
    await db.query(`update private.monthly_estimate_slots
      set period_start=(period_start - interval '1 month')::date where request_id=$1`, [requestId]);
    const payload = {
      user_id: ownerId,
      project_id: projectId,
      scenario_type: 'eco',
      estimate_kind: 'quote',
      estimate_number: 'CLOSED-MONTH',
      total_ht: 10,
      total_tva: 2,
      total_ttc: 12,
      total_amount: 12,
      monthly_slot_request_id: requestId,
      monthly_slot_lease_token: reservation.lease_token,
    };
    await expect(db.query('select id from replace_active_estimate($1::jsonb)', [JSON.stringify(payload)]))
      .rejects.toThrow('Monthly estimate reservation belongs to a closed period');
    expect((await db.query<{ count: number }>(
      "select count(*)::integer as count from estimates where estimate_number='CLOSED-MONTH'",
    )).rows[0].count).toBe(0);
  });

  it('rejoue la migration sans supprimer les réservations historiques', async () => {
    const before = (await db.query<{ count: number }>(
      'select count(*)::integer as count from private.monthly_estimate_slots',
    )).rows[0].count;
    await db.exec(readFileSync('supabase/migrations/20261201120100_ai_estimate_review.sql', 'utf8'));
    expect((await db.query<{ count: number }>(
      'select count(*)::integer as count from private.monthly_estimate_slots',
    )).rows[0].count).toBe(before);
  });
});
