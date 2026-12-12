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
const html = await readFile('.next/server/app/project/shell.html', 'utf8');
assert.ok(html.includes('/_next/static/') && !/service_role|sb_secret_|access_token/.test(html));
const client = { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: key };
await writeFile('.open-next/devisia.mjs',
  `export const html = ${JSON.stringify(html)};\nexport const client = ${JSON.stringify(client)};\n`);
