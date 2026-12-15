import { describe, expect, it } from 'vitest';
import { projectLocation, projectShell } from '../cloudflare/project-shell';

const id = '11111111-2222-4333-8444-555555555555';
const url = 'https://app.test/project/' + id;
describe('static project document', () => {
  it('uses the browser URL including the quote, never the build placeholder', () => {
    expect(projectLocation(new URL(url + '?devis=abc'))).toEqual({projectId:id, focusedQuoteId:'abc'});
    expect(projectLocation(new URL(url + '?devis=a&devis=b'))?.focusedQuoteId).toBeUndefined();
    expect(projectLocation(new URL('https://app.test/project/shell'))).toBeNull();
  });
  it('returns one private document without interpolating identifiers', async () => {
    const r = projectShell(new Request(url + '?devis=abc'), '<html>shell</html>')!;
    expect(await r.text()).toBe('<html>shell</html>');
    expect(r.headers.get('Cache-Control')).toBe('private, no-store');
    expect(projectShell(new Request(url,{method:'HEAD'}),'html')?.body).toBeNull();
  });
  it('leaves Next routes, RSC and mutations alone', () => {
    for (const suffix of ['new','create','shell','bad%2Fid',id + '/nested']) {
      expect(projectShell(new Request('https://app.test/project/' + suffix),'html')).toBeNull();
    }
    expect(projectShell(new Request(url,{method:'POST'}),'html')).toBeNull();
    expect(projectShell(new Request(url,{headers:{RSC:'1'}}),'html')).toBeNull();
  });
});
