/** Vector PDF fixtures, generated in memory from the local example only.
 * Deliberately deterministic, with no timestamps, external fonts or network. */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

export async function makeSheets() {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../../lib/vision/reference-pdf.ts', import.meta.url))],
    bundle: true, write: false, format: 'esm', platform: 'node',
  });
  const { makeReferencePdf } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
  return Object.fromEntries(['plan', 'facade'].map(role => {
    const bytes = Buffer.from(makeReferencePdf(role));
    return [role, { bytes, sha256Hex: createHash('sha256').update(bytes).digest('hex'), size: bytes.length }];
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = process.argv[2];
  const sheets = await makeSheets();
  if (output) await mkdir(output, { recursive: true });
  for (const [role, file] of Object.entries(sheets)) {
    if (output) await writeFile(join(output, role + '.pdf'), file.bytes, { flag: 'wx' });
    console.log(role, file.size, file.sha256Hex);
  }
}
