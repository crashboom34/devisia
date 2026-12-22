import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const wrangler = JSON.parse(read('wrangler.jsonc').split('\n').filter(line => !line.trim().startsWith('//')).join('\n'));
const PAID_OR_STATEFUL = ['r2_buckets', 'd1_databases', 'kv_namespaces', 'durable_objects', 'queues', 'images', 'browser', 'ai', 'vectorize', 'hyperdrive', 'containers', 'limits'];

describe('hébergement Cloudflare Workers Free', () => {
  it('prépare les documents publics de connexion et santé sans étendre les routes RSC', () => {
    const prepare = read('scripts/cloudflare/prepare-shell.mjs');
    expect(prepare).toContain("const documents = [...routes, '/auth/login', '/health']");
    expect(prepare).toContain("['/project/shell', ...documents].map(readStaticDocument)");
    expect(prepare).toContain('routes.map(navigationFor)');
    expect(prepare).not.toContain('documents.map(navigationFor)');
  });

  it('attend une navigation explicite pour les liens de connexion', () => {
    const links = read('app/auth/login/page.tsx').match(/<Link\s[^>]*>/g) ?? [];
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link).toContain('prefetch={false}');
  });

  it('autorise le refus des redirections fetch sur les lectures Plans avec JWT', () => {
    expect(read('lib/plans-metres/server-auth.ts')).toContain("redirect: 'error'");
    expect(wrangler.compatibility_flags).toContain('fetch_redirect_error');
    expect(wrangler.env.qualification.compatibility_flags ?? wrangler.compatibility_flags)
      .toContain('fetch_redirect_error');
  });

  it('empêche Vercel de publier main lors d’une future fusion', () => {
    expect(JSON.parse(read('vercel.json')).git.deploymentEnabled.main).toBe(false);
    const rules = JSON.parse(read('vercel.json')).git.deploymentEnabled;
    expect(Object.values(rules).every(value => value === false)).toBe(true);
    for (const branch of ['codex/v13-plans-metres', 'codex/cf-opennext-experiment',
      'codex/v137-commercial-control-center', 'codex/v138-atelier', 'codex/v14-vision',
      'integration/**']) {
      expect(JSON.parse(read('vercel.json')).git.deploymentEnabled[branch]).toBe(false);
    }
  });

  it('garde le Worker de production fermé et sans ressource facturable', () => {
    expect(wrangler.name).toBe('devisia');
    expect(wrangler.main).toBe('cloudflare/app-worker.mjs');
    expect(read(wrangler.main)).toContain('openNextWorker.fetch');
    expect(wrangler.workers_dev).toBe(false);
    expect(wrangler.preview_urls).toBe(false);
    expect(wrangler.vars).toBeUndefined();
    for (const key of PAID_OR_STATEFUL) expect(wrangler[key], key).toBeUndefined();
  });

  it('réserve la qualification à l’isolat Supabase, derrière le garde d’accès', () => {
    const qualification = wrangler.env.qualification;
    expect(qualification.name).toBe('devisia-qualification');
    expect(qualification.version_metadata.binding).toBe('CF_VERSION_METADATA');
    expect(qualification.main).toBe('cloudflare/qualification-worker.mjs');
    expect(qualification.workers_dev).toBe(true);
    expect(qualification.preview_urls).toBe(false);
    expect(qualification.vars.PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF).toBe('vibvekzkhadsiabfvhkp');
    expect(JSON.stringify(qualification)).not.toContain('fwuwzoxanrmsobwfnbxe');
    expect(JSON.stringify(qualification)).not.toMatch(/PRODUCTION_RELEASE|GATE_PASSWORD|COOKIE_KEY/);
    for (const key of PAID_OR_STATEFUL) expect(qualification[key], key).toBeUndefined();
    expect(read('cloudflare/qualification-worker.mjs')).toContain('checkQualificationGate(request, env)');
  });
});
