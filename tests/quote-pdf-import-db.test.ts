import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migrations = [
  '20260928170413_ai_routing_job_costing_foundation',
  '20260928201500_harden_job_costing_tenant_links',
  '20260929064354_add_job_intelligence_history',
  '20260929064443_optimize_job_change_order_policies',
  '20260929072006_preserve_time_entry_hourly_snapshot',
  '20260929174152_organization_entitlements_rpc',
  '20261007060051_team_cost_catalog',
  '20261010143718_guard_quote_cost_alignment_and_totals',
  '20261122120000_p0_b_job_financial_integrity',
  '20261123130000_duplicate_quote',
  '20261203143000_organization_quote_document_settings',
  '20261212165529_preserve_duplicate_quote_documents',
];
const migration = 'supabase/migrations/20261221150000_quote_pdf_import.sql';
const sha = 'a'.repeat(64);
const site = '8 impasse du Chantier, 34000 Montpellier';

type Line = Record<string, unknown>;
const categories = (lines: Line[] = [
  { poste: 'Dépose carrelage', description: 'y compris évacuation', quantity: 25, unit: 'm²', unit_price_ht: 15, tva_percent: 10, amount_ht: 999 },
  { poste: 'Joint', quantity: 3, unit: 'm²', unit_price_ht: 10.335, tva_percent: 20 },
]) => [
  { name: 'Lot 1 - Démolition', items: lines, subtotal_ht: 1 },
  { name: 'Lot 2 - Carrelage', items: [{ poste: 'Pose', quantity: 1, unit: 'forfait', unit_price_ht: 1300, tva_percent: 10 }] },
];
const source = (overrides: Record<string, unknown> = {}) => ({
  file_name: 'devis-2025-114.pdf', page_count: 2, sha256: sha, document_total_ht: 1706.01, ...overrides,
});

