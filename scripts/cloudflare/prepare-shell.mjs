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
const [html, ...commercialDocuments] = await Promise.all(
  ['/project/shell', ...routes].map(readStaticDocument),
);
const commercialHtml = Object.fromEntries(routes.map((route, index) => [route, commercialDocuments[index]]));
const client = { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: key };
await writeFile('.open-next/devisia.mjs',
  `export const html = ${JSON.stringify(html)};\nexport const commercialHtml = ${JSON.stringify(commercialHtml)};\nexport const client = ${JSON.stringify(client)};\n`);
