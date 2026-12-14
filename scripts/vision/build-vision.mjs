import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../..', import.meta.url));
const sha256 = value => createHash('sha256').update(value, 'utf8');
const escapeText = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export async function makeVision() {
  const bundle = await build({
    absWorkingDir: root,
    entryPoints: ['prototype/vision/App.tsx'],
    bundle: true,
    write: false,
    minify: true,
    target: 'es2022',
    charset: 'utf8',
    format: 'iife',
    jsx: 'automatic',
    legalComments: 'inline',
    define: { 'process.env.NODE_ENV': '"production"' },
    metafile: true,
  });
  if (bundle.outputFiles.length !== 1 || Object.values(bundle.metafile.outputs).some(output => output.imports.length)) {
    throw new Error('Dépendance externe au prototype.');
  }
  const code = bundle.outputFiles[0].text.replaceAll(/<\/script/gi, '<\\/script').replaceAll('<!--', '<\\!--');
  const css = await readFile(join(root, 'prototype/vision/vision.css'), 'utf8');
  if (/<\/style|@import|url\s*\(/i.test(css)) throw new Error('La feuille doit rester autonome.');
  const licenses = await Promise.all(['react', 'react-dom', 'scheduler', 'lucide-react'].map(async name =>
    name + '\n' + await readFile(join(root, 'node_modules', name, 'LICENSE'), 'utf8')));
  const policy = [
    "default-src 'none'", "script-src 'sha256-" + sha256(code).digest('base64') + "'",
    "style-src 'unsafe-inline'", "img-src data:", "connect-src 'none'", "object-src 'none'",
    "base-uri 'none'", "form-action 'none'", "worker-src 'none'",
  ].join('; ');
  return [
    '<!doctype html><html lang="fr"><head><meta charset="utf-8">',
    '<meta http-equiv="Content-Security-Policy" content="' + policy + '">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow">',
    '<title>Devisia Vision · Maison des pins</title><style>' + css + '</style></head>',
    '<body><main id="root"></main><noscript>Activez JavaScript pour examiner le dossier fictif hors ligne.</noscript>',
    '<template id="licences">' + escapeText(licenses.join('\n\n')) + '</template>',
    '<script>' + code + '</script></body></html>',
  ].join('\n');
}

export async function exportVision(target) {
  const html = await makeVision();
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, html, { encoding: 'utf8', flag: 'wx' });
  return { file: target, sha256: sha256(html).digest('hex'), bytes: Buffer.byteLength(html) };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const target = resolve(process.argv[2] || join(root, 'out', 'Vision-' + Date.now() + '.html'));
  if (!target.toLowerCase().endsWith('.html')) throw new Error('Fichier HTML attendu.');
  console.log(JSON.stringify(await exportVision(target)));
}
