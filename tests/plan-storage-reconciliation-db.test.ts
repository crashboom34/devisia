import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const prerequisites = readFileSync('tests/fixtures/ai-control-center-prerequisites.sql', 'utf8');
const foundation = readFileSync('supabase/migrations/20261204120000_plan_measurement_foundation.sql', 'utf8');
const reconciliation = readFileSync('supabase/migrations/20261204150000_plan_storage_reconciliation.sql', 'utf8');
const storageFixture = `
  create schema storage;
  create table storage.buckets(id text primary key,name text not null,owner uuid,created_at timestamptz,updated_at timestamptz,public boolean not null default false,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null references storage.buckets(id),name text not null,owner uuid,created_at timestamptz,updated_at timestamptz,last_accessed_at timestamptz,metadata jsonb,owner_id text);
  alter table storage.objects enable row level security;
  alter table public.estimates add column line_items jsonb not null default '[]'::jsonb;
  create or replace function auth.jwt() returns jsonb language sql stable as $$
    select jsonb_build_object('role',current_setting('request.jwt.claim.role',true),'sub',current_setting('request.jwt.claim.sub',true));
  $$;
`;

describe('Plan storage reconciliation contracts', () => {
  it('keeps active validated objects, isolates tenants and durably retries bounded purges', async () => {
    const db = new PGlite();
    const owner = randomUUID(), outsider = randomUUID(), organization = randomUUID(), project = randomUUID();
    const abandonedDocument = randomUUID(), abandonedVersion = randomUUID();
    const activeDocument = randomUUID(), activeVersion = randomUUID();
    try {
      await db.exec(prerequisites);
      await db.exec(storageFixture);
      await db.exec(foundation);
      await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4)', [owner,'owner@test.invalid',outsider,'outsider@test.invalid']);
      await db.query("insert into organizations(id,name,owner_user_id) values ($1,'Storage QA',$2)",[organization,owner]);
      await db.query("insert into organization_members(organization_id,user_id,role) values ($1,$2,'owner')",[organization,owner]);
      await db.query("insert into projects(id,organization_id,user_id,title) values ($1,$2,$3,'Storage QA')",[project,organization,owner]);
      await db.query(`insert into plan_documents(id,organization_id,project_id,original_file_name,media_type,classification,created_by,created_at)
        values ($1,$2,$3,'abandoned.pdf','application/pdf','floor_plan',$4,now()-interval '3 hours'),
               ($5,$2,$3,'active.pdf','application/pdf','floor_plan',$4,now()-interval '3 hours')`,
        [abandonedDocument,organization,project,owner,activeDocument]);
      await db.query(`insert into plan_document_versions(id,document_id,organization_id,project_id,version_number,storage_path,file_size_bytes,validation_status,created_by,created_at,sha256_hex,page_count,validated_at)
        values ($1,$2,$3,$4,1,$5,1200,'quarantined',$6,now()-interval '3 hours',null,null,null),
               ($7,$8,$3,$4,1,$9,1200,'validated',$6,now()-interval '3 hours',repeat('a',64),1,now()-interval '3 hours')`,
        [abandonedVersion,abandonedDocument,organization,project,`${organization}/${project}/${abandonedDocument}/${abandonedVersion}`,owner,activeVersion,activeDocument,`${organization}/${project}/${activeDocument}/${activeVersion}`]);
      await db.exec(reconciliation);

      await db.query("select set_config('request.jwt.claim.role','authenticated',false)");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[outsider]);
      await db.exec('set role authenticated');
      expect((await db.query('select count(*)::int count from plan_document_versions')).rows[0]).toEqual({count:0});
      await expect(db.query("select claim_stale_plan_storage(now()-interval '135 minutes',10)")).rejects.toMatchObject({code:'42501'});

      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.role','service_role',false)");
      await db.exec('set role service_role');
      await expect(db.query("select count_stale_plan_storage(now()-interval '2 hours')")).rejects.toMatchObject({code:'22023'});
      expect((await db.query<{count:number}>("select count_stale_plan_storage(now()-interval '135 minutes') count")).rows[0]).toEqual({count:1});
      const first = (await db.query<{receipt_id:string;version_id:string}>("select * from claim_stale_plan_storage(now()-interval '135 minutes',10)")).rows;
      expect(first).toHaveLength(1);
      expect(first[0].version_id).toBe(abandonedVersion);
      expect((await db.query('select validation_status,rejection_reason from plan_document_versions where id=$1',[abandonedVersion])).rows[0])
        .toEqual({validation_status:'rejected',rejection_reason:'ABANDONED_UPLOAD'});
      expect(await db.query('select status,attempt_count,reason_code from private.plan_storage_purge_receipts where version_id=$1',[abandonedVersion]).then(r=>r.rows[0]))
        .toEqual({status:'pending',attempt_count:1,reason_code:'ABANDONED_UPLOAD'});
      expect((await db.query<{finished:boolean}>("select finish_plan_storage_purge($1,false,'STORAGE_DELETE_FAILED') finished",[first[0].receipt_id])).rows[0]).toEqual({finished:true});
      const retried=(await db.query<{receipt_id:string}>("select * from claim_stale_plan_storage(now()-interval '135 minutes',1)")).rows[0];
      expect((await db.query<{finished:boolean}>('select finish_plan_storage_purge($1,true,null) finished',[retried.receipt_id])).rows[0]).toEqual({finished:true});
      expect(await db.query('select status,attempt_count,last_error_code from private.plan_storage_purge_receipts where version_id=$1',[abandonedVersion]).then(r=>r.rows[0]))
        .toEqual({status:'purged',attempt_count:2,last_error_code:null});
      expect((await db.query<{count:number}>("select count_stale_plan_storage(now()-interval '135 minutes') count")).rows[0]).toEqual({count:0});

      await db.exec('reset role');
      await db.query('update private.plan_measurement_settings set enabled=true');
      await db.query("select set_config('request.jwt.claim.role','authenticated',false)");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
      await db.exec('set role authenticated');
      await db.query('select delete_plan_document($1,$2)',[project,activeDocument]);
      await db.exec('reset role');
      expect(await db.query('select status,reason_code from private.plan_storage_purge_receipts where version_id=$1',[activeVersion]).then(r=>r.rows[0]))
        .toEqual({status:'pending',reason_code:'DELETED_DOCUMENT'});
      await db.query("update private.plan_storage_purge_receipts set updated_at=now()-interval '16 minutes' where version_id=$1",[activeVersion]);
      await db.query("select set_config('request.jwt.claim.role','service_role',false)");
      await db.exec('set role service_role');
      expect((await db.query<{count:number}>("select count_stale_plan_storage(now()-interval '135 minutes') count")).rows[0]).toEqual({count:1});
      const deletion=(await db.query<{receipt_id:string;version_id:string}>("select * from claim_stale_plan_storage(now()-interval '135 minutes',1)")).rows[0];
      expect(deletion.version_id).toBe(activeVersion);
      expect((await db.query<{finished:boolean}>('select finish_plan_storage_purge($1,true,null) finished',[deletion.receipt_id])).rows[0]).toEqual({finished:true});
    } finally {
      await db.close();
    }
  }, 30_000);
});
