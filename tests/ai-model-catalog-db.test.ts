import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const prerequisites = readFileSync('tests/fixtures/ai-control-center-prerequisites.sql', 'utf8');
const controlCenter = readFileSync('supabase/migrations/20261201120000_ai_control_center.sql', 'utf8');
const catalog = readFileSync('supabase/migrations/20261214080000_ai_model_catalog_categories.sql', 'utf8');

describe('AI model catalog categories', () => {
  it('classifies existing rows without deleting references and blocks archived reactivation', async () => {
    const db = new PGlite();
    try {
      await db.exec(prerequisites);
      await db.exec(controlCenter);
      await db.exec(`
        update ai_models set availability='available', is_active=true where model_id='gpt-6-luna';
        update ai_models set supports_vision=true where model_id='gpt-6.1-terra';
        update ai_models set supports_vision=false,supports_audio=false,lifecycle_status='preview' where model_id='gpt-6.2-sol';
        update ai_models set supports_vision=false,supports_audio=false where model_id='gpt-6.2-astra';
      `);
      const before = (await db.query<{ count: number }>('select count(*)::int as count from ai_models')).rows[0].count;

      await db.exec(catalog);

      expect((await db.query<{ model_id: string; catalog_category: string }>(
        `select model_id,catalog_category from ai_models
         where model_id in ('gpt-6-luna','gpt-6.1-terra','gpt-6.2-sol','gpt-6.2-astra')
         order by model_id`,
      )).rows).toEqual([
        { model_id: 'gpt-6-luna', catalog_category: 'operational' },
        { model_id: 'gpt-6.1-terra', catalog_category: 'specialized' },
        { model_id: 'gpt-6.2-astra', catalog_category: 'archived' },
        { model_id: 'gpt-6.2-sol', catalog_category: 'experimental' },
      ]);
      expect((await db.query<{ count: number }>('select count(*)::int as count from ai_models')).rows[0].count).toBe(before);

      await db.exec('set role service_role');
      await db.query("update ai_models set availability='available',last_discovered_at=now() where model_id='gpt-6.2-astra'");
      await expect(db.query("update ai_models set is_active=true where model_id='gpt-6.2-astra'"))
        .rejects.toMatchObject({ code: '23514' });
      await db.query("update ai_providers set connection_status='connected',last_checked_at=now() where key='openai'");
      await db.query("update ai_models set catalog_category='operational',is_active=true where model_id='gpt-6.2-astra'");
      await db.exec('reset role');

      expect((await db.query("select catalog_category,is_active from ai_models where model_id='gpt-6.2-astra'")).rows[0])
        .toEqual({ catalog_category: 'operational', is_active: true });
      expect((await db.query<{ can_read: boolean; can_update: boolean; can_forge_availability: boolean; can_table_update: boolean; can_delete: boolean }>(`select
        has_column_privilege('authenticated','ai_models','catalog_category','select') as can_read,
        has_column_privilege('authenticated','ai_models','catalog_category','update') as can_update,
        has_column_privilege('authenticated','ai_models','availability','update') as can_forge_availability,
        has_table_privilege('authenticated','ai_models','update') as can_table_update,
        has_table_privilege('authenticated','ai_models','delete') as can_delete`)).rows[0])
        .toEqual({ can_read: true, can_update: true, can_forge_availability: false, can_table_update: false, can_delete: false });

      expect((await db.query<{ command: string }>(`select cmd as command from pg_policies
        where schemaname='public' and tablename='ai_models' order by cmd`)).rows)
        .toEqual([{ command: 'INSERT' }, { command: 'SELECT' }, { command: 'UPDATE' }]);
    } finally {
      await db.close();
    }
  }, 30_000);

  it('blocks incomplete activation and GPT-6.3 Astra, then admits a fully prepared model', async () => {
    const db = new PGlite();
    try {
      await db.exec(prerequisites);
      await db.exec(controlCenter);
      await db.exec(catalog);
      await db.exec('set role service_role');
      await db.query(`insert into ai_models(
        provider,model_id,display_name,is_active,availability,lifecycle_status,catalog_category
      ) values ('openai','gpt-test-candidate','GPT Test Candidate',false,'unknown','stable','experimental')`);

      await expect(db.query("update ai_models set is_active=true where model_id='gpt-test-candidate'"))
        .rejects.toMatchObject({ code: '23514' });
      await db.query(`update ai_models set catalog_category='operational',availability='available',last_discovered_at=now()
        where model_id='gpt-test-candidate'`);
      await db.query("update ai_providers set connection_status='connected',last_checked_at=now() where key='openai'");
      await expect(db.query("update ai_models set is_active=true where model_id='gpt-test-candidate'"))
        .rejects.toMatchObject({ code: '23514' });

      await db.query(`update ai_models set input_cost_usd_per_million=1,output_cost_usd_per_million=5,
        pricing_verified_at=now(),metadata_source='https://example.test/gpt-test-candidate',
        context_window_tokens=128000,max_output_tokens=16000,supports_structured_outputs=true
        where model_id='gpt-test-candidate'`);
      await db.query("update ai_models set is_active=true where model_id='gpt-test-candidate'");
      expect((await db.query("select is_active from ai_models where model_id='gpt-test-candidate'")).rows[0])
        .toEqual({ is_active: true });

      await expect(db.query("update ai_models set model_id='gpt-6.3-astra' where model_id='gpt-test-candidate'"))
        .rejects.toMatchObject({ code: '23514' });
      await expect(db.query("update ai_models set display_name='GPT-6.3 Astra' where model_id='gpt-test-candidate'"))
        .rejects.toMatchObject({ code: '23514' });
      await expect(db.query("update ai_models set input_cost_usd_per_million=null where model_id='gpt-test-candidate'"))
        .rejects.toMatchObject({ code: '23514' });
      await expect(db.query("update ai_models set context_window_tokens=null where model_id='gpt-test-candidate'"))
        .rejects.toMatchObject({ code: '23514' });
      await db.query("update ai_models set description='Édition non destructive' where model_id='gpt-test-candidate'");

      await expect(db.query(`insert into ai_models(
        provider,model_id,display_name,is_active,availability,lifecycle_status,catalog_category,
        input_cost_usd_per_million,output_cost_usd_per_million,pricing_verified_at,metadata_source,
        context_window_tokens,max_output_tokens,supports_structured_outputs,last_discovered_at
      ) values ('openai','gpt-6.3-astra','GPT-6.3 Astra',true,'available','stable','operational',
        1,5,now(),'https://example.test/astra',128000,16000,true,now())`))
        .rejects.toMatchObject({ code: '23514' });
    } finally {
      await db.close();
    }
  }, 30_000);
});
