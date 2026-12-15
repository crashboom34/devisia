// Verify the files extracted from a Git archive in an otherwise empty build root.
// The node_modules directory is populated separately by npm ci from this lockfile.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const [repo, sha] = process.argv.slice(2);
assert.match(sha, /^[a-f0-9]{40}$/);
const tree = execFileSync('git', ['-C', repo, 'ls-tree', '-r', '-z', sha], {encoding:'utf8'});
const pending = new Map(tree.split('\0').filter(Boolean).map(row => {
  const [meta, path] = row.split('\t');
  const [, type, id] = meta.split(' ');
  assert.equal(type, 'blob');
  return [path, id];
}));
const count = pending.size;
async function check(prefix = '') {
  for (const entry of await readdir(prefix || '.', {withFileTypes:true})) {
    const name = prefix + entry.name;
    if (name === 'node_modules') continue;
    if (entry.isDirectory()) await check(name + '/');
    else {
      assert.ok(entry.isFile() && pending.has(name), 'Unexpected build input: ' + name);
      const b = await readFile(name);
      const hash = createHash('sha1').update('blob ' + b.length + '\0').update(b).digest('hex');
      assert.equal(hash, pending.get(name), name);
      pending.delete(name);
    }
  }
}
await check();
assert.equal(pending.size, 0, 'Missing tracked inputs');
console.log(JSON.stringify({commit:sha, verifiedBlobs:count}));
