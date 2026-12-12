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
        "update ai_models set is_active=true, availability='available' where model_id in ('gpt-6-luna','gpt-6.1-terra','gpt-6.2-sol'); create table plan_document_versions(id uuid primary key,project_id uuid,organization_id uuid,validation_status text default 'validated',deleted_at timestamptz); create function private.plan_measurement_enabled() returns boolean language sql as 'select true'",
      );
      await db.exec(
        readFileSync(
          'supabase/migrations/20261204133000_plan_ai_registry.sql',
          'utf8',
        ),
      );
      await db.exec("create table private.plan_measurement_settings(id boolean primary key, enabled boolean, max_pages int, max_file_bytes bigint, allowed_media_types text[]); insert into private.plan_measurement_settings values(true,true,50,20971520,array['application/pdf'])");
      await db.exec(readFileSync('supabase/migrations/20261204170000_takeoff_capabilities.sql', 'utf8'));
      const flags = await db.query("select feature_key from feature_entitlements where feature_key like 'plan_%' and limits->>'mode' in ('vision','local','study') and not enabled");
      expect(flags.rows).toHaveLength(18);
      await db.exec(readFileSync('supabase/migrations/20261204190000_plan_review_settlement.sql', 'utf8'));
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
      await db.query('insert into plan_document_versions(id,project_id,organization_id) values($1,$2,$3)', [
        version, project, org,
      ]);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [actor]);
      const capabilities = () => db.query<{ c: { enabled: boolean; auto_takeoff: boolean; local_ocr: boolean } }>('select get_plan_measurement_capability($1) c',[project]);
      expect((await capabilities()).rows[0].c).toMatchObject({enabled:true,auto_takeoff:false,local_ocr:false});
      await db.query("update feature_entitlements set enabled=true where feature_key='plan_auto_takeoff' and tier_id=private.organization_tier_id($1)",[org]);
      expect((await capabilities()).rows[0].c).toMatchObject({auto_takeoff:true,local_ocr:false});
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
      await db.exec('reset role');
      const reservation = randomUUID();
      await db.query(`insert into ai_budget_reservations
        (id,request_id,organization_id,user_id,tier_id,feature_key,model_id,estimated_cost_usd_micros,estimated_tokens,period_start,expires_at)
        select $1,$2,$3,$4,t.id,'plan_analysis',m.id,38000,12800,current_date,now()+interval '5 minutes'
        from subscription_tiers t,ai_models m where t.name='pro' and m.model_id='gpt-6.2-sol'`,
        [reservation,initial.id+':0',org,actor]);
      const receipt = {p_status:'success',p_provider_key:'openai',p_provider_request_id:'resp_fixture',
        p_reservation_id:reservation,p_input_tokens:100,p_output_tokens:20,p_cached_input_tokens:0,p_reasoning_tokens:0,
        p_actual_cost_usd_micros:400,p_latency_ms:2,p_routing_mode:'automatic'};
      const review = {observations:[],questions:[]};
      const settle = (claimId: string) => db.query<{saved:boolean}>('select settle_plan_visual_review($1,$2,$3) saved',[claimId,review,receipt]);
      await db.exec('set role authenticated');
      await expect(settle(initial.id)).rejects.toMatchObject({code:'42501'});
      await db.exec('reset role; set role service_role');
      await expect(settle(randomUUID())).rejects.toMatchObject({code:'42501'});
      expect((await settle(initial.id)).rows[0].saved).toBe(true);
      expect((await settle(initial.id)).rows[0].saved).toBe(true);
      await db.exec('reset role');
      expect((await db.query('select count(*)::int as n from ai_usage_events where reservation_id=$1',[reservation])).rows[0]).toEqual({n:1});
      await db.exec('set role service_role');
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
