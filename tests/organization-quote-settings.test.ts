import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('paramètres de devis possédés par l’entreprise', () => {
  const db = new PGlite();
  const owner = randomUUID();
  const admin = randomUUID();
  const member = randomUUID();
  const outsider = randomUUID();
  const project = randomUUID();
  const estimate = randomUUID();

  beforeAll(async () => {
    await db.exec(readFileSync('tests/fixtures/p0-finance-prerequisites.sql', 'utf8'));
    await db.exec(readFileSync('supabase/migrations/20260928170413_ai_routing_job_costing_foundation.sql', 'utf8'));
    await db.exec('alter table estimates enable row level security; alter table projects enable row level security; grant select, insert, update on estimates to authenticated; grant select on projects to authenticated;');
    await db.query('insert into auth.users(id) values ($1), ($2), ($3), ($4)', [owner, admin, member, outsider]);
    await db.query("insert into organization_members(organization_id,user_id,role) values ($1,$2,'admin'),($1,$3,'member')", [owner, admin, member]);
    await db.exec(readFileSync('supabase/migrations/20261007060051_team_cost_catalog.sql', 'utf8'));
    await db.exec(readFileSync('supabase/migrations/20261123130000_duplicate_quote.sql', 'utf8'));
    await db.exec(readFileSync('supabase/migrations/20261203143000_organization_quote_document_settings.sql', 'utf8'));
    await db.query("insert into projects(id,user_id,organization_id,title,client_address) values ($1,$2,$2,'Projet QA','12 rue du Chantier')", [project, owner]);
    await db.query(`insert into estimates
      (id,user_id,organization_id,project_id,estimate_kind,quote_status,categories,total_ht,total_tva,total_ttc,total_amount)
      values ($1,$2,$2,$3,'quote','draft','[]',100,20,120,120)`, [estimate, owner, project]);
  }, 30_000);

  afterAll(async () => db.close());

  async function asUser<T>(userId: string, operation: () => Promise<T>): Promise<T> {
    await db.query("select set_config('test.user_id', $1, false)", [userId]);
    await db.exec('set role authenticated');
    try { return await operation(); } finally { await db.exec('reset role'); }
  }

  it('autorise owner et admin, refuse membre et autre entreprise', async () => {
    const ownerUpdate = await asUser(owner, () => db.query<{ name: string }>(
      "update organizations set company_address='1 rue QA' where id=$1 returning name", [owner]));
    expect(ownerUpdate.rows).toHaveLength(1);

    const adminUpdate = await asUser(admin, () => db.query<{ company_phone: string }>(
      "update organizations set company_phone='0102030405' where id=$1 returning company_phone", [owner]));
    expect(adminUpdate.rows).toEqual([{ company_phone: '0102030405' }]);

    const memberUpdate = await asUser(member, () => db.query(
      "update organizations set company_address='interdit' where id=$1 returning id", [owner]));
    expect(memberUpdate.rows).toEqual([]);

    const outsiderRead = await asUser(outsider, () => db.query(
      'select company_address from organizations where id=$1', [owner]));
    expect(outsiderRead.rows).toEqual([]);
  });

  it('conserve les grants successifs et autorise client_address seulement sur un brouillon administré', async () => {
    const privileges = await db.query<{ column_name: string }>(`
      select column_name from information_schema.column_privileges
      where table_schema='public' and table_name='estimates'
        and grantee='authenticated' and privilege_type='UPDATE'
        and column_name in ('client_address','quote_title')
      order by column_name`);
    expect(privileges.rows).toEqual([{ column_name: 'client_address' }, { column_name: 'quote_title' }]);
    const updatePolicies = await db.query<{ policyname: string }>(
      "select policyname from pg_policies where schemaname='public' and tablename='estimates' and cmd='UPDATE' order by policyname");
    expect(updatePolicies.rows).toEqual([{ policyname: 'Admins edit draft quotes' }]);

    const ownerUpdate = await asUser(owner, () => db.query<{ client_address: string }>(
      "update estimates set client_address='24 rue QA' where id=$1 returning client_address", [estimate]));
    expect(ownerUpdate.rows).toEqual([{ client_address: '24 rue QA' }]);

    const memberAccess = await asUser(member, () => db.query<{ is_admin: boolean }>(
      'select private.is_org_admin($1) as is_admin', [owner]));
    expect(memberAccess.rows).toEqual([{ is_admin: false }]);
    const memberUpdate = await asUser(member, () => db.query(
      "update estimates set client_address='interdit' where id=$1 returning id", [estimate]));
    expect(memberUpdate.rows).toEqual([]);
  });

  it('fige les paramètres documentaires à l’acceptation', async () => {
    await db.query("update organizations set name='Entreprise initiale', quote_payment_terms='30 % à la commande' where id=$1", [owner]);
    await db.query("update estimates set quote_status='accepted' where id=$1", [estimate]);
    const frozen = await db.query<{ snapshot: Record<string, string> }>(
      'select quote_document_settings_snapshot as snapshot from estimates where id=$1', [estimate]);
    expect(frozen.rows[0].snapshot).toMatchObject({ name: 'Entreprise initiale', quote_payment_terms: '30 % à la commande', project_address: '12 rue du Chantier' });

    await db.query("update organizations set name='Entreprise suivante', quote_payment_terms='Solde à réception' where id=$1", [owner]);
    await db.query("update projects set client_address='99 rue Modifiée' where id=$1", [project]);
    const unchanged = await db.query<{ snapshot: Record<string, string> }>(
      'select quote_document_settings_snapshot as snapshot from estimates where id=$1', [estimate]);
    expect(unchanged.rows[0].snapshot).toEqual(frozen.rows[0].snapshot);
    await expect(db.query("update estimates set quote_document_settings_snapshot='{}' where id=$1", [estimate]))
      .rejects.toThrow(/immutable|Accepted estimates/i);
  });
});
