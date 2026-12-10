#!/usr/bin/env node
// Checks an OpenNext build against the Cloudflare Workers Free limits (developers.cloudflare.com
// /workers/platform/limits, page of 2026-11-25): 64 MiB uncompressed Worker, 20,000 static files,
// 25 MiB per file. Usage: node scripts/cloudflare/check-free-limits.mjs <wrangler --outdir> [expected-supabase-ref]
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';

const MIB = 1024 * 1024;
const WORKER_LIMIT = 64 * MIB;
const WORKER_ALERT = 32 * MIB; // half the limit: room for growth before a new architecture decision
const ASSET_FILE_LIMIT = 25 * MIB;
const ASSET_COUNT_LIMIT = 20_000;
const PRODUCTION_REF = 'fwuwzoxanrmsobwfnbxe';

const [outdir, expectedRef] = process.argv.slice(2);
if (!outdir) throw new Error('Usage : check-free-limits.mjs <outdir wrangler> [référence Supabase attendue]');

async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? files(path) : [path];
  }));
  return nested.flat();
}

const failures = [];
const workerFiles = (await files(resolve(outdir))).filter(path => /\.(m?js|wasm)$/.test(path));
let workerBytes = 0;
for (const path of workerFiles) workerBytes += (await stat(path)).size;
if (!workerFiles.length) failures.push(`Aucun bundle Worker dans ${outdir}`);
if (workerBytes > WORKER_LIMIT) failures.push(`Worker ${(workerBytes / MIB).toFixed(2)} Mio > 64 Mio`);

const assetRoot = resolve('.open-next', 'assets');
const assets = await files(assetRoot);
if (assets.length > ASSET_COUNT_LIMIT) failures.push(`${assets.length} fichiers statiques > ${ASSET_COUNT_LIMIT}`);
let largestAsset = 0;
for (const path of assets) {
  const size = (await stat(path)).size;
  largestAsset = Math.max(largestAsset, size);
  if (size > ASSET_FILE_LIMIT) failures.push(`${relative(assetRoot, path)} : ${(size / MIB).toFixed(2)} Mio > 25 Mio`);
}

// The Supabase project baked into NEXT_PUBLIC_* must be the one this build is meant for.
const refs = new Set();
for (const path of [...workerFiles, ...assets.filter(asset => asset.endsWith('.js'))]) {
  for (const match of (await readFile(path, 'utf8')).matchAll(/https:\/\/([a-z0-9]{20})\.supabase\.co/g)) refs.add(match[1]);
}
if (expectedRef) {
  if (refs.has(PRODUCTION_REF) && expectedRef !== PRODUCTION_REF) failures.push('URL Supabase de production présente dans un build hors production');
  for (const ref of refs) if (ref !== expectedRef) failures.push(`Projet Supabase inattendu dans le build : ${ref}`);
  if (!refs.has(expectedRef)) failures.push(`Projet Supabase attendu absent du build : ${expectedRef}`);
}

console.log(JSON.stringify({
  workerMiB: Number((workerBytes / MIB).toFixed(2)),
  workerLimitMiB: 64,
  assetFiles: assets.length,
  largestAssetMiB: Number((largestAsset / MIB).toFixed(2)),
  supabaseRefs: [...refs],
  alert: workerBytes > WORKER_ALERT ? 'Worker au-delà de 32 Mio : revoir les dépendances serveur' : null,
}, null, 2));
if (failures.length) {
  for (const failure of failures) console.error(`ÉCHEC : ${failure}`);
  process.exit(1);
}
