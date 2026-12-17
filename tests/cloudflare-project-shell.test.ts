import { describe, expect, it } from 'vitest';
import { documentShell, projectLocation } from '../cloudflare/project-shell';

const id = '11111111-2222-4333-8444-555555555555';
const origin = 'https://app.test';
const projectUrl = origin + '/project/' + id;
const commercial = {
  '/auth/login': '<html>Connexion</html>',
  '/health': '<html>OK</html>',
  '/dashboard': '<html>Mon activité</html>',
  '/dashboard/quotes': '<html>Mes devis</html>',
  '/project/new': '<html>Nouveau chantier</html>',
  '/admin/ai': '<html>Administration IA</html>',
  '/admin': '<html>Administration</html>',
  '/admin/beta': '<html>Centre commercial</html>',
  '/pricing': '<html>Offres</html>',
  '/pricing/new': '<html>Souscription</html>',
};
const shell = (url: string, init?: RequestInit) =>
  documentShell(new Request(url, init), '<html>Chantier</html>', commercial);

describe('static project document', () => {
  it('uses the browser URL including the quote, never the build placeholder', () => {
    expect(projectLocation(new URL(projectUrl + '?devis=abc'))).toEqual({projectId:id, focusedQuoteId:'abc'});
    expect(projectLocation(new URL(projectUrl + '?devis=a&devis=b'))?.focusedQuoteId).toBeUndefined();
    expect(projectLocation(new URL('https://app.test/project/shell'))).toBeNull();
  });
  it('accepts one known workspace destination without competing quote or duplicate parameters', () => {
    for (const intent of ['import', 'measures', 'purchases', 'volume', 'cadrage']) {
      expect(projectLocation(new URL(projectUrl + '?atelier=' + intent))?.intent).toBe(intent);
    }
    for (const params of ['atelier=denied', 'atelier=volume&atelier=import', 'atelier=cadrage&devis=abc', 'atelier=//host']) {
      expect(projectLocation(new URL(projectUrl + '?' + params))?.intent).toBeUndefined();
    }
  });
  it('returns one private document without interpolating identifiers', async () => {
    const r = shell(projectUrl + '?devis=abc')!;
    expect(await r.text()).toBe('<html>Chantier</html>');
    expect(r.headers.get('Cache-Control')).toBe('private, no-store');
    expect(r.headers.get('X-Devisia-Route')).toBe('project-shell');
    expect(shell(projectUrl, { method: 'HEAD' })?.body).toBeNull();
  });
  it('never treats the creation page as a project and leaves unknown paths to Next.js', () => {
    expect(projectLocation(new URL(origin + '/project/new?mode=devis'))).toBeNull();
    for (const suffix of ['create','shell','bad%2Fid',id + '/nested']) {
      expect(shell(origin + '/project/' + suffix)).toBeNull();
    }
  });
});

describe('static commercial documents', () => {
  it.each(Object.entries(commercial))('serves the exact prerender for %s without caching or session data', async (path, html) => {
    const url = origin + path + '?witness=opaque';
    const response = shell(url, { headers: { Cookie: 'witness=one', Authorization: 'Bearer fixture' } })!;
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('X-Devisia-Route')).toBe('commercial-shell');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await response.text()).toBe(html);
    expect(await shell(origin + path)?.text()).toBe(html);
    expect(shell(url, { method: 'HEAD' })?.body).toBeNull();
  });

  it('lets Next.js handle redirects, RSC endpoints, and all other routes', () => {
    for (const path of ['/admin/', '/admin/ai/', '/dashboard/quotes/', '/project/new/', '/project/create', '/admin/beta/', '/admin/beta.rsc', '/pricing/compare',
      '/pricing/new/details', '/api/admin', '/__qualification/version']) {
      expect(shell(origin + path)).toBeNull();
    }
  });

  it.each([projectUrl, ...Object.keys(commercial).map(path => origin + path)])('leaves router and mutation requests unchanged for %s', url => {
    const requestHeaders: HeadersInit[] = [{ RSC: '1' }, { 'Next-Router-State-Tree': 'test' },
      { 'Next-Router-Prefetch': '1' }, { 'Next-Router-Segment-Prefetch': '/_tree' },
      { 'Next-Url': '/admin' }, { 'X-Nextjs-Data': '1' }, { 'Next-Action': 'test' },
      { Accept: 'text/x-component' }];
    for (const headers of requestHeaders) {
      expect(shell(url, { headers })).toBeNull();
    }
    expect(shell(url + '?_rsc=next')).toBeNull();
    expect(shell(url, { method: 'POST' })).toBeNull();
  });
});
