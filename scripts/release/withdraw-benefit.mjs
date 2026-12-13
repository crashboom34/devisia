// Operator fallback for a V1.3.6 frontend on schema 63. No stored session or privileged key.
import assert from 'node:assert/strict';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const targets = {
  qualification: ['https://devisia-qualification.piecolorama.workers.dev', 'vibvekzkhadsiabfvhkp'],
  production: ['https://devisia.piecolorama.workers.dev', 'fwuwzoxanrmsobwfnbxe'],
};

export async function connectAdmin(page, environment) {
  const [origin, ref] = targets[environment];
  const base = 'https://' + ref + '.supabase.co/rest/v1/rpc/';
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url() === base + 'list_beta_access_admin' && r.request().method() === 'POST'),
    page.goto(origin + '/admin/beta', { waitUntil: 'domcontentloaded' }),
  ]);
  assert.ok(page.url() === origin + '/admin/beta' && response.ok());
  const { apikey, authorization } = await response.request().allHeaders();
  assert.ok(apikey && authorization?.startsWith('Bearer '));
  return async (name, data = {}) => {
    assert.ok(['list_commercial_access_admin', 'preview_commercial_change_admin',
      'apply_commercial_change_admin'].includes(name));
    const r = await page.context().request.post(base + name, {
      headers: { apikey, authorization }, data, maxRedirects: 0,
    });
    if (!r.ok()) throw new Error('RPC ' + name + ' HTTP ' + r.status());
    return r.json();
  };
}

export async function withdrawBenefit(rpc, id, confirm) {
  const list = async () => (await rpc('list_commercial_access_admin')).campaigns;
  const campaign = (await list()).find(c => c.id === id);
  // Never lift a denial through this tool.
  assert.ok(campaign && !campaign.revoked_at && ['allow', 'upgrade', 'quota_bonus'].includes(campaign.action));
  const p_change = { type: 'campaign_revoke', id };
  const preview = await rpc('preview_commercial_change_admin', { p_change });
  assert.ok(preview.token && preview.enabled_count === 0);
  const reason = await confirm(campaign, preview);
  if (!reason?.trim()) return false;
  const result = await rpc('apply_commercial_change_admin', { p_change, p_token: preview.token, p_reason: reason.trim() });
  assert.ok(result.campaign_id === id && (await list()).some(c => c.id === id && c.revoked_at));
  return true;
}

async function main() {
  const [, , env, id] = process.argv;
  assert.ok(Object.hasOwn(targets, env) && /^[0-9a-f-]{36}$/.test(id) && process.stdin.isTTY);
  const browser = await chromium.launch({ channel: 'chrome', headless: false });
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block', acceptDownloads: false });
    const [origin] = targets[env];
    await page.goto(origin + '/auth/login');
    await page.waitForURL(origin + '/dashboard', { timeout: 600000 });
    const done = await withdrawBenefit(await connectAdmin(page, env), id, async (campaign, preview) => {
      console.log(JSON.stringify({ env, id, nom: campaign.name, nature: campaign.action,
        entreprises: preview.organization_count, pertes: preview.disabled_count, quotas: preview.quota_changed_count,
        apercu: preview.organizations }));
      const reason = await input.question('Motif du retrait (vide pour annuler) ');
      if (reason && await input.question('Confirmer avec le nom de l’environnement et l’identifiant séparés par un espace ') === env + ' ' + id) return reason;
    });
    console.log(done ? 'Retrait vérifié.' : 'Opération annulée.');
  } finally {
    input.close();
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error('Contrôle interrompu. Relire la campagne et l’historique avant toute nouvelle tentative.');
    process.exitCode = 1;
  });
}
