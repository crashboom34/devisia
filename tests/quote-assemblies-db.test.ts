import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migration = 'supabase/migrations/20261221130000_library_assemblies.sql';

type Assembly = {
  id: string; name: string; description: string; unit: string; unit_price_ht: number; tva_percent: number;
  material_cost: number | null; labor_minutes: number | null; hourly_cost: number | null;
  price_source: string | null; price_observed_on: string | null; version: number; archived: boolean;
};

describe('bibliothèque d’ouvrages (base)', () => {
  const db = new PGlite();
  const owner = randomUUID();
  const member = randomUUID();
  const otherOwner = randomUUID();

  beforeAll(async () => {
    await db.exec(readFileSync('tests/fixtures/p0-finance-prerequisites.sql', 'utf8'));
    await db.exec(readFileSync('supabase/migrations/20260928170413_ai_routing_job_costing_foundation.sql', 'utf8'));
    // The commercial control center is not loadable in PGlite: the catalogue
    // row and the entitlement decision are stubbed with the production shapes.
    await db.exec(`
      create table private.beta_features (
        feature_key text primary key, name text not null, description text, terms text,
        mode text not null default 'closed', available boolean not null default false, editable boolean not null default false
      );
      insert into private.beta_features (feature_key, name, description, terms)
        values ('library_assemblies', 'Bibliothèque d’ouvrages', 'Catalogue personnel et réutilisation d’ouvrages.', 'Capacité commerciale à qualifier.');
      create table private.test_entitlements (organization_id uuid, feature_key text);
      create or replace function private.has_entitlement(p_organization_id uuid, p_feature_key text)
      returns boolean language sql stable security definer set search_path = '' as $$
        select exists (select 1 from private.test_entitlements
          where organization_id = p_organization_id and feature_key = p_feature_key)
      $$;
    `);
    await db.query('insert into auth.users(id) values ($1), ($2), ($3)', [owner, member, otherOwner]);
    await db.query("insert into organization_members(organization_id, user_id, role) values ($1, $2, 'member')", [owner, member]);
    await db.exec(readFileSync(migration, 'utf8'));
  }, 30_000);

  afterAll(async () => { await db.close(); });

  async function asUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    await db.query("select set_config('test.user_id', $1, false)", [userId]);
    await db.exec('set role authenticated');
    try { return await fn(); } finally { await db.exec('reset role'); }
  }

  const grant = (org: string) => db.query("insert into private.test_entitlements values ($1, 'library_assemblies')", [org]);
  const revoke = (org: string) => db.query('delete from private.test_entitlements where organization_id = $1', [org]);

  const list = async (org: string, query: string | null = null, archived = false) =>
    (await db.query<{ result: Assembly[] }>('select public.list_quote_assemblies($1, $2, $3) as result', [org, query, archived])).rows[0].result;

  type Fields = Partial<{
    name: string; description: string; unit: string; price: number; tva: number;
    material: number | null; minutes: number | null; hourly: number | null; source: string | null; observed: string | null;
  }>;
  const save = async (org: string, id: string | null, version: number | null, fields: Fields = {}) => {
    const f = { name: 'Pose carrelage sol', description: 'Colle, joints, nettoyage', unit: 'm²', price: 45, tva: 10,
      material: 8.5, minutes: 30, hourly: 38, source: 'Négoce test', observed: '2026-12-01', ...fields };
    return (await db.query<{ result: Assembly }>(
      'select public.save_quote_assembly($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) as result',
      [org, id, version, f.name, f.description, f.unit, f.price, f.tva, f.material, f.minutes, f.hourly, f.source, f.observed],
    )).rows[0].result;
  };
  const archive = async (org: string, id: string, version: number) =>
    (await db.query<{ result: Assembly }>('select public.archive_quote_assembly($1, $2, $3) as result', [org, id, version])).rows[0].result;

  it('ouvre le catalogue commercial sans changer son mode fermé', async () => {
    const { rows } = await db.query("select mode, available, editable from private.beta_features where feature_key = 'library_assemblies'");
    expect(rows).toEqual([{ mode: 'closed', available: true, editable: true }]);
  });

  it('refuse tout accès tant que le droit n’est pas accordé', async () => {
    await asUser(owner, async () => {
      await expect(list(owner)).rejects.toMatchObject({ code: '42501' });
      await expect(save(owner, null, null)).rejects.toMatchObject({ code: '42501' });
    });
    expect((await db.query('select count(*)::int as n from private.quote_assemblies')).rows).toEqual([{ n: 0 }]);
  });

  it('crée, cherche, modifie et archive un ouvrage avec contrôle de version', async () => {
    await grant(owner);
    try {
      await asUser(owner, async () => {
        const created = await save(owner, null, null);
        expect(created).toMatchObject({
          name: 'Pose carrelage sol', unit: 'm²', unit_price_ht: 45, tva_percent: 10, material_cost: 8.5,
          labor_minutes: 30, hourly_cost: 38, price_source: 'Négoce test', price_observed_on: '2026-12-01', version: 1, archived: false,
        });
        await save(owner, null, null, { name: 'Peinture plafond', description: 'Deux couches mates', unit: 'm²', price: 22, material: null, minutes: null, hourly: null, source: null, observed: null });
        expect((await list(owner)).map((a) => a.name)).toEqual(['Peinture plafond', 'Pose carrelage sol']);
        expect((await list(owner, 'MATES')).map((a) => a.name)).toEqual(['Peinture plafond']);
        const unknown = (await list(owner, 'peinture'))[0];
        expect(unknown).toMatchObject({ material_cost: null, labor_minutes: null, hourly_cost: null, price_source: null });

        await expect(save(owner, null, null, { name: 'pose carrelage sol' })).rejects.toMatchObject({ code: '23505' });
        const updated = await save(owner, created.id, 1, { price: 48 });
        expect(updated).toMatchObject({ id: created.id, unit_price_ht: 48, version: 2 });
        await expect(save(owner, created.id, 1, { price: 50 })).rejects.toMatchObject({ code: '40001' });
        await expect(archive(owner, created.id, 1)).rejects.toMatchObject({ code: '40001' });

        const archived = await archive(owner, created.id, 2);
        expect(archived).toMatchObject({ archived: true, version: 3 });
        expect((await list(owner)).map((a) => a.name)).toEqual(['Peinture plafond']);
        expect((await list(owner, null, true)).map((a) => [a.name, a.archived])).toEqual([
          ['Peinture plafond', false], ['Pose carrelage sol', true],
        ]);
        await expect(save(owner, created.id, 3, { price: 50 })).rejects.toMatchObject({ code: '42501' });
        // The name is free again once the former entry is archived.
        expect(await save(owner, null, null)).toMatchObject({ name: 'Pose carrelage sol', version: 1 });
      });
    } finally {
      await revoke(owner);
    }
  });

  it('refuse les valeurs invalides sans rien enregistrer', async () => {
    await grant(owner);
    try {
      await asUser(owner, async () => {
        const before = (await list(owner)).length;
        for (const fields of [
          { name: '   ' }, { unit: '' }, { price: -1 }, { tva: 7 }, { material: -0.01 }, { minutes: -5 }, { hourly: -1 },
          { observed: '2999-01-01' }, { name: 'x'.repeat(161) }, { description: 'x'.repeat(2001) },
        ] satisfies Fields[]) {
          await expect(save(owner, null, null, { name: `Invalide ${randomUUID()}`, ...fields })).rejects.toMatchObject({ code: '22023' });
        }
        await expect(save(owner, randomUUID(), null)).rejects.toMatchObject({ code: '22023' });
        await expect(save(owner, null, 1)).rejects.toMatchObject({ code: '22023' });
        await expect(list(owner, 'x'.repeat(81))).rejects.toMatchObject({ code: '22023' });
        expect((await list(owner)).length).toBe(before);
      });
    } finally {
      await revoke(owner);
    }
  });

  it('isole les entreprises, refuse les membres et le rôle anonyme', async () => {
    await grant(owner);
    await grant(otherOwner);
    try {
      const mine = await asUser(owner, () => list(owner));
      expect(mine.length).toBeGreaterThan(0);
      await asUser(otherOwner, async () => {
        expect(await list(otherOwner)).toEqual([]);
        await expect(list(owner)).rejects.toMatchObject({ code: '42501' });
        // Another tenant's id behaves as unknown, even through the caller's own organization.
        await expect(save(otherOwner, mine[0].id, mine[0].version, { price: 1 })).rejects.toMatchObject({ code: '42501' });
        await expect(archive(otherOwner, mine[0].id, mine[0].version)).rejects.toMatchObject({ code: '42501' });
      });
      await asUser(member, async () => {
        await expect(list(owner)).rejects.toMatchObject({ code: '42501' });
        await expect(save(owner, null, null, { name: 'Ouvrage du membre' })).rejects.toMatchObject({ code: '42501' });
      });
      await asUser(owner, async () => {
        await expect(db.query('select * from private.quote_assemblies')).rejects.toMatchObject({ code: '42501' });
      });
      await db.exec('set role anon');
      try { await expect(list(owner)).rejects.toMatchObject({ code: '42501' }); }
      finally { await db.exec('reset role'); }
      expect((await db.query('select price_source from private.quote_assemblies where id = $1', [mine[0].id])).rows[0])
        .toEqual({ price_source: mine[0].price_source });
    } finally {
      await revoke(owner);
      await revoke(otherOwner);
    }
  });

  it('plafonne la bibliothèque à 1 000 ouvrages actifs par entreprise', async () => {
    await db.query(`insert into private.quote_assemblies (organization_id, name, unit, unit_price_ht, tva_percent)
      select $1, 'Plafond ' || n, 'u', 1, 20 from generate_series(1, 1000) n`, [otherOwner]);
    await grant(otherOwner);
    try {
      await asUser(otherOwner, async () => {
        await expect(save(otherOwner, null, null, { name: 'Un de trop' })).rejects.toMatchObject({ code: '54000' });
      });
    } finally {
      await revoke(otherOwner);
    }
  });
});
