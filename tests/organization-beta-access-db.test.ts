import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const prerequisites = `
  create schema storage;
  create table storage.buckets(
    id text primary key,name text not null,owner uuid,created_at timestamptz,updated_at timestamptz,
    public boolean not null default false,file_size_limit bigint,allowed_mime_types text[]
  );
  create table storage.objects(
    id uuid primary key default gen_random_uuid(),bucket_id text not null references storage.buckets(id),name text not null,
    owner uuid,created_at timestamptz,updated_at timestamptz,last_accessed_at timestamptz,metadata jsonb,owner_id text
  );
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon,authenticated,service_role;
  grant select,insert,delete on storage.objects to anon,authenticated;
  alter table public.estimates add column line_items jsonb not null default '[]'::jsonb;
  alter table public.estimates enable row level security;
  create policy "Organization members read estimates" on public.estimates
    for select to authenticated using (private.is_org_member(organization_id));
  create or replace function auth.jwt() returns jsonb language sql stable as $$
    select jsonb_build_object('role',current_setting('request.jwt.claim.role',true));
  $$;
  create table public.quote_cost_items(
    id uuid primary key default gen_random_uuid(),organization_id uuid not null,estimate_id uuid not null,category text not null,
    description text not null,unit text not null,unit_cost_cents bigint not null,supplier text,price_observed_on date,source text
  );
  alter table public.quote_cost_items enable row level security;
  grant select on public.quote_cost_items to authenticated;
  create policy "Admins manage quote internal costs" on public.quote_cost_items
    for all to authenticated using (private.is_org_admin(organization_id)) with check (private.is_org_admin(organization_id));
`;

// Production defines only public.is_super_admin() without arguments (schema backup of
// 2026-12-03). The shared fixture declares a uuid overload, which hid a 42883 failure of
// every Beta administration RPC on the hosted qualification project.
const productionSuperAdminHelper = `
  drop function public.is_super_admin(uuid);
  create function public.is_super_admin() returns boolean
  language plpgsql security definer set search_path to 'public','pg_temp' as $$
  begin
    return exists(select 1 from admin_users where user_id = auth.uid() and role = 'super_admin');
  end;
  $$;
`;

const applyMigrations = async (db: PGlite, { productionSuperAdmin = false } = {}) => {
  await db.exec(readFileSync('tests/fixtures/ai-control-center-prerequisites.sql', 'utf8'));
  if (productionSuperAdmin) await db.exec(productionSuperAdminHelper);
  await db.exec(prerequisites);
  for (const migration of [
    '20261201120000_ai_control_center',
    '20261204120000_plan_measurement_foundation',
    '20261204133000_plan_ai_registry',
    '20261204150000_plan_storage_reconciliation',
    '20261204170000_takeoff_capabilities',
    '20261204180000_plan_quote_preparation',
    '20261204190000_plan_review_settlement',
    '20261204200000_plan_storage_org_limits',
    '20261204210000_plan_storage_orphan_reconciliation',
    '20261206100000_project_knowledge',
    '20261206110000_organization_beta_access',
    '20261209120000_beta_admin_production_super_admin_helper',
  ]) await db.exec(readFileSync(`supabase/migrations/${migration}.sql`, 'utf8'));
};

