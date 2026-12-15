import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const prerequisites = readFileSync('tests/fixtures/ai-control-center-prerequisites.sql', 'utf8');
const foundation = readFileSync('supabase/migrations/20261204120000_plan_measurement_foundation.sql', 'utf8');
const reconciliation = readFileSync('supabase/migrations/20261204150000_plan_storage_reconciliation.sql', 'utf8');
const limits = readFileSync('supabase/migrations/20261204200000_plan_storage_org_limits.sql', 'utf8');
const orphanReconciliation = readFileSync('supabase/migrations/20261204210000_plan_storage_orphan_reconciliation.sql', 'utf8');

const storageFixture = `
  create schema storage;
  create table storage.buckets(id text primary key,name text not null,owner uuid,created_at timestamptz,updated_at timestamptz,public boolean not null default false,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null references storage.buckets(id),name text not null,owner uuid,created_at timestamptz,updated_at timestamptz,last_accessed_at timestamptz,metadata jsonb,owner_id text,unique(bucket_id,name));
  alter table storage.objects enable row level security;
  alter table public.estimates add column line_items jsonb not null default '[]'::jsonb;
  create or replace function auth.jwt() returns jsonb language sql stable as $$
    select jsonb_build_object('role',current_setting('request.jwt.claim.role',true),'sub',current_setting('request.jwt.claim.sub',true));
  $$;
`;

type SeedVersionOptions = {
  organization: string;
  project: string;
  owner: string;
  status: 'quarantined' | 'validated' | 'rejected';
  declaredBytes: number;
  age: string;
  deleted?: boolean;
};

async function seedVersion(db: PGlite, options: SeedVersionOptions) {
  const document = randomUUID();
  const version = randomUUID();
  const storagePath = `${options.organization}/${options.project}/${document}/${version}`;
  await db.query(`insert into plan_documents(id,organization_id,project_id,original_file_name,media_type,classification,created_by,created_at,deleted_at)
    values ($1,$2,$3,'fixture.pdf','application/pdf','floor_plan',$4,now()-$5::interval,case when $6 then now() else null end)`,
  [document, options.organization, options.project, options.owner, options.age, options.deleted ?? false]);
  await db.query(`insert into plan_document_versions(
      id,document_id,organization_id,project_id,version_number,storage_path,file_size_bytes,
      validation_status,rejection_reason,sha256_hex,page_count,validated_at,created_by,created_at,deleted_at
    ) values (
      $1,$2,$3,$4,1,$5,$6,$7,
      case when $7='rejected' then 'FIXTURE_REJECTED' else null end,
      case when $7='validated' then repeat('a',64) else null end,
      case when $7='validated' then 1 else null end,
      case when $7='validated' then now()-$9::interval else null end,
      $8,now()-$9::interval,case when $10 then now() else null end
    )`, [version, document, options.organization, options.project, storagePath, options.declaredBytes,
      options.status, options.owner, options.age, options.deleted ?? false]);
  return { document, version, storagePath };
}

async function seedPurgedReceipt(db: PGlite, version: string, storagePath: string, reason: 'REJECTED_FILE' | 'DELETED_DOCUMENT') {
  await db.query(`insert into private.plan_storage_purge_receipts(
      version_id,storage_path,status,reason_code,attempt_count,purged_at,updated_at
    ) values ($1,$2,'purged',$3,1,now(),now())`, [version, storagePath, reason]);
}

async function seedCatalogObject(db: PGlite, bucket: string, storagePath: string, metadata: Record<string, unknown>) {
  await db.query('insert into storage.objects(bucket_id,name,metadata) values ($1,$2,$3::jsonb)',
    [bucket, storagePath, JSON.stringify(metadata)]);
}

async function createOrganization(db: PGlite, owner: string, name: string) {
  const organization = randomUUID();
  const project = randomUUID();
  await db.query('insert into organizations(id,name,owner_user_id) values ($1,$2,$3)', [organization, name, owner]);
  await db.query('insert into projects(id,organization_id,user_id,title) values ($1,$2,$3,$4)', [project, organization, owner, name]);
  return { organization, project };
}

