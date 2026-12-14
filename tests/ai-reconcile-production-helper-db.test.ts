import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const prerequisites = readFileSync('tests/fixtures/ai-control-center-prerequisites.sql', 'utf8');
const controlCenter = readFileSync('supabase/migrations/20261201120000_ai_control_center.sql', 'utf8');
const correction = readFileSync('supabase/migrations/20261214081000_ai_reconcile_production_super_admin_helper.sql', 'utf8');

const productionSuperAdminHelper = `
  drop function public.is_super_admin(uuid);
  create function public.is_super_admin() returns boolean
  language plpgsql security definer set search_path to 'public','pg_temp' as $$
  begin
    return exists(select 1 from admin_users where user_id = auth.uid() and role = 'super_admin');
  end;
  $$;
`;

async function install(withCorrection: boolean) {
  const db = new PGlite();
  const ids = {
    owner: randomUUID(), member: randomUUID(), ordinaryAdmin: randomUUID(), superAdmin: randomUUID(),
    organization: randomUUID(), stale: randomUUID(),
  };
  await db.exec(prerequisites);
  await db.exec(productionSuperAdminHelper);
  await db.exec(controlCenter);
  if (withCorrection) await db.exec(correction);
  await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4),($5,$6),($7,$8)', [
    ids.owner, 'owner@example.test', ids.member, 'member@example.test',
    ids.ordinaryAdmin, 'admin@example.test', ids.superAdmin, 'super@example.test',
  ]);
  await db.query("insert into admin_users(user_id,role) values ($1,'admin'),($2,'super_admin')", [ids.ordinaryAdmin, ids.superAdmin]);
  await db.query("insert into organizations(id,name,owner_user_id) values ($1,'Entreprise test',$2)", [ids.organization, ids.owner]);
  await db.query("insert into organization_members(organization_id,user_id,role) values ($1,$2,'owner'),($1,$3,'member')",
    [ids.organization, ids.owner, ids.member]);
  const tier = (await db.query<{ id: string }>("select id from subscription_tiers where name='pro'")).rows[0].id;
  const model = (await db.query<{ id: string }>("select id from ai_models where model_id='gpt-6.2-sol'")).rows[0].id;
  await db.query(`insert into ai_budget_reservations(
    id,request_id,organization_id,user_id,tier_id,feature_key,model_id,
    estimated_cost_usd_micros,estimated_tokens,period_start,expires_at
  ) values ($1,$2,$3,$4,$5,'quote_generation',$6,60,100,date_trunc('month',now())::date,now() - interval '1 minute')`,
  [ids.stale, `request-${randomUUID()}`, ids.organization, ids.member, tier, model]);
  const actAs = async (user: string) => {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
    await db.exec('set role authenticated');
  };
  return { db, ids, actAs };
}

const reconcile = "select admin_reconcile_stale_ai_reservation($1,'confirmed_not_dispatched','ticket/QA-300') as result";

describe('AI stale reservation reconciliation with the production helper signature', () => {
  it('reproduces 42883 before the additive correction', async () => {
    const { db, ids, actAs } = await install(false);
    try {
      await actAs(ids.superAdmin);
      await expect(db.query(reconcile, [ids.stale])).rejects.toMatchObject({ code: '42883' });
    } finally {
      await db.close();
    }
  }, 30_000);

  it('keeps the operation super-admin-only and idempotent after correction', async () => {
    const { db, ids, actAs } = await install(true);
    try {
      await actAs(ids.ordinaryAdmin);
      await expect(db.query(reconcile, [ids.stale])).rejects.toMatchObject({ code: '42501' });
      await actAs(ids.member);
      await expect(db.query(reconcile, [ids.stale])).rejects.toMatchObject({ code: '42501' });

      await actAs(ids.superAdmin);
      const first = (await db.query<{ result: Record<string, unknown> }>(reconcile, [ids.stale])).rows[0].result;
      expect(first).toMatchObject({ terminal_status: 'released', idempotent: false, usage_event_id: null });
      const replay = (await db.query<{ result: Record<string, unknown> }>(reconcile, [ids.stale])).rows[0].result;
      expect(replay).toMatchObject({ reconciliation_id: first.reconciliation_id, idempotent: true });

      await db.exec('reset role');
      expect((await db.query('select status from ai_budget_reservations where id=$1', [ids.stale])).rows[0])
        .toEqual({ status: 'released' });
      const grants = (await db.query<{ authenticated: boolean; anon: boolean }>(`select
        has_function_privilege('authenticated','public.admin_reconcile_stale_ai_reservation(uuid,text,text,text,text,bigint,bigint,bigint,bigint,bigint)','execute') as authenticated,
        has_function_privilege('anon','public.admin_reconcile_stale_ai_reservation(uuid,text,text,text,text,bigint,bigint,bigint,bigint,bigint)','execute') as anon`)).rows[0];
      expect(grants).toEqual({ authenticated: true, anon: false });
    } finally {
      await db.close();
    }
  }, 30_000);
});
