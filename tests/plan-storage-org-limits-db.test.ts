import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const prerequisites = readFileSync('tests/fixtures/ai-control-center-prerequisites.sql','utf8');
const foundation = readFileSync('supabase/migrations/20261204120000_plan_measurement_foundation.sql','utf8');
const reconciliation = readFileSync('supabase/migrations/20261204150000_plan_storage_reconciliation.sql','utf8');
const limits = readFileSync('supabase/migrations/20261204200000_plan_storage_org_limits.sql','utf8');
const storageFixture = `
  create schema storage;
  create table storage.buckets(id text primary key,name text not null,owner uuid,created_at timestamptz,updated_at timestamptz,public boolean not null default false,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null references storage.buckets(id),name text not null,owner uuid,created_at timestamptz,updated_at timestamptz,last_accessed_at timestamptz,metadata jsonb,owner_id text);
  alter table storage.objects enable row level security;
  alter table public.estimates add column line_items jsonb not null default '[]'::jsonb;
  create or replace function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
`;

describe('Plan storage organization limits',()=>{
  it('refuses bytes, quarantine and hourly excess independently per tenant',async()=>{
    const db=new PGlite();
    const owner=randomUUID();
    const orgA=randomUUID(),orgB=randomUUID(),projectA=randomUUID(),projectB=randomUUID();
    try {
      await db.exec(prerequisites); await db.exec(storageFixture); await db.exec(foundation); await db.exec(reconciliation); await db.exec(limits);
      await db.query('insert into auth.users(id,email) values ($1,$2)',[owner,'owner@test.invalid']);
      await db.query("insert into organizations(id,name,owner_user_id) values ($1,'A',$3),($2,'B',$3)",[orgA,orgB,owner]);
      await db.query("insert into projects(id,organization_id,user_id,title) values ($1,$2,$5,'A'),($3,$4,$5,'B')",[projectA,orgA,projectB,orgB,owner]);
      const addVersion=async(org:string,project:string,status:'quarantined'|'validated'|'rejected',bytes:number)=>{
        const document=randomUUID(),version=randomUUID();
        await db.query(`insert into plan_documents(id,organization_id,project_id,original_file_name,media_type,classification,created_by)
          values ($1,$2,$3,'fixture.pdf','application/pdf','floor_plan',$4)`,[document,org,project,owner]);
        return db.query(`insert into plan_document_versions(id,document_id,organization_id,project_id,version_number,storage_path,file_size_bytes,validation_status,created_by,sha256_hex,page_count,validated_at,rejection_reason)
          values ($1,$2,$3,$4,1,$5,$6,$7,$8,
            case when $7='validated' then repeat('a',64) else null end,
            case when $7='validated' then 1 else null end,
            case when $7='validated' then now() else null end,
            case when $7='rejected' then 'FIXTURE_REJECTED' else null end)`,
          [version,document,org,project,`${org}/${project}/${document}/${version}`,bytes,status,owner]);
      };

      for(let index=0;index<4;index+=1) await addVersion(orgA,projectA,'quarantined',1024);
      await expect(addVersion(orgA,projectA,'quarantined',1024)).rejects.toMatchObject({code:'23514',message:'PLAN_STORAGE_QUARANTINE_LIMIT'});
      await expect(addVersion(orgB,projectB,'quarantined',1024)).resolves.toBeDefined();

      await db.query('update private.plan_measurement_settings set max_org_quarantined=100');
      for(let index=4;index<30;index+=1) await addVersion(orgA,projectA,'rejected',1024);
      await expect(addVersion(orgA,projectA,'rejected',1024)).rejects.toMatchObject({code:'23514',message:'PLAN_STORAGE_ADMISSION_RATE'});
      await expect(addVersion(orgB,projectB,'rejected',1024)).resolves.toBeDefined();

      const orgC=randomUUID(),projectC=randomUUID();
      await db.query("insert into organizations(id,name,owner_user_id) values ($1,'C',$2)",[orgC,owner]);
      await db.query("insert into projects(id,organization_id,user_id,title) values ($1,$2,$3,'C')",[projectC,orgC,owner]);
      await addVersion(orgC,projectC,'rejected',1073741824);
      await db.query("insert into private.plan_storage_purge_receipts(version_id,storage_path,status,reason_code,last_error_code) select id,storage_path,'retry','REJECTED_FILE','STORAGE_DELETE_FAILED' from plan_document_versions where organization_id=$1",[orgC]);
      await expect(addVersion(orgC,projectC,'validated',1)).rejects.toMatchObject({code:'23514',message:'PLAN_STORAGE_ORG_BYTES'});
      await db.query("update private.plan_storage_purge_receipts set status='purged',last_error_code=null,purged_at=now() where version_id in (select id from plan_document_versions where organization_id=$1)",[orgC]);
      await expect(addVersion(orgC,projectC,'validated',1)).resolves.toBeDefined();

      const orgD=randomUUID(),projectD=randomUUID();
      await db.query("insert into organizations(id,name,owner_user_id) values ($1,'D',$2)",[orgD,owner]);
      await db.query("insert into projects(id,organization_id,user_id,title) values ($1,$2,$3,'D')",[projectD,orgD,owner]);
      await addVersion(orgD,projectD,'validated',1073741824);
      await db.query('update plan_document_versions set deleted_at=now() where organization_id=$1',[orgD]);
      await expect(addVersion(orgD,projectD,'validated',1)).rejects.toMatchObject({code:'23514',message:'PLAN_STORAGE_ORG_BYTES'});
      await db.query("update private.plan_storage_purge_receipts set status='purged',purged_at=now() where version_id in (select id from plan_document_versions where organization_id=$1)",[orgD]);
      await expect(addVersion(orgD,projectD,'validated',1)).resolves.toBeDefined();
    } finally { await db.close(); }
  },60_000);
});
