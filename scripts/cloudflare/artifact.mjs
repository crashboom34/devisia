// Canonical digest of executable modules and assets, independent of OS and output directory.
// Usage: node scripts/cloudflare/artifact.mjs <wrangler --outdir> <manifest outside the build>
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [out, manifest] = process.argv.slice(2);
assert.ok(out && manifest, 'Missing bundle or manifest path');
const sha = data => createHash('sha256').update(data).digest('hex');
const entries = [];
async function collect(root, prefix) {
  const children = await readdir(root, { withFileTypes: true });
  for (const child of children) {
    const name = prefix + '/' + child.name;
    const file = join(root, child.name);
    if (child.isDirectory()) await collect(file, name);
    else {
      assert.ok(child.isFile(), 'Unexpected link in bundle');
      if (name === 'worker/README.md' || (prefix === 'worker' && name.endsWith('.map'))) continue;
      const bytes = await readFile(file);
      entries.push([name, bytes.length, sha(bytes)]);
    }
  }
}
await collect(out, 'worker');
await collect('.open-next/assets', 'assets');
entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
assert.ok(entries.some(([name]) => /^worker\/.*\.m?js$/.test(name)));
assert.ok(entries.some(([name]) => name.startsWith('assets/_next/')));
const digest = sha(JSON.stringify(entries));
await writeFile(manifest, JSON.stringify({ sha256: digest, entries }, null, 2) + '\n');
console.log(digest);
