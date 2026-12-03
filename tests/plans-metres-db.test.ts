import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const prerequisites = readFileSync('tests/fixtures/ai-control-center-prerequisites.sql', 'utf8');
const migration = readFileSync('supabase/migrations/20261204120000_plan_measurement_foundation.sql', 'utf8');
const storageFixture = `
  create schema storage;
  create table storage.buckets(id text primary key,name text not null,public boolean not null default false,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null references storage.buckets(id),name text not null,owner_id text);
  alter table storage.objects enable row level security;
  alter table public.estimates add column line_items jsonb not null default '[]'::jsonb;
  create or replace function auth.jwt() returns jsonb language sql stable as $$
    select jsonb_build_object('role',current_setting('request.jwt.claim.role',true),'sub',current_setting('request.jwt.claim.sub',true));
  $$;
`;

describe('Plans and measurements database contracts', () => {
  it('keeps the feature closed, tenant-scoped, traceable and financially safe', async () => {
    const db = new PGlite();
    const owner = randomUUID();
    const member = randomUUID();
    const outsider = randomUUID();
    const organization = randomUUID();
    const project = randomUUID();
    try {
      await db.exec(prerequisites);
      await db.exec(storageFixture);
      await db.exec(migration);
      expect((await db.query('select enabled,max_pages,max_file_bytes from private.plan_measurement_settings')).rows[0])
        .toEqual({ enabled: false, max_pages: 50, max_file_bytes: 20_971_520 });
      await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4),($5,$6)', [owner,'owner@test.invalid',member,'member@test.invalid',outsider,'outsider@test.invalid']);
      await db.query("insert into organizations(id,name,owner_user_id) values ($1,'Test plans',$2)",[organization,owner]);
      await db.query("insert into organization_members(organization_id,user_id,role) values ($1,$2,'owner'),($1,$3,'member')",[organization,owner,member]);
      await db.query("insert into projects(id,organization_id,user_id,title) values ($1,$2,$3,'Plan test')",[project,organization,owner]);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[member]);
      await db.exec('set role authenticated');
      expect((await db.query<{ capability: Record<string,unknown> }>('select get_plan_measurement_capability($1) capability',[project])).rows[0].capability).toMatchObject({ enabled:false,maxPages:50 });
      await expect(db.query("select create_plan_document_version($1,'plan.pdf','application/pdf','floor_plan',1200,null)",[project])).rejects.toMatchObject({code:'55000'});

      await db.exec('reset role');
      await db.query('update private.plan_measurement_settings set enabled=true');
      await db.exec('set role authenticated');
      const version=(await db.query<{ id:string; document_id:string }>("select (created).id,(created).document_id from (select create_plan_document_version($1,'plan.pdf','application/pdf','floor_plan',1200,null) created) result",[project])).rows[0];
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.role','service_role',false)");
      await db.exec('set role service_role');
      await db.query("select finalize_plan_document_version($1,$2,repeat('a',64),1,true,null)",[version.id,member]);
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.role','authenticated',false)");
      await db.exec('set role authenticated');
      const source={page:1,pageSize:{width:842,height:595,unit:'pt'},normalizedPoints:[{x:0.1,y:0.1},{x:0.9,y:0.1}],scale:{drawingUnits:673.6,realUnits:4,unit:'m'}};
      const measurement=(await db.query<{id:string}>(`insert into plan_measurements(organization_id,project_id,document_version_id,page_number,kind,label,quantity,unit,method,source,created_by,updated_by)
        values($1,$2,$3,1,'length','Mur nord',4,'m','geometric',$4,$5,$5) returning id`,[organization,project,version.id,source,member])).rows[0];
      await expect(db.query("update plan_measurements set status='validated' where id=$1",[measurement.id])).rejects.toMatchObject({code:'42501'});

      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
      await db.exec('set role authenticated');
      await db.query("update plan_measurements set status='validated' where id=$1",[measurement.id]);
      expect((await db.query('select action,count(*)::int count from plan_measurement_audit_log group by action order by action')).rows).toEqual([
        {action:'insert',count:1},{action:'update',count:1},
      ]);
      const firstProposal=(await db.query<{id:string}>('select (created).id from (select create_plan_quote_proposal($1,$2,$3) created) result',[project,[measurement.id],randomUUID()])).rows[0];
      await db.query("update plan_measurements set status='rejected' where id=$1",[measurement.id]);
      await expect(db.query('select apply_plan_quote_proposal($1,$2)',[firstProposal.id,randomUUID()])).rejects.toMatchObject({code:'55000'});
      await db.query("update plan_measurements set status='validated' where id=$1",[measurement.id]);
      const applyKey=randomUUID();
      const secondProposal=(await db.query<{id:string}>('select (created).id from (select create_plan_quote_proposal($1,$2,$3) created) result',[project,[measurement.id],randomUUID()])).rows[0];
      const estimate=(await db.query<{id:string;quote_status:string;is_active:boolean}>('select (applied).id,(applied).quote_status,(applied).is_active from (select apply_plan_quote_proposal($1,$2) applied) result',[secondProposal.id,applyKey])).rows[0];
      expect(estimate).toMatchObject({quote_status:'draft',is_active:false});
      expect((await db.query<{id:string}>('select (applied).id from (select apply_plan_quote_proposal($1,$2) applied) result',[secondProposal.id,applyKey])).rows[0].id).toBe(estimate.id);
      await db.exec('reset role');
      await expect(db.query("update estimates set quote_status='accepted' where id=$1",[estimate.id])).rejects.toMatchObject({code:'23514'});
      await db.query(`update estimates set categories=jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(categories,
        '{0,items,0,unit_price_ht}','100'::jsonb),'{0,items,0,amount_ht}','400'::jsonb),'{0,items,0,tva_amount}','80'::jsonb),
        '{0,items,0,amount_ttc}','480'::jsonb),'{0,subtotal_ht}','400'::jsonb),'{0,subtotal_ttc}','480'::jsonb),
        total_amount=480,total_ht=400,total_tva=80,total_ttc=480,quote_status='accepted' where id=$1`,[estimate.id]);
      expect((await db.query('select quote_status,total_ttc from estimates where id=$1',[estimate.id])).rows[0]).toEqual({quote_status:'accepted',total_ttc:'480'});
      await expect(db.query('select delete_plan_document($1,$2)',[project,version.document_id])).rejects.toMatchObject({code:'23514'});

      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[outsider]);
      await db.exec('set role authenticated');
      expect((await db.query('select count(*)::int count from plan_documents')).rows[0]).toEqual({count:0});
      await db.exec('reset role');
      await db.query('update private.plan_measurement_settings set enabled=false');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
      await db.exec('set role authenticated');
      expect((await db.query('select count(*)::int count from plan_documents')).rows[0]).toEqual({count:0});
      await expect(db.query('select apply_plan_quote_proposal($1,$2)',[secondProposal.id,applyKey])).rejects.toMatchObject({code:'55000'});
    } finally {
      await db.close();
    }
  },30_000);
});