it('applies the same rollout and tenant decision to project capabilities, RLS, RPCs and background admission', async () => {
  const db = new PGlite();
  const admin = randomUUID(), a = randomUUID(), b = randomUUID(), member = randomUUID();
  const orgA = randomUUID(), orgB = randomUUID(), projectA = randomUUID(), projectB = randomUUID();
  const assume = async (role: 'anon' | 'authenticated' | 'service_role', actor = '') => {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)", [actor, role]);
    await db.exec(`set role ${role}`);
  };
  const capability = async (project = projectA) =>
    (await db.query<{ value: Record<string, unknown> }>('select get_plan_measurement_capability($1) value', [project])).rows[0].value;
  const access = async (feature = 'plans_metres', project = projectA) =>
    (await db.query<{ allowed: boolean }>('select get_organization_feature_access($1,$2) allowed', [project, feature])).rows[0].allowed;
  const changeMode = (mode: string, feature = 'plans_metres') =>
    db.query("select set_beta_feature_mode_admin($1,$2,'Décision pilote')", [feature, mode]);
  const enroll = (org: string, enabled: boolean, feature = 'plans_metres', expires: Date | null = null) =>
    db.query("select set_beta_organization_access_admin($1,$2,$3,'Essai synthétique',$4)", [feature, org, enabled, expires]);
  const createVersion = async (project = projectA) =>
    (await db.query<{ id: string; storage_path: string; document_id: string }>(
      "select * from create_plan_document_version($1,'synthese.pdf','application/pdf','floor_plan',1200,null)", [project])).rows[0];
  const finalize = (version: string, actor = a) =>
    db.query("select finalize_plan_document_version($1,$2,repeat('a',64),1,true,null)", [version, actor]);
  const counts = async (keys: string[]) => {
    const tableCounts = [];
    for (const key of keys) {
      tableCounts.push((await db.query<{ n: number }>(`select count(*)::int n from ${key}`)).rows[0].n);
    }
    return tableCounts;
  };
  try {
    await applyMigrations(db);
    await db.query('insert into auth.users(id) values($1),($2),($3),($4)', [admin, a, b, member]);
    await db.query("insert into admin_users(user_id,role) values($1,'super_admin'),($2,'admin')", [admin, b]);
    await db.query("insert into organizations(id,name,owner_user_id) values($1,'Entreprise A',$2),($3,'Entreprise B',$4)", [orgA, a, orgB, b]);
    await db.query("insert into organization_members(organization_id,user_id,role) values($1,$2,'owner'),($3,$4,'owner'),($1,$5,'member')", [orgA, a, orgB, b, member]);
    await db.query('insert into projects(id,organization_id,user_id) values($1,$2,$3),($4,$5,$6)', [projectA, orgA, a, projectB, orgB, b]);
    const ordinaryQuote = (await db.query<{ id: string }>(
      "insert into estimates(project_id,organization_id,user_id,quote_status) values($1,$2,$3,'accepted') returning id",
      [projectA, orgA, a])).rows[0].id;
    await db.query(`insert into quote_cost_items(organization_id,estimate_id,category,description,unit,unit_cost_cents,price_observed_on)
      values ($1,$2,'material','Témoin','m²',1234,current_date)`, [orgA, ordinaryQuote]);

    await assume('anon');
    await expect(access()).rejects.toMatchObject({ code: '42501' });
    await expect(db.query('select list_beta_access_admin()')).rejects.toMatchObject({ code: '42501' });
    await assume('authenticated', b);
    await expect(changeMode('beta')).rejects.toMatchObject({ code: '42501' });
    await expect(enroll(orgB, true)).rejects.toMatchObject({ code: '42501' });
    await expect(db.query('select list_beta_access_admin()')).rejects.toMatchObject({ code: '42501' });
    expect(await access('plans_metres', projectB)).toBe(false);
    expect(await access()).toBe(false);
    await expect(capability()).rejects.toMatchObject({ code: '42501' });

    await assume('authenticated', admin);
    expect(await access()).toBe(false);
    const initial = (await db.query<{ snapshot: { features: Array<{ mode: string }>; grants: unknown[] } }>(
      'select list_beta_access_admin() snapshot')).rows[0].snapshot;
    expect(initial.features.map(({ mode }) => mode)).toEqual(Array(6).fill('closed'));
    expect(initial.grants).toEqual([]);
    await expect(changeMode('beta', 'plans_document_ai')).rejects.toMatchObject({ code: '22023' });
    await expect(changeMode('commercial', 'plans_architectural')).rejects.toMatchObject({ code: '22023' });
    await expect(enroll(orgA, true, 'plans_metres', new Date(Date.now() - 60000))).rejects.toMatchObject({ code: '22023' });
    await changeMode('beta');
    await enroll(orgA, true);
    await assume('authenticated', a);
    expect(await capability()).toMatchObject({ enabled: false, auto_takeoff: false, local_ocr: false });
    await expect(createVersion()).rejects.toMatchObject({ code: '55000' });

    await db.exec('reset role; update private.plan_measurement_settings set enabled=true');
    await assume('authenticated', b);
    expect(await capability(projectB)).toMatchObject({ enabled: false, auto_takeoff: false, local_ocr: false });
    await expect(createVersion(projectB)).rejects.toMatchObject({ code: '55000' });
    await assume('authenticated', a);
    expect(await capability()).toMatchObject({
      enabled: true, auto_takeoff: true, local_ocr: true, document_ai: false, refinement: false, purchasing: false, volume_view: false,
    });
    expect(await access('unknown')).toBe(false);
    expect(await access('plans_metres', projectB)).toBe(false);
    const version = await createVersion();
    const abandoned = await createVersion();
    await db.exec('reset role');
    await db.query("insert into storage.objects(bucket_id,name) values('project-plans',$1)", [version.storage_path]);
    await assume('authenticated', a);
    expect(await counts(['storage.objects'])).toEqual([0]);
    await expect(finalize(version.id)).rejects.toMatchObject({ code: '42501' });
    await assume('service_role');
    await expect(finalize(version.id, b)).rejects.toMatchObject({ code: '42501' });
    await finalize(version.id);
    await expect(db.query("select claim_plan_page_review($1,$2,$3,1,repeat('b',64),1)", [projectA, version.id, a]))
      .rejects.toMatchObject({ code: '42501' });
    const measurement = (await db.query<{ id: string }>(`select (save_plan_measurement_service(
      $1,$2,null,$3,1,'area','Surface synthétique',20,'m²','geometric','{}','[]')).id`, [a, projectA, version.id])).rows[0].id;
    await expect(db.query('select validate_plan_measurement_service($1,$2,$3,true)', [member, projectA, measurement]))
      .rejects.toMatchObject({ code: '42501' });
    await db.query('select validate_plan_measurement_service($1,$2,$3,true)', [a, projectA, measurement]);

    await assume('authenticated', a);
    const fact = { kind: 'project_surface', label: 'Surface témoin', value: 20, unit: 'm²', method: 'artisan', status: 'validated' };
    const saveFact = () => db.query('select save_project_knowledge_fact($1,$2,$3,null)', [projectA, randomUUID(), fact]);
    await saveFact();
    expect((await db.query('select * from list_project_knowledge_answers($1)', [projectA])).rows).toEqual([]);
    expect((await db.query('select * from list_plan_purchase_prices($1)', [projectA])).rows).toEqual([]);
    const propose = (inputs: unknown, key = randomUUID()) => db.query<{ id: string }>(
      'select (create_plan_quote_proposal($1,$2,$3,$4)).id', [projectA, [measurement], key, inputs]);
    const prices = { [measurement]: { wastePercent: 10 } };
    await expect(propose(prices)).rejects.toMatchObject({ code: '55000' });

    await assume('authenticated', admin);
    for (const feature of ['plans_refinement', 'plans_purchasing', 'plans_3d']) {
      await changeMode('beta', feature);
      await enroll(orgA, true, feature);
    }
    await assume('authenticated', member);
    expect(await capability()).toMatchObject({ refinement: true, purchasing: true, volume_view: true });
    expect((await db.query('select * from list_plan_purchase_prices($1)', [projectA])).rows).toEqual([]);
    await expect(saveFact()).rejects.toMatchObject({ code: '42501' });
    await assume('authenticated', a);
    expect((await db.query('select * from list_plan_purchase_prices($1)', [projectA])).rows).toMatchObject([{ description: 'Témoin', unit_cost_cents: 1234 }]);
    expect((await db.query('select * from list_project_knowledge_answers($1)', [projectA])).rows).toMatchObject([{ answer_value: '20' }]);
    const proposalKey = randomUUID();
    const proposalId = (await propose(prices, proposalKey)).rows[0].id;
    const applyKey = randomUUID();
    const apply = () => db.query<{ id: string }>('select (apply_plan_quote_proposal($1,$2,$3)).id', [projectA, proposalId, applyKey]);
    const draftId = (await apply()).rows[0].id;
    const anotherProposal = (await propose(prices)).rows[0].id;

    await assume('authenticated', admin);
    await enroll(orgA, false, 'plans_purchasing');
    await assume('authenticated', a);
    expect((await db.query('select * from list_plan_purchase_prices($1)', [projectA])).rows).toEqual([]);
    await expect(db.query('select apply_plan_quote_proposal($1,$2,$3)', [projectA, anotherProposal, randomUUID()]))
      .rejects.toMatchObject({ code: '55000' });

    await assume('authenticated', admin);
    await enroll(orgA, false);
    await enroll(orgA, false);
    const audit = (await db.query<{ entries: Array<Record<string, unknown>> }>(
      "select list_beta_access_admin()->'audit' entries")).rows[0].entries;
    expect(audit.filter((event) => event.action === 'access_revoked' && event.feature_key === 'plans_metres'))
      .toMatchObject([{ actor_user_id: admin, organization_id: orgA, previous_state: { revoked_at: null }, reason: 'Essai synthétique' }]);

    await assume('authenticated', a);
    expect(await capability()).toMatchObject({ enabled: false, refinement: false, volume_view: false });
    expect(await counts(['plan_documents', 'plan_document_versions', 'plan_measurements', 'plan_measurement_audit_log',
      'plan_quote_proposals', 'plan_quote_proposal_items'])).toEqual([0, 0, 0, 0, 0, 0]);
    await expect(db.query('select list_project_knowledge($1)', [projectA])).rejects.toMatchObject({ code: '55000' });
    expect((await db.query('select * from list_project_knowledge_answers($1)', [projectA])).rows).toEqual([]);
    await expect(propose(prices, proposalKey)).rejects.toMatchObject({ code: '55000' });
    await expect(apply()).rejects.toMatchObject({ code: '55000' });
    expect((await db.query('select id,quote_status from estimates where id=any($1::uuid[])', [[ordinaryQuote, draftId]])).rows)
      .toEqual(expect.arrayContaining([{ id: ordinaryQuote, quote_status: 'accepted' }, { id: draftId, quote_status: 'draft' }]));
    await expect(db.query('select * from private.beta_access_audit')).rejects.toMatchObject({ code: '42501' });
    await expect(db.query('select delete_plan_document($1,$2)', [projectA, version.document_id])).rejects.toMatchObject({ code: '55000' });
    await expect(db.query(`insert into plan_measurements(
      organization_id,project_id,document_version_id,page_number,kind,label,quantity,unit,method,source,created_by,updated_by
    ) values($1,$2,$3,1,'area','Témoin RLS',1,'m²','manual','{}',$4,$4)`, [orgA, projectA, version.id, a]))
      .rejects.toMatchObject({ code: '42501' });

    await assume('service_role');
    await expect(finalize(abandoned.id)).rejects.toMatchObject({ code: '55000' });
    await expect(db.query('select validate_plan_measurement_service($1,$2,$3,true)', [a, projectA, measurement]))
      .rejects.toMatchObject({ code: '55000' });
    await expect(db.query("insert into plan_page_analysis_cache(project_id,version_id,actor_id,page,fingerprint) values($1,$2,$3,1,repeat('c',64))",
      [projectA, version.id, a])).rejects.toMatchObject({ code: '42501' });

    // An in-flight provider usage can be accounted for after closure. Its
    // document result must stay detached and the settlement must remain idempotent.
    await db.exec('reset role');
    const claimId = (await db.query<{ id: string }>(
      "insert into plan_page_analysis_cache(project_id,version_id,actor_id,page,fingerprint) values($1,$2,$3,1,repeat('d',64)) returning id",
      [projectA, version.id, a])).rows[0].id;
    const reservationId = (await db.query<{ id: string }>(`
      insert into ai_budget_reservations
        (request_id,organization_id,user_id,tier_id,feature_key,model_id,estimated_cost_usd_micros,estimated_tokens,period_start,expires_at)
      select $1,$2,$3,t.id,'plan_analysis',t.ai_model_id,4000,800,current_date,now()+interval '5 minutes'
      from subscription_tiers t where t.name='starter' returning id`, [claimId + ':0', orgA, a])).rows[0].id;
    const receipt = {
      p_status: 'success', p_provider_key: 'openai', p_provider_request_id: 'resp_fixture',
      p_reservation_id: reservationId, p_input_tokens: 100, p_output_tokens: 20,
      p_cached_input_tokens: 0, p_reasoning_tokens: 0, p_actual_cost_usd_micros: 400,
      p_latency_ms: 2, p_routing_mode: 'automatic',
    };
    const review = { observations: [], questions: [] };
    await assume('service_role');
    const settle = () => db.query<{ saved: boolean }>('select settle_plan_visual_review($1,$2,$3) saved', [claimId, review, receipt]);
    expect((await settle()).rows).toEqual([{ saved: false }]);
    expect((await settle()).rows).toEqual([{ saved: false }]);
    await db.exec('reset role');
    expect((await db.query('select result from plan_page_analysis_cache where id=$1', [claimId])).rows).toEqual([{ result: null }]);
    expect((await db.query('select actual_cost_usd_micros from ai_usage_events where reservation_id=$1', [reservationId])).rows)
      .toEqual([{ actual_cost_usd_micros: 400 }]);

    await assume('authenticated', admin);
    await enroll(orgB, true, 'plans_metres', new Date(Date.now() + 60000));
    await assume('authenticated', b);
    expect(await access('plans_metres', projectB)).toBe(true);
    await db.exec(`reset role; update private.beta_organization_access set starts_at=now()-interval '2 hours',
      expires_at=now()-interval '1 hour' where organization_id=(select id from organizations where name='Entreprise B')`);
    await assume('authenticated', b);
    expect(await access('plans_metres', projectB)).toBe(false);
    await assume('authenticated', admin);
    await changeMode('commercial');
    await assume('authenticated', a);
    expect(await access()).toBe(false);
    await db.exec(`reset role; insert into feature_entitlements(tier_id,feature_key,enabled)
      select id,'plans_metres',true from subscription_tiers where name='starter'`);
    await assume('authenticated', b);
    expect(await access('plans_metres', projectB)).toBe(true);
    expect(await capability(projectB)).toMatchObject({ enabled: true, auto_takeoff: false, local_ocr: false });
    await db.exec('reset role; update private.plan_measurement_settings set enabled=false');
    await assume('authenticated', b);
    expect(await access('plans_metres', projectB)).toBe(false);
  } finally {
    await db.close();
  }
}, 45_000);

