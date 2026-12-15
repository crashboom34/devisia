#!/usr/bin/env node
// Copies the five pinned OCR files from node_modules into public/ so every host serves them
// as plain static files (no server route, no Worker invocation on Cloudflare).
// The build fails if a file differs from the manifest: an unreviewed dependency change
// can never reach the browser silently.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const manifest = JSON.parse(await readFile(join(root, 'lib', 'plans-metres', 'ocr-assets.json'), 'utf8'));
const publicRoot = join(root, 'public', 'plans-ocr');
const target = join(root, 'public', ...manifest.basePath.split('/').filter(Boolean));

if (!target.startsWith(publicRoot + sep)) throw new Error(`Chemin OCR hors de public/plans-ocr : ${manifest.basePath}`);

// Only the current version directory is kept: old versions must not stay served.
await rm(publicRoot, { recursive: true, force: true });

for (const file of manifest.files) {
  const bytes = await readFile(join(root, file.source));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (bytes.length !== file.bytes || sha256 !== file.sha256) {
    throw new Error(`Ressource OCR non conforme au manifeste : ${file.source} (${bytes.length} octets, ${sha256})`);
  }
  const destination = join(target, ...file.path.split('/'));
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, bytes);
}

console.log(`OCR : ${manifest.files.length} ressources vérifiées dans public${manifest.basePath}`);
