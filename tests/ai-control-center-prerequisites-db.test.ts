import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const baseSchema = readFileSync('tests/fixtures/ai-control-center-prerequisites.sql', 'utf8');
const compatibility = readFileSync(
  'supabase/migrations/20261201115900_ai_control_center_prerequisites.sql',
  'utf8',
);
const controlCenter = readFileSync('supabase/migrations/20261201120000_ai_control_center.sql', 'utf8');
const estimateReview = readFileSync('supabase/migrations/20261201120100_ai_estimate_review.sql', 'utf8');
const commercialPolicy = readFileSync('supabase/migrations/20261202120000_ai_commercial_policy.sql', 'utf8');

async function production42LikeDatabase() {
  const db = new PGlite();
  await db.exec(baseSchema);
  await db.exec('alter table public.ai_models drop column updated_at');
  return db;
}

describe('AI Control Center compatibility prerequisite', () => {
  it('reproduces the immutable migration failure when production 42 lacks ai_models.updated_at', async () => {
    const db = await production42LikeDatabase();
    try {
      await expect(db.exec(controlCenter)).rejects.toMatchObject({ code: '42703' });
      expect((await db.query<{ exists: boolean }>(`
        select exists (
          select 1 from information_schema.columns
          where table_schema='public' and table_name='ai_models' and column_name='updated_at'
        ) as exists`)).rows[0]).toEqual({ exists: false });
    } finally {
      await db.close();
    }
  }, 30_000);

  it('adds only the missing column, replays idempotently and unblocks the immutable migration', async () => {
    const db = await production42LikeDatabase();
    try {
      const before = await db.query<{ count: number }>('select count(*)::int as count from ai_models');
      await db.exec(compatibility);
      await db.exec(compatibility);

      const column = (await db.query<{
        data_type: string;
        nullable: string;
        default_value: string | null;
      }>(`
        select data_type,is_nullable as nullable,column_default as default_value
        from information_schema.columns
        where table_schema='public' and table_name='ai_models' and column_name='updated_at'
      `)).rows[0];
      expect(column.data_type).toBe('timestamp with time zone');
      expect(column.nullable).toBe('NO');
      expect(column.default_value).toContain('now()');
      expect((await db.query<{ count: number }>('select count(*)::int as count from ai_models')).rows)
        .toEqual(before.rows);

      await db.exec(controlCenter);
      await db.exec(estimateReview);
      await db.exec(commercialPolicy);
      expect((await db.query<{ enabled: string }>(`
        select tgenabled as enabled from pg_trigger
        where tgname='set_ai_models_updated_at_control_center'
      `)).rows[0]).toEqual({ enabled: 'O' });
      expect((await db.query<{ count: number }>(`
        select count(*)::int as count
        from private.ai_control_center_seed_versions
        where version='20261202120000'
      `)).rows[0]).toEqual({ count: 1 });
    } finally {
      await db.close();
    }
  }, 30_000);

  it('preserves an existing QA column, value and default', async () => {
    const db = new PGlite();
    try {
      await db.exec(baseSchema);
      const existing = (await db.query<{ id: string }>(`
        insert into ai_models(provider,model_id,display_name,updated_at)
        values ('openai','qa-existing','QA existing','2025-01-02T03:04:05Z')
        returning id`)).rows[0];
      await db.exec('alter table ai_models alter column updated_at set default clock_timestamp()');
      const before = (await db.query<{ value: string; default_value: string | null }>(`
        select model.updated_at::text as value,column_default as default_value
        from ai_models model
        cross join information_schema.columns column_info
        where model.id=$1 and column_info.table_schema='public'
          and column_info.table_name='ai_models' and column_info.column_name='updated_at'
      `, [existing.id])).rows[0];

      await db.exec(compatibility);

      const after = (await db.query<{ value: string; default_value: string | null }>(`
        select model.updated_at::text as value,column_default as default_value
        from ai_models model
        cross join information_schema.columns column_info
        where model.id=$1 and column_info.table_schema='public'
          and column_info.table_name='ai_models' and column_info.column_name='updated_at'
      `, [existing.id])).rows[0];
      expect(after).toEqual(before);
    } finally {
      await db.close();
    }
  }, 30_000);

  it('is a no-op when applied after the historical 44-version QA migrations', async () => {
    const db = new PGlite();
    try {
      await db.exec(baseSchema);
      await db.exec(controlCenter);
      await db.exec(estimateReview);
      const before = (await db.query<{
        models: number;
        updated_values: number;
        default_value: string | null;
        trigger_enabled: string;
      }>(`
        select
          (select count(*)::int from ai_models) as models,
          (select count(*)::int from ai_models where updated_at is not null) as updated_values,
          column_info.column_default as default_value,
          trigger_info.tgenabled as trigger_enabled
        from information_schema.columns column_info
        cross join pg_trigger trigger_info
        where column_info.table_schema='public'
          and column_info.table_name='ai_models'
          and column_info.column_name='updated_at'
          and trigger_info.tgname='set_ai_models_updated_at_control_center'
      `)).rows[0];

      await db.exec(compatibility);

      const after = (await db.query<typeof before>(`
        select
          (select count(*)::int from ai_models) as models,
          (select count(*)::int from ai_models where updated_at is not null) as updated_values,
          column_info.column_default as default_value,
          trigger_info.tgenabled as trigger_enabled
        from information_schema.columns column_info
        cross join pg_trigger trigger_info
        where column_info.table_schema='public'
          and column_info.table_name='ai_models'
          and column_info.column_name='updated_at'
          and trigger_info.tgname='set_ai_models_updated_at_control_center'
      `)).rows[0];
      expect(after).toEqual(before);
    } finally {
      await db.close();
    }
  }, 30_000);
});
