/** Vector PDF fixtures, generated in memory from the local example only.
 * Deliberately deterministic, with no timestamps, external fonts or network. */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

function pdf(stream) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + 'endstream',
  ];
  let file = '%PDF-1.7\n';
  const offsets = ['0000000000 65535 f '];
  objects.forEach((value, i) => {
    offsets.push(String(Buffer.byteLength(file)).padStart(10, '0') + ' 00000 n ');
    file += (i + 1) + ' 0 obj\n' + value + '\nendobj\n';
  });
  const start = Buffer.byteLength(file);
  file += 'xref\n0 6\n' + offsets.join('\n') + '\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n';
  return Buffer.from(file);
}

function sheet(d, plan) {
  const commands = ['0.13 0.22 0.24 rg 0.13 0.22 0.24 RG'];
  const n = value => String(Math.round(value * 100) / 100);
  const title = (x, y, size, str) => {
    if (!/^[\w /.,:+-]+$/.test(str)) throw Error('Unsupported synthetic PDF label.');
    commands.push('BT /F1 ' + size + ' Tf ' + n(x) + ' ' + n(y) + ' Td (' + str + ') Tj ET');
  };
  const path = (x, y, dx, dy) => commands.push([n(x), n(y), 'm', n(x + dx), n(y + dy), 'l S'].join(' '));
  const rect = (x, y, w, h) => commands.push([x, y, w, h].map(n).join(' ') + ' re S');
  const scale = 55, x0 = (842 - d.width * scale) / 2;
  const h = (plan ? d.depth : d.top) * scale, bottom = (595 - h) / 2;
  title(45, 547, 21, plan ? '01 / Plan du niveau 0' : '02 / Facade sud');
  title(616, 548, 12, 'DEVISIA  /  ' + d.ref + '  /  ETUDE');
  commands.push('0.6 w');
  path(45, 526, 752, 0);
  title(45, 33, 10, 'DOCUMENT SYNTHETIQUE     /     Cotes en metres     /     Ne pas utiliser pour execution');
  title(700, 33, 10, '1 / 1');
  title(405, bottom + h + 18, 12, d.width.toFixed(2) + ' m');
  title(48, bottom + h / 2, 12, (plan ? d.depth : d.top).toFixed(2) + ' m');
  commands.push('3 w');
  rect(x0, bottom, d.width * scale, h);
  commands.push('0.8 w');
  if (plan) {
    title(364, 304, 15, 'SEJOUR');
    title(365, 281, 11, 'HSP ' + d.ceiling.toFixed(2) + ' m');
    title(753, 473, 12, 'N');
    path(757, 433, 0, 30);
    path(750, 454, 7, 9);
    path(764, 454, -7, 9);
  } else {
    commands.push('[4 4] 0 d');
    path(x0, bottom + d.ceiling * scale, d.width * scale, 0);
    commands.push('[] 0 d');
    title(x0 + 8, bottom + d.ceiling * scale + 8, 10, 'Plafond + ' + d.ceiling.toFixed(2));
  }
  for (const o of d.openings) {
    const x = x0 + o.x * scale, y = bottom + (plan ? -3 : o.sill * scale);
    const w = o.width * scale, height = plan ? 6 : o.height * scale;
    commands.push('0.08 0.47 0.42 RG 1.5 w');
    rect(x, y, w, height);
    for (let i = 1; i < o.panes; i++) path(x + i * w / o.panes, y, 0, height);
    title(x, bottom - 20, 10, o.ref + ' / ' + o.width.toFixed(2));
    title(x, bottom - 34, 9, plan ? 'x ' + o.x.toFixed(2) : 'h ' + o.height.toFixed(2) + ' + ' + o.sill.toFixed(2));
  }
  return pdf(commands.join('\n') + '\n');
}

export async function makeSheets() {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../../prototype/vision/dossier.ts', import.meta.url))],
    bundle: true, write: false, format: 'esm', platform: 'node',
  });
  const { demo } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
  return Object.fromEntries(['plan', 'facade'].map(role => {
    const bytes = sheet(demo, role === 'plan');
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
