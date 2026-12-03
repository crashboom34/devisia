import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

it(
  'keeps new rights closed, caches one review, and caps project selections across users',
  async () => {
    const db = new PGlite();
    try {
      for (
        const file of [
          'tests/fixtures/ai-control-center-prerequisites.sql',
          'supabase/migrations/20261201120000_ai_control_center.sql',
          'supabase/migrations/20261202120000_ai_commercial_policy.sql',
        ]
      ) {
        await db.exec(readFileSync(file, 'utf8'));
      }
      await db.exec(
        "update ai_models set is_active=true, availability='available' where model_id in ('gpt-6-luna','gpt-6.1-terra','gpt-6.2-sol'); create table plan_document_versions(id uuid primary key,project_id uuid,validation_status text default 'validated',deleted_at timestamptz); create function private.plan_measurement_enabled() returns boolean language sql as 'select true'",
      );
      await db.exec(
        readFileSync(
          'supabase/migrations/20261204133000_plan_ai_registry.sql',
          'utf8',
        ),
      );
      const rights = await db.query<{ enabled: boolean }>(
        "select enabled from feature_entitlements where feature_key in ('plan_page_review','plan_vision','architectural_render')",
      );
      expect(rights.rows).toHaveLength(9);
      expect(rights.rows.every((row) => row.enabled === false)).toBe(true);
      const policies = await db.query(
        "select fallback_model_id from plan_ai_policies where task_type='plan_page_review'",
      );
      expect(policies.rows).toEqual(Array(3).fill({ fallback_model_id: null }));
      const [actor, other, org, project, version] = Array.from(
        { length: 5 },
        () => randomUUID(),
      );
      await db.query('insert into auth.users(id) values($1),($2)', [
        actor,
        other,
      ]);
      await db.query(
        "insert into organizations(id,name,owner_user_id) values($1,'Atelier test',$2)",
        [org, actor],
      );
      await db.query('insert into projects(id,organization_id) values($1,$2)', [
        project,
        org,
      ]);
      await db.query("insert into organization_members(organization_id,user_id) values($1,$2),($1,$3)", [org, actor, other]);
      await db.query('insert into plan_document_versions(id,project_id) values($1,$2)', [
        version, project,
      ]);
      const claim = (user: string, page: number) =>
        db.query<{ receipt: { id: string; result: unknown } }>(
          'select claim_plan_page_review($1,$2,$3,$4,$5,1) receipt',
          [project, version, user, page, 'a'.repeat(64)],
        );
      await db.exec('set role authenticated');
      await expect(claim(actor, 1)).rejects.toThrow(/permission denied/);
      await expect(db.query('select * from plan_page_analysis_cache')).rejects
        .toThrow(/permission denied/);
      await db.exec('reset role; set role service_role');
      const initial = (await claim(actor, 1)).rows[0].receipt;
      expect(initial.result).toBeNull();
      expect((await claim(actor, 1)).rows[0].receipt.id).toBe(initial.id);
      await db.query(
        'select finish_plan_page_review($2,$1)',
        [JSON.stringify({ observations: [], questions: [] }), initial.id],
      );
      expect((await claim(actor, 1)).rows[0].receipt.result).toEqual({
        observations: [],
        questions: [],
      });
      await expect(claim(other, 2)).rejects.toThrow(/PLAN_PAGE_LIMIT/);
      await db.exec('reset role; set role authenticated');
      const history = () => db.query('select page, observation_count, question_count from list_plan_page_reviews($1,$2)', [project, version]);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [actor]);
      expect((await history()).rows).toEqual([{page: 1, observation_count: 0, question_count: 0}]);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [other]);
      expect((await history()).rows).toEqual([]);
      await db.exec('reset role');
      await db.query(
        'update plan_document_versions set deleted_at=now() where id=$1',
        [version],
      );
      expect(
        (await db.query<{ ok: boolean }>(
          'select finish_plan_page_review($1,$2) ok',
          [initial.id, '{}'],
        )).rows[0].ok,
      ).toBe(false);
      expect(
        (await db.query('select result from plan_page_analysis_cache')).rows,
      ).toEqual([{ result: null }]);
    } finally {
      await db.close();
    }
  },
  60_000,
);
