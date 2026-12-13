import { describe, expect, it } from 'vitest';
import { staticNavigation } from '../cloudflare/static-navigation';

const data = {
  '/dashboard': { full: 'Dossiers · prêt…', tree: 'Arbre', page: 'Page' },
  '/admin/ai': { full: 'Centre IA', tree: 'Arbre IA', page: 'Page IA' },
};
const make = (headers: Record<string, string>, path = '/dashboard', method = 'GET') =>
  staticNavigation(new Request('https://app.test' + path, { method, headers }), data);
const flight = { RSC: '1' };
const prefetch = { ...flight, 'Next-Router-Prefetch': '1' };
const tree = encodeURIComponent(JSON.stringify(['', { children: ['dashboard', {}] }]));

describe('navigation statique avec données publiques du build', () => {
  it('ne copie ni paramètres ni session dans la réponse complète', async () => {
    const headers = { ...flight, 'Next-Url': '/admin', 'Next-Router-State-Tree': tree, Cookie: 'witness=private' };
    const r = make(headers, '/dashboard?_rsc=abc&entreprise=private')!;
    expect(await r.text()).toBe('Dossiers · prêt…');
    expect(r.headers.get('Content-Type')).toMatch(/^text\/x-component/);
    expect(r.headers.get('Cache-Control')).toBe('private, no-store');
    expect(r.headers.get('Set-Cookie')).toBeNull();
    expect(r.headers.get('X-Nextjs-Postponed')).toBeNull();
    expect(r.headers.get('X-Nextjs-Prerender')).toBe('1');
    expect(r.headers.get('Vary')).toContain('Next-Router-Segment-Prefetch');
    expect(await make(flight, '/admin/ai')?.text()).toBe('Centre IA');
  });
  it.each([['/_tree', 'Arbre IA'], ['/admin/ai/__PAGE__', 'Page IA']])('précharge le seul segment prévu %s', async (segment, expected) => {
    const r = make({ ...prefetch, 'Next-Router-Segment-Prefetch': segment }, '/admin/ai?_rsc=abc')!;
    expect(await r.text()).toBe(expected);
    expect(r.headers.get('X-Nextjs-Postponed')).toBe('2');
    expect(r.headers.get('X-Nextjs-Stale-Time')).toBe('300');
  });
  it('laisse les documents, les routes inconnues, les API et les mutations à leur gestionnaire', () => {
    for (const path of ['/dashboard/', '/dashboard.rsc', '/dashboard/other', '/api/projects/a/plans',
      '/project/00000000-0000-4000-8000-000000000001', '/__qualification/version', '/constructor']) {
      expect(make(flight, path)).toBeNull();
    }
    for (const method of ['POST', 'HEAD', 'OPTIONS', 'PATCH', 'DELETE']) {
      expect(make(flight, '/dashboard', method)).toBeNull();
    }
    expect(make({})).toBeNull();
    expect(make({ Accept: 'text/x-component' })).toBeNull();
  });
  it('ne devance aucune action, prévisualisation, revalidation ou variante inconnue', () => {
    for (const extra of [
      { RSC: '0' }, { 'Next-Action': 'action' }, { 'Content-Type': 'multipart/form-data' },
      { 'X-Nextjs-Data': '1' }, { 'X-Prerender-Revalidate': '1' }, { 'X-Next-Revalidated-Tags': 'x' },
      { Cookie: 'client=1; __prerender_bypass=abc' }, { Authorization: 'Bearer fixture' },
      { 'Next-Router-State-Tree': 'invalid' }, { 'Next-Router-State-Tree': '%ZZ' },
      { 'Next-Router-State-Tree': 'x'.repeat(50000) }, { 'Next-Url': '//external.test' },
      { 'Next-Router-Segment-Prefetch': '/_tree' }, { 'Next-Router-Prefetch': '1' },
      { ...prefetch, 'Next-Router-Segment-Prefetch': '/_full' },
      { ...prefetch, 'Next-Router-Segment-Prefetch': '/admin/ai/__PAGE__' },
    ] as Record<string, string>[]) expect(make({ ...flight, ...extra })).toBeNull();
  });
});