async function insertVersion(db: PGlite, version: string, document: string, organization: string, project: string,
  owner: string, storagePath: string, bytes: number) {
  return db.query(`insert into plan_document_versions(
      id,document_id,organization_id,project_id,version_number,storage_path,file_size_bytes,
      validation_status,sha256_hex,page_count,validated_at,created_by
    ) values ($1,$2,$3,$4,1,$5,$6,'validated',repeat('b',64),1,now(),$7)`,
  [version, document, organization, project, storagePath, bytes, owner]);
}

describe('Plan storage orphan reconciliation', () => {
  it('reclaims only exact terminal catalogue orphans after the safety cutoff and resumes idempotently', async () => {
    const db = new PGlite();
    const owner = randomUUID();
    try {
      await db.exec(prerequisites);
      await db.exec(storageFixture);
      await db.exec(foundation);
      await db.exec(reconciliation);
      await db.exec(limits);
      await db.exec(orphanReconciliation);
      await db.query('insert into auth.users(id,email) values ($1,$2)', [owner, 'storage-orphan@test.invalid']);
      await db.query("insert into storage.buckets(id,name,public) values ('other-bucket','other-bucket',false)");
      const { organization, project } = await createOrganization(db, owner, 'Reconciliation');

      const rejected = await seedVersion(db, { organization, project, owner, status: 'rejected', declaredBytes: 1200, age: '4 hours' });
      await seedPurgedReceipt(db, rejected.version, rejected.storagePath, 'REJECTED_FILE');
      await seedCatalogObject(db, 'project-plans', rejected.storagePath, { size: 1200 });

      const deleted = await seedVersion(db, { organization, project, owner, status: 'validated', declaredBytes: 1300, age: '3 hours', deleted: true });
      await seedPurgedReceipt(db, deleted.version, deleted.storagePath, 'DELETED_DOCUMENT');
      await seedCatalogObject(db, 'project-plans', deleted.storagePath, { size: 1300 });

      const wrongBucket = await seedVersion(db, { organization, project, owner, status: 'rejected', declaredBytes: 1400, age: '3 hours' });
      await seedPurgedReceipt(db, wrongBucket.version, wrongBucket.storagePath, 'REJECTED_FILE');
      await seedCatalogObject(db, 'other-bucket', wrongBucket.storagePath, { size: 1400 });

      const nonTerminal = await seedVersion(db, { organization, project, owner, status: 'validated', declaredBytes: 1500, age: '3 hours' });
      await seedPurgedReceipt(db, nonTerminal.version, nonTerminal.storagePath, 'REJECTED_FILE');
      await seedCatalogObject(db, 'project-plans', nonTerminal.storagePath, { size: 1500 });

      const recent = await seedVersion(db, { organization, project, owner, status: 'rejected', declaredBytes: 1600, age: '1 hour' });
      await seedPurgedReceipt(db, recent.version, recent.storagePath, 'REJECTED_FILE');
      await seedCatalogObject(db, 'project-plans', recent.storagePath, { size: 1600 });

      await db.query("select set_config('request.jwt.claim.role','authenticated',false)");
      await db.exec('set role authenticated');
      await expect(db.query("select count_stale_plan_storage(now()-interval '135 minutes')"))
        .rejects.toMatchObject({ code: '42501' });
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.role','service_role',false)");
      await db.exec('set role service_role');
      await expect(db.query("select count_stale_plan_storage(now()-interval '2 hours')"))
        .rejects.toMatchObject({ code: '22023' });
      expect((await db.query<{ count: number }>("select count_stale_plan_storage(now()-interval '135 minutes') count")).rows[0]).toEqual({ count: 2 });

      const firstClaim = (await db.query<{ receipt_id: string; version_id: string }>(
        "select * from claim_stale_plan_storage(now()-interval '135 minutes',1)"
      )).rows;
      expect(firstClaim).toHaveLength(1);
      expect(firstClaim[0].version_id).toBe(rejected.version);
      expect(await db.query('select status,attempt_count,purged_at from private.plan_storage_purge_receipts where version_id=$1', [rejected.version]).then(result => result.rows[0]))
        .toEqual({ status: 'pending', attempt_count: 2, purged_at: null });
      expect((await db.query<{ count: number }>("select count_stale_plan_storage(now()-interval '135 minutes') count")).rows[0]).toEqual({ count: 1 });

      expect((await db.query<{ finished: boolean }>('select finish_plan_storage_purge($1,true,null) finished', [firstClaim[0].receipt_id])).rows[0])
        .toEqual({ finished: true });
      expect((await db.query<{ count: number }>("select count_stale_plan_storage(now()-interval '135 minutes') count")).rows[0]).toEqual({ count: 2 });

      const resumed = (await db.query<{ receipt_id: string; version_id: string }>(
        "select * from claim_stale_plan_storage(now()-interval '135 minutes',2)"
      )).rows;
      expect(new Set(resumed.map(row => row.version_id))).toEqual(new Set([rejected.version, deleted.version]));
      await db.exec('reset role');
      await db.query("delete from storage.objects where bucket_id='project-plans' and name=any($1::text[])", [[rejected.storagePath, deleted.storagePath]]);
      await db.query("select set_config('request.jwt.claim.role','service_role',false)");
      await db.exec('set role service_role');
      for (const receipt of resumed) {
        expect((await db.query<{ finished: boolean }>('select finish_plan_storage_purge($1,true,null) finished', [receipt.receipt_id])).rows[0])
          .toEqual({ finished: true });
      }
      expect((await db.query<{ count: number }>("select count_stale_plan_storage(now()-interval '135 minutes') count")).rows[0]).toEqual({ count: 0 });
      expect((await db.query("select * from claim_stale_plan_storage(now()-interval '135 minutes',10)")).rows).toEqual([]);
      expect((await db.query<{ finished: boolean }>('select finish_plan_storage_purge_for_version($1,true,null) finished', [rejected.version])).rows[0])
        .toEqual({ finished: false });
    } finally {
      await db.close();
    }
  }, 60_000);

  it('reserves the greater declared or catalogue size until the exact object disappears', async () => {
    const db = new PGlite();
    const owner = randomUUID();
    try {
      await db.exec(prerequisites);
      await db.exec(storageFixture);
      await db.exec(foundation);
      await db.exec(reconciliation);
      await db.exec(limits);
      await db.exec(orphanReconciliation);
      await db.query('insert into auth.users(id,email) values ($1,$2)', [owner, 'storage-quota@test.invalid']);
      await db.query('update private.plan_measurement_settings set max_org_retained_bytes=1048576,max_org_quarantined=100,max_org_admissions_per_hour=100');

      for (const fixture of [
        { name: 'Catalogue size', declared: 600_000, metadata: { size: 900_000 } },
        { name: 'Declared size', declared: 900_000, metadata: { size: 600_000 } },
        { name: 'Maximum-file fallback', declared: 600_000, metadata: {} },
      ]) {
        const { organization, project } = await createOrganization(db, owner, fixture.name);
        const retained = await seedVersion(db, {
          organization, project, owner, status: 'rejected', declaredBytes: fixture.declared, age: '3 hours',
        });
        await seedPurgedReceipt(db, retained.version, retained.storagePath, 'REJECTED_FILE');
        await seedCatalogObject(db, 'project-plans', retained.storagePath, fixture.metadata);

        const document = randomUUID();
        const version = randomUUID();
        const storagePath = `${organization}/${project}/${document}/${version}`;
        await db.query(`insert into plan_documents(id,organization_id,project_id,original_file_name,media_type,classification,created_by)
          values ($1,$2,$3,'new.pdf','application/pdf','floor_plan',$4)`, [document, organization, project, owner]);
        await expect(insertVersion(db, version, document, organization, project, owner, storagePath, 200_000))
          .rejects.toMatchObject({ code: '23514', message: 'PLAN_STORAGE_ORG_BYTES' });

        await db.query("delete from storage.objects where bucket_id='project-plans' and name=$1", [retained.storagePath]);
        await expect(insertVersion(db, version, document, organization, project, owner, storagePath, 200_000)).resolves.toBeDefined();
      }
    } finally {
      await db.close();
    }
  }, 60_000);
});
