import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const prerequisites = readFileSync('tests/fixtures/ai-control-center-prerequisites.sql', 'utf8');
const migration = readFileSync('supabase/migrations/20261204120000_plan_measurement_foundation.sql', 'utf8');
const storageFixture = `
  create schema storage;
  create table storage.buckets(id text primary key,name text not null,owner uuid,created_at timestamptz,updated_at timestamptz,public boolean not null default false,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null references storage.buckets(id),name text not null,owner uuid,created_at timestamptz,updated_at timestamptz,last_accessed_at timestamptz,metadata jsonb,owner_id text);
  alter table storage.objects enable row level security;
  grant select,insert,delete on storage.objects to authenticated,anon;
  alter table public.estimates add column line_items jsonb not null default '[]'::jsonb;
  create or replace function auth.jwt() returns jsonb language sql stable as $$
    select jsonb_build_object('role',current_setting('request.jwt.claim.role',true),'sub',current_setting('request.jwt.claim.sub',true));
  $$;
`;

const legacyStorageFixture = storageFixture
  .replace(',public boolean not null default false,file_size_limit bigint,allowed_mime_types text[]', '')
  .replace(',owner_id text', '');

describe('Plans and measurements database contracts', () => {
  it('keeps sourced facts append-only and invalidates a volume after a height correction', async () => {
    const db = new PGlite();
    const owner = randomUUID(), outsider = randomUUID(), organization = randomUUID(), project = randomUUID();
    try {
      await db.exec(prerequisites);
      await db.exec(storageFixture);
      await db.exec(migration);
      await db.exec(readFileSync('supabase/migrations/20261204180000_plan_quote_preparation.sql', 'utf8'));
      await db.exec(readFileSync('supabase/migrations/20261206100000_project_knowledge.sql', 'utf8'));
      await db.query("insert into auth.users(id,email) values ($1,'knowledge-owner@test.invalid'),($2,'knowledge-outsider@test.invalid')", [owner, outsider]);
      await db.query("insert into organizations(id,name,owner_user_id) values ($1,'Connaissances',$2)", [organization, owner]);
      await db.query("insert into organization_members(organization_id,user_id,role) values ($1,$2,'owner')", [organization, owner]);
      await db.query("insert into projects(id,organization_id,user_id,title) values ($1,$2,$3,'Chantier test')", [project, organization, owner]);
      await db.exec('update private.plan_measurement_settings set enabled=true');
      await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role','authenticated',false)", [owner]);
      await db.exec('set role authenticated');
      const version = (await db.query<{ id: string }>("select (create_plan_document_version($1,'coupe.pdf','application/pdf','section',1200,null)).id", [project])).rows[0].id;
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.role','service_role',false)");
      await db.exec('set role service_role');
      await db.query("select finalize_plan_document_version($1,$2,repeat('a',64),1,true,null)", [version, owner]);
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.role','authenticated',false)");
      await db.exec('set role authenticated');
      const save = async (fact: object, previous?: string, operation = randomUUID()) =>
        (await db.query<{ id: string }>('select save_project_knowledge_fact($1,$2,$3,$4) id',
          [project, operation, JSON.stringify(fact), previous ?? null])).rows[0].id;
      const proof = { sourceVersionId: version, sourcePage: 1, sourceZone: [{ x: .2, y: .4 }], method: 'documented', status: 'validated' };
      const area = { ...proof, kind: 'project_surface', label: 'Surface totale des travaux', value: 32, unit: 'm²' };
      const op = randomUUID();
      const areaId = await save(area, undefined, op);
      expect(await save(area, undefined, op)).toBe(areaId);
      const height = { ...proof, kind: 'ceiling_height', label: 'Hauteur · Séjour', value: 2.5, unit: 'm', level: 'rdc', room: 'Séjour' };
      const heightId = await save(height);
      await expect(save({ ...height, sourcePage: 2 })).rejects.toMatchObject({ code: '23514' });
      await expect(save({ ...height, method: 'observation_ai' })).rejects.toMatchObject({ code: '23514' });
      expect((await db.query('select * from list_project_knowledge_answers($1)', [project])).rows).toMatchObject([
        { answer_key: 'surface-projet-m2', answer_value: '32', answer_unit: 'm²', fact_ids: [areaId] },
      ]);
      const competing = await save({ ...area, value: 37, status: 'observed' });
      expect((await db.query('select * from list_project_knowledge_answers($1)', [project])).rows).toEqual([]);
      await save({ value: 37, status: 'rejected' }, competing);
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.role','service_role',false)");
      await db.exec('set role service_role');
      const geometry = { page: 1, heightMeters: 2.5, knowledgeFactId: heightId };
      await expect(db.query(
        "select save_plan_measurement_service($1,$2,null,$3,1,'volume','Volume séjour',50,'m³','geometric',$4,'[]')",
        [owner, project, version, { ...geometry, heightMeters: 2.6 }],
      )).rejects.toMatchObject({ code: '23514' });
      const volume = (await db.query<{ id: string }>(
        "select (save_plan_measurement_service($1,$2,null,$3,1,'volume','Volume séjour',50,'m³','geometric',$4,'[]')).id",
        [owner, project, version, geometry],
      )).rows[0].id;
      await db.query('select validate_plan_measurement_service($1,$2,$3,true)', [owner, project, volume]);
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.role','authenticated',false)");
      await db.exec('set role authenticated');
      const corrected = await save({ value: 2.6, status: 'validated' }, heightId);
      expect(corrected).not.toBe(heightId);
      await expect(save({ value: 2.7, status: 'validated' }, heightId)).rejects.toMatchObject({ code: '23505' });
      expect((await db.query('select status from plan_measurements where id=$1', [volume])).rows).toEqual([{ status: 'rejected' }]);
      await expect(db.query('select create_plan_quote_proposal($1,$2,$3)', [project, [volume], randomUUID()])).rejects.toMatchObject({ code: '23514' });
      await expect(db.query('select * from project_knowledge_facts')).rejects.toMatchObject({ code: '42501' });
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [outsider]);
      await expect(db.query('select list_project_knowledge($1)', [project])).rejects.toMatchObject({ code: '42501' });
      await expect(db.query('select list_project_knowledge_answers($1)', [project])).rejects.toMatchObject({ code: '42501' });
      await expect(save(area)).rejects.toMatchObject({ code: '42501' });
    } finally {
      await db.close();
    }
  }, 30_000);

  it('refuses a legacy Storage schema without enforceable upload limits', async () => {
    const db = new PGlite();
    try {
      await db.exec(prerequisites);
      await db.exec(legacyStorageFixture);
      await expect(db.exec(migration)).rejects.toMatchObject({ code: '55000' });
    } finally {
      await db.close();
    }
  }, 30_000);

  it('blocks installation when any authenticated Storage policy has not been independently reviewed', async () => {
    const db = new PGlite();
    try {
      await db.exec(prerequisites);
      await db.exec(storageFixture);
      await db.exec("create policy \"Other bucket fixture\" on storage.objects for select to authenticated using (bucket_id='another-bucket')");
      await expect(db.exec(migration)).rejects.toMatchObject({ code: '55000' });
    } finally {
      await db.close();
    }
  }, 30_000);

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
      await db.exec(readFileSync('supabase/migrations/20261204180000_plan_quote_preparation.sql', 'utf8'));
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
      const version=(await db.query<{ id:string; document_id:string; storage_path:string }>("select (created).id,(created).document_id,(created).storage_path from (select create_plan_document_version($1,'plan.pdf','application/pdf','floor_plan',1200,null) created) result",[project])).rows[0];
      await expect(db.query("insert into storage.objects(bucket_id,name) values ('project-plans',$1)",[version.storage_path])).rejects.toMatchObject({code:'42501'});
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.role','service_role',false)");
      await db.exec('set role service_role');
      await db.query("select finalize_plan_document_version($1,$2,repeat('a',64),1,true,null)",[version.id,member]);
      const source={page:1,lot:'Maçonnerie',pageSize:{width:842,height:595,unit:'pt'},normalizedPoints:[{x:0.1,y:0.1},{x:0.9,y:0.1}],scale:{referencePoints:[{x:0.1,y:0.1},{x:0.9,y:0.1}],drawingUnits:673.6,realUnits:4,unit:'m'}};
      const measurement=(await db.query<{id:string}>(`select (saved).id from (select save_plan_measurement_service(
        $1,$2,null,$3,1,'length','Mur nord',4,'m','geometric',$4,'[]'::jsonb) saved) result`,[member,project,version.id,source])).rows[0];
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.role','authenticated',false)");
      await db.exec('set role authenticated');
      await expect(db.query("update plan_measurements set status='validated' where id=$1",[measurement.id])).rejects.toMatchObject({code:'42501'});

      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.role','service_role',false)");
      await db.exec('set role service_role');
      await db.query("select validate_plan_measurement_service($1,$2,$3,true)",[owner,project,measurement.id]);
      const secondSource={page:1,lot:'Menuiserie',pageSize:{width:842,height:595,unit:'pt'},normalizedPoints:[{x:0.2,y:0.2}],explicitText:'3 fenêtres'};
      const secondMeasurement=(await db.query<{id:string}>(`select (saved).id from (select save_plan_measurement_service(
        $1,$2,null,$3,1,'count','Fenêtres',3,'u','manual',$4,'[]'::jsonb) saved) result`,[member,project,version.id,secondSource])).rows[0];
      await db.query("select validate_plan_measurement_service($1,$2,$3,true)",[owner,project,secondMeasurement.id]);
      expect((await db.query('select action,count(*)::int count from plan_measurement_audit_log group by action order by action')).rows).toEqual([
        {action:'insert',count:2},{action:'update',count:2},
      ]);
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.role','authenticated',false)");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
      await db.exec('set role authenticated');
      const firstProposal=(await db.query<{id:string}>('select (created).id from (select create_plan_quote_proposal($1,$2,$3) created) result',[project,[measurement.id],randomUUID()])).rows[0];
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.role','service_role',false)");
      await db.exec('set role service_role');
      await db.query("select validate_plan_measurement_service($1,$2,$3,false)",[owner,project,measurement.id]);
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.role','authenticated',false)");
      await db.exec('set role authenticated');
      await expect(db.query('select apply_plan_quote_proposal($1,$2,$3)',[project,firstProposal.id,randomUUID()])).rejects.toMatchObject({code:'55000'});
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.role','service_role',false)");
      await db.exec('set role service_role');
      await db.query("select validate_plan_measurement_service($1,$2,$3,true)",[owner,project,measurement.id]);
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.role','authenticated',false)");
      await db.exec('set role authenticated');
      const applyKey=randomUUID();
      const pricingKey = randomUUID();
      const quoteInputs = { [secondMeasurement.id]: { wastePercent: 10, packSize: 2, unitsPerHour: 4 } };
      const args = [project, [measurement.id, secondMeasurement.id], pricingKey, quoteInputs];
      const create = 'select (created).id from (select create_plan_quote_proposal($1,$2,$3,$4) created) result';
      const secondProposal = (await db.query<{ id: string }>(create, args)).rows[0];
      expect((await db.query<{ id: string }>(create, args)).rows[0].id).toBe(secondProposal.id);
      await expect(db.query(create, [...args.slice(0, 3), {}])).rejects.toMatchObject({code:'23505'});
      await expect(db.query(create, [project, [secondMeasurement.id], randomUUID(), { [secondMeasurement.id]: { unitsPerHour: 0 } }])).rejects.toMatchObject({code:'22023'});
      await expect(db.query('select apply_plan_quote_proposal($1,$2,$3)',[randomUUID(),secondProposal.id,applyKey])).rejects.toMatchObject({code:'42501'});
      const estimate=(await db.query<{id:string;quote_status:string;is_active:boolean}>('select (applied).id,(applied).quote_status,(applied).is_active from (select apply_plan_quote_proposal($1,$2,$3) applied) result',[project,secondProposal.id,applyKey])).rows[0];
      await expect(db.query('select apply_plan_quote_proposal($1,$2,null)',[project,secondProposal.id])).rejects.toMatchObject({code:'22023'});
      expect(estimate).toMatchObject({quote_status:'draft',is_active:false});
      const basis=(await db.query<{ basis: Record<string, unknown> }>("select estimate_data->'pricingPreparation' basis from estimates where id=$1",[estimate.id])).rows[0].basis;
      expect(basis[measurement.id]).toMatchObject({procurementQuantity:null,laborHours:null});
      expect(basis[secondMeasurement.id]).toMatchObject({validatedQuantity:3,unit:'u',inputs:quoteInputs[secondMeasurement.id],procurementQuantity:4,laborHours:.75});
      expect((await db.query<{id:string}>('select (applied).id from (select apply_plan_quote_proposal($1,$2,$3) applied) result',[project,secondProposal.id,applyKey])).rows[0].id).toBe(estimate.id);
      const categories=(await db.query<{categories:Array<{name:string;items:Array<{reference:string;cost_line_key:string;plan_source:{documentFileName:string;page:number}}>}>}>('select categories from estimates where id=$1',[estimate.id])).rows[0].categories;
      expect(categories.map(category=>category.name).sort()).toEqual(['Maçonnerie','Menuiserie'].sort());
      const masonry=categories.find(category=>category.name==='Maçonnerie');
      const joinery=categories.find(category=>category.name==='Menuiserie');
      expect(masonry?.items[0]).toMatchObject({cost_line_key:measurement.id,reference:'plan.pdf - v1 - p.1',plan_source:{documentFileName:'plan.pdf',page:1}});
      expect(joinery?.items[0]).toMatchObject({cost_line_key:secondMeasurement.id,reference:'plan.pdf - v1 - p.1',plan_source:{documentFileName:'plan.pdf',page:1}});
      await db.exec('reset role');
      await expect(db.query("update estimates set quote_status='accepted' where id=$1",[estimate.id])).rejects.toMatchObject({code:'23514'});
      expect((await db.query('select quote_status,total_ttc from estimates where id=$1',[estimate.id])).rows[0]).toEqual({quote_status:'draft',total_ttc:'0'});
      await expect(db.query('select delete_plan_document($1,$2)',[project,version.document_id])).rejects.toMatchObject({code:'23514'});

      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[outsider]);
      await db.exec('set role authenticated');
      expect((await db.query('select count(*)::int count from plan_documents')).rows[0]).toEqual({count:0});
      await db.exec('reset role');
      await db.query('update private.plan_measurement_settings set enabled=false');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
      await db.exec('set role authenticated');
      expect((await db.query('select count(*)::int count from plan_documents')).rows[0]).toEqual({count:0});
      await expect(db.query('select apply_plan_quote_proposal($1,$2,$3)',[project,secondProposal.id,applyKey])).rejects.toMatchObject({code:'55000'});
    } finally {
      await db.close();
    }
  },30_000);
});
