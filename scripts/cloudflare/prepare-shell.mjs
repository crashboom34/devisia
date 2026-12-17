import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

// No private bindings are copied from the build environment.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const local = url === 'http://127.0.0.1:54331' && key === 'public-test-fixture';
if (!local) {
  assert.match(url, /^https:\/\/[a-z0-9]{20}\.supabase\.co$/);
  if (!key?.startsWith('sb_publishable_')) {
    const claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
    assert.equal(claims.role, 'anon');
    assert.equal(url, `https://${claims.ref}.supabase.co`);
  }
}
const manifest = JSON.parse(await readFile('.next/prerender-manifest.json', 'utf8'));

async function readStaticDocument(route) {
  const entry = manifest.routes[route];
  assert.ok(entry?.routeType === 'page' && entry.response === 'complete'
    && entry.compute === 'static' && entry.initialRevalidateSeconds === false,
  `La coquille ${route} doit être entièrement prérendue par Next.js`);
  const document = await readFile(`.next/server/app${route}.html`, 'utf8');
  assert.ok(document.includes('/_next/static/') && document.includes('self.__next_f'),
    `Scripts d’hydratation Next.js absents pour ${route}`);
  assert.ok(!/service_role|sb_secret_|access_token|refresh_token/i.test(document),
    `Indicateur privé dans la coquille ${route}`);
  return document;
}

const routes = ['/dashboard', '/dashboard/quotes', '/project/new', '/admin', '/admin/ai', '/admin/beta', '/pricing', '/pricing/new'];
// Plain GET/HEAD only. Router requests and authentication stay with their existing handlers.
const documents = [...routes, '/auth/login', '/health'];
const [html, ...commercialDocuments] = await Promise.all(
  ['/project/shell', ...documents].map(readStaticDocument),
);
const commercialHtml = Object.fromEntries(documents.map((route, index) => [route, commercialDocuments[index]]));
// A change of prerender protocol must be qualified again. Never choose a file
// from a request header or interpolate a query, cookie or router-state value.
async function navigationFor(route) {
  const entry = manifest.routes[route];
  assert.equal(entry.dataRoute, route + '.rsc');
  const base = `.next/server/app${route}`;
  const meta = JSON.parse(await readFile(base + '.meta', 'utf8'));
  const page = route + '/__PAGE__';
  assert.deepEqual([...meta.segmentPaths].sort(), ['/_tree', '/_full', page].sort());
  assert.equal(meta.headers['x-nextjs-prerender'], '1');
  assert.equal(meta.headers['x-nextjs-stale-time'], '300');
  const read = async suffix => {
    const bytes = await readFile(base + suffix);
    const text = bytes.toString('utf8');
    assert.ok(bytes.length > 0 && bytes.length <= 128 * 1024 && Buffer.from(text).equals(bytes));
    assert.ok(!/service_role|sb_secret_|access_token|refresh_token|authorization:|set-cookie:/i.test(text),
      `Indicateur privé dans la navigation ${route}`);
    return text;
  };
  const full = await read('.rsc');
  assert.equal(await read('.segments/_full.segment.rsc'), full);
  return [route, {
    full, tree: await read('.segments/_tree.segment.rsc'), page: await read('.segments' + page + '.segment.rsc'),
  }];
}
const navigation = Object.fromEntries(await Promise.all(routes.map(navigationFor)));
const client = { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: key };
await writeFile('.open-next/devisia.mjs',
  `export const html = ${JSON.stringify(html)};\nexport const commercialHtml = ${JSON.stringify(commercialHtml)};\nexport const navigation = ${JSON.stringify(navigation)};\nexport const client = ${JSON.stringify(client)};\n`);
