import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migration = readFileSync('supabase/migrations/20261221140000_quote_gap_review_catalog.sql', 'utf8');

describe('radar anti-oubli : entrée du catalogue commercial', () => {
  const db = new PGlite();

  beforeAll(async () => {
    // Production shape of the catalogue rows touched or nearby (control center seed).
    await db.exec(`
      create schema private;
      create table private.beta_features (
        feature_key text primary key, name text not null, description text, terms text,
        mode text not null default 'closed', available boolean not null default false, editable boolean not null default false
      );
      insert into private.beta_features (feature_key, name, description, terms, mode, available, editable) values
        ('quote_gap_review', 'Radar anti-oubli', 'Détecter les omissions possibles avant envoi du devis.', 'Capacité commerciale à qualifier.', 'closed', false, false),
        ('quote_pdf_import', 'Import de devis PDF', 'Reprendre des devis PDF historiques.', 'Capacité commerciale à qualifier.', 'closed', false, false);
    `);
  });

  afterAll(async () => { await db.close(); });

  it('rend le radar disponible et modifiable sans l’ouvrir', async () => {
    await db.exec(migration);
    const { rows } = await db.query<{ feature_key: string; mode: string; available: boolean; editable: boolean; terms: string }>(
      'select feature_key, mode, available, editable, terms from private.beta_features order by feature_key',
    );
    expect(rows).toEqual([
      { feature_key: 'quote_gap_review', mode: 'closed', available: true, editable: true, terms: expect.stringContaining('sans IA') },
      { feature_key: 'quote_pdf_import', mode: 'closed', available: false, editable: false, terms: 'Capacité commerciale à qualifier.' },
    ]);
  });

  it('est rejouable et ne touche pas une entrée déjà ouverte', async () => {
    await db.exec("update private.beta_features set mode = 'beta', editable = false where feature_key = 'quote_gap_review'");
    await db.exec(migration);
    const { rows } = await db.query<{ mode: string; editable: boolean }>("select mode, editable from private.beta_features where feature_key = 'quote_gap_review'");
    expect(rows).toEqual([{ mode: 'beta', editable: false }]);
  });
});