describe('import de devis PDF (base)', () => {
  const db = new PGlite();
  const owner = randomUUID();
  const member = randomUUID();
  const otherOwner = randomUUID();
  const project = randomUUID();
  const otherProject = randomUUID();

  beforeAll(async () => {
    await db.exec(readFileSync('tests/fixtures/p0-finance-prerequisites.sql', 'utf8'));
    await db.exec(`
      create unique index one_active_estimate on estimates(project_id, scenario_type) where is_active;
      alter table estimates enable row level security;
      alter table projects enable row level security;
      grant select on estimates to authenticated;
      grant select on projects to authenticated;
    `);
    for (const name of migrations) await db.exec(readFileSync(`supabase/migrations/${name}.sql`, 'utf8'));
    // The commercial control center is not loadable in PGlite: the catalogue
    // row and the entitlement decision are stubbed with the production shapes.
    await db.exec(`
      create table private.beta_features (
        feature_key text primary key, name text not null, description text, terms text, ai_cost text,
        mode text not null default 'closed', available boolean not null default false, editable boolean not null default false
      );
      insert into private.beta_features (feature_key, name, description, terms, ai_cost)
        values ('quote_pdf_import', 'Import de devis PDF', 'Reprendre des devis PDF historiques.',
          'Capacité commerciale à qualifier.', 'AI Control Center après qualification');
      create table private.test_entitlements (organization_id uuid, feature_key text);
      create or replace function private.has_entitlement(p_organization_id uuid, p_feature_key text)
      returns boolean language sql stable security definer set search_path = '' as $$
        select exists (select 1 from private.test_entitlements
          where organization_id = p_organization_id and feature_key = p_feature_key)
      $$;
    `);
    await db.query('insert into auth.users(id) values ($1), ($2), ($3)', [owner, member, otherOwner]);
    await db.query("insert into organization_members(organization_id, user_id, role) values ($1, $2, 'member')", [owner, member]);
    await db.query("insert into projects(id, user_id, title, client_name, client_address) values ($1, $2, 'Salle de bains', 'Mme Martin', $3)", [project, owner, site]);
    await db.query("insert into projects(id, user_id, title, client_name) values ($1, $2, 'Autre entreprise', 'Client B')", [otherProject, otherOwner]);
    await db.exec(readFileSync(migration, 'utf8'));
  }, 30_000);

  afterAll(async () => { await db.close(); });

  async function asUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    await db.query("select set_config('test.user_id', $1, false)", [userId]);
    await db.exec('set role authenticated');
    try { return await fn(); } finally { await db.exec('reset role'); }
  }

  const grant = (org: string) => db.query("insert into private.test_entitlements values ($1, 'quote_pdf_import')", [org]);
  const revoke = (org: string) => db.query('delete from private.test_entitlements where organization_id = $1', [org]);
  const importQuote = (projectId: string, id: string, title = 'Devis repris 2025-114', cats: unknown = categories(), src: unknown = source()) =>
    db.query<{ id: string }>('select public.import_pdf_quote($1, $2, $3, $4::jsonb, $5::jsonb) as id',
      [projectId, id, title, JSON.stringify(cats), JSON.stringify(src)]);

  it('rend l’entrée du catalogue attribuable sans l’ouvrir ni lui associer de coût IA', async () => {
    const { rows } = await db.query("select mode, available, editable, ai_cost from private.beta_features where feature_key = 'quote_pdf_import'");
    expect(rows).toEqual([{ mode: 'closed', available: true, editable: true, ai_cost: null }]);
  });

  it('refuse sans droit, au simple membre et sur le projet d’une autre entreprise', async () => {
    await asUser(owner, async () => {
      await expect(importQuote(project, randomUUID())).rejects.toMatchObject({ code: '42501' });
    });
    await grant(owner);
    await grant(otherOwner);
    try {
      await asUser(member, async () => {
        await expect(importQuote(project, randomUUID())).rejects.toMatchObject({ code: '42501' });
      });
      await asUser(otherOwner, async () => {
        await expect(importQuote(project, randomUUID())).rejects.toMatchObject({ code: '42501' });
      });
      await db.query("select set_config('test.user_id', '', false)");
      await db.exec('set role authenticated');
      await expect(importQuote(project, randomUUID())).rejects.toMatchObject({ code: '42501' });
      await db.exec('reset role');
    } finally {
      await revoke(otherOwner);
    }
    const { rows } = await db.query('select count(*)::int as count from estimates');
    expect(rows).toEqual([{ count: 0 }]);
  });

  it('crée un brouillon inactif aux montants recalculés, avec client et chantier du projet', async () => {
    const id = randomUUID();
    await asUser(owner, async () => {
      expect((await importQuote(project, id)).rows).toEqual([{ id }]);
    });
    const { rows: [estimate] } = await db.query<Record<string, any>>('select * from estimates where id = $1', [id]);
    expect(estimate).toMatchObject({
      project_id: project, user_id: owner, organization_id: owner, estimate_kind: 'quote', quote_status: 'draft',
      scenario_type: 'standard', is_active: false, quote_title: 'Devis repris 2025-114',
      total_ht: '1706.01', total_tva: '173.70', total_ttc: '1879.71', total_amount: '1879.71',
      discount_percent: '0', discount_amount: '0', client_name: 'Mme Martin', project_address: site, line_items: [],
    });
    expect(estimate.estimate_number).toMatch(new RegExp(`^DEVIS-\\d+-${id}$`));
    expect(estimate.estimate_data).toMatchObject({
      origin: 'pdf_import', importId: id,
      source: { fileName: 'devis-2025-114.pdf', pageCount: 2, sha256: sha, documentTotalHt: 1706.01 },
    });
    const [first, second] = estimate.categories as { name: string; items: Line[]; subtotal_ht: number; subtotal_tva: number; subtotal_ttc: number }[];
    expect(first).toMatchObject({ name: 'Lot 1 - Démolition', description: '', subtotal_ht: 406.01, subtotal_tva: 43.7, subtotal_ttc: 449.71 });
    expect(first.items[0]).toMatchObject({
      poste: 'Dépose carrelage', description: 'y compris évacuation', quantity: 25, unit: 'm²',
      unit_price_ht: 15, amount_ht: 375, tva_percent: 10, tva_amount: 37.5, amount_ttc: 412.5,
    });
    expect(first.items[1]).toMatchObject({ unit_price_ht: 10.335, amount_ht: 31.01, tva_amount: 6.2, amount_ttc: 37.21, description: '' });
    expect(second).toMatchObject({ subtotal_ht: 1300, subtotal_tva: 130, subtotal_ttc: 1430 });
    for (const item of [...first.items, ...second.items]) {
      expect(item.cost_line_key).toMatch(/^new-[0-9a-f-]{36}$/);
      expect(Object.keys(item).sort()).toEqual([
        'amount_ht', 'amount_ttc', 'cost_line_key', 'description', 'poste', 'quantity', 'tva_amount', 'tva_percent', 'unit', 'unit_price_ht',
      ]);
    }
    const { rows: costs } = await db.query<{ source: string; sale_price_cents: number; other_cost_cents: number }>(
      'select source, sale_price_cents, other_cost_cents from quote_cost_items where estimate_id = $1 order by sale_price_cents', [id]);
    expect(costs).toEqual([
      { source: 'estimate-unallocated', sale_price_cents: 3101, other_cost_cents: 0 },
      { source: 'estimate-unallocated', sale_price_cents: 37500, other_cost_cents: 0 },
      { source: 'estimate-unallocated', sale_price_cents: 130000, other_cost_cents: 0 },
    ]);
  });

  it('rejoue la même demande sans doublon et refuse sa réutilisation', async () => {
    const id = randomUUID();
    await asUser(owner, async () => {
      expect((await importQuote(project, id)).rows).toEqual([{ id }]);
      expect((await importQuote(project, id)).rows).toEqual([{ id }]);
      await expect(importQuote(project, id, 'Autre titre')).rejects.toMatchObject({ code: '23505' });
      // Same request id with corrected lines: the old quote must not be returned as a success.
      const corrected = categories([{ poste: 'Dépose carrelage', quantity: 25, unit: 'm²', unit_price_ht: 16, tva_percent: 10 }]);
      await expect(importQuote(project, id, undefined, corrected)).rejects.toMatchObject({ code: '23505' });
    });
    const { rows } = await db.query('select count(*)::int as count from estimates where id = $1', [id]);
    expect(rows).toEqual([{ count: 1 }]);
  });

  const line = (overrides: Line) => categories([{ poste: 'Pose', quantity: 1, unit: 'u', unit_price_ht: 10, tva_percent: 20, ...overrides }]);
  it.each([
    ['un taux de TVA inconnu', line({ tva_percent: 7 })],
    ['une quantité nulle', line({ quantity: 0 })],
    ['une quantité à cinq décimales', line({ quantity: 1.00001 })],
    ['une quantité en texte', line({ quantity: '3' })],
    ['un prix négatif', line({ unit_price_ht: -1 })],
    ['une désignation vide', line({ poste: '  ' })],
    ['une unité trop longue', line({ unit: 'u'.repeat(21) })],
    ['une description non textuelle', line({ description: 12 })],
    ['un lot sans ligne', [{ name: 'Vide', items: [] }]],
    ['un lot sans nom', [{ name: ' ', items: [{ poste: 'Pose', quantity: 1, unit: 'u', unit_price_ht: 1, tva_percent: 20 }] }]],
    ['aucun lot', []],
    ['plus de 40 lots', Array.from({ length: 41 }, (_, index) => ({ name: `Lot ${index}`, items: [{ poste: 'Pose', quantity: 1, unit: 'u', unit_price_ht: 1, tva_percent: 20 }] }))],
  ])('refuse %s', async (_label, cats) => {
    await asUser(owner, async () => {
      await expect(importQuote(project, randomUUID(), 'Devis', cats)).rejects.toMatchObject({ code: '22023' });
    });
  });

  it.each([
    ['une empreinte invalide', source({ sha256: 'xyz' })],
    ['trop de pages', source({ page_count: 21 })],
    ['un nombre de pages fractionnaire', source({ page_count: 1.5 })],
    ['un nom de fichier vide', source({ file_name: ' ' })],
    ['un total imprimé négatif', source({ document_total_ht: -1 })],
    ['un total imprimé en texte', source({ document_total_ht: '12' })],
  ])('refuse une provenance avec %s', async (_label, src) => {
    await asUser(owner, async () => {
      await expect(importQuote(project, randomUUID(), 'Devis', categories(), src)).rejects.toMatchObject({ code: '22023' });
    });
  });

  it('accepte une provenance sans total imprimé et refuse un titre vide', async () => {
    await asUser(owner, async () => {
      const id = randomUUID();
      expect((await importQuote(project, id, 'Devis', categories(), source({ document_total_ht: null }))).rows).toEqual([{ id }]);
      await expect(importQuote(project, randomUUID(), '  ')).rejects.toMatchObject({ code: '22023' });
    });
  });

  it('n’est pas exécutable par anon', async () => {
    const { rows } = await db.query<{ allowed: boolean }>(
      "select has_function_privilege('anon', 'public.import_pdf_quote(uuid, uuid, text, jsonb, jsonb)', 'execute') as allowed");
    expect(rows).toEqual([{ allowed: false }]);
  });
});