it('administers Beta access when only the production zero-argument super admin helper exists', async () => {
  const db = new PGlite();
  const admin = randomUUID(), owner = randomUUID(), org = randomUUID();
  const assume = async (role: 'anon' | 'authenticated', actor = '') => {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)", [actor, role]);
    await db.exec(`set role ${role}`);
  };
  try {
    await applyMigrations(db, { productionSuperAdmin: true });
    await db.query('insert into auth.users(id) values($1),($2)', [admin, owner]);
    await db.query("insert into admin_users(user_id,role) values($1,'super_admin'),($2,'admin')", [admin, owner]);
    await db.query("insert into organizations(id,name,owner_user_id) values($1,'Entreprise A',$2)", [org, owner]);

    await assume('anon');
    await expect(db.query('select list_beta_access_admin()')).rejects.toMatchObject({ code: '42501' });
    await assume('authenticated', owner);
    await expect(db.query('select list_beta_access_admin()')).rejects.toMatchObject({ code: '42501' });
    await expect(db.query("select set_beta_feature_mode_admin('plans_metres','beta','Essai')")).rejects.toMatchObject({ code: '42501' });

    await assume('authenticated', admin);
    const initial = (await db.query<{ snapshot: { features: Array<{ mode: string }> } }>(
      'select list_beta_access_admin() snapshot')).rows[0].snapshot;
    expect(initial.features.map(({ mode }) => mode)).toEqual(Array(6).fill('closed'));
    await db.query("select set_beta_feature_mode_admin('plans_metres','beta','Pilote synthétique')");
    await db.query("select set_beta_organization_access_admin('plans_metres',$1,true,'Pilote synthétique',null)", [org]);
    const after = (await db.query<{ snapshot: { grants: Array<{ organization_id: string }> } }>(
      'select list_beta_access_admin() snapshot')).rows[0].snapshot;
    expect(after.grants.map(({ organization_id }) => organization_id)).toEqual([org]);
  } finally {
    await db.close();
  }
}, 45_000);
