import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const assets: Record<string, { path: string; type: string }> = {
  'worker.min.js': {
    path: join(process.cwd(), 'node_modules', 'tesseract.js', 'dist', 'worker.min.js'),
    type: 'text/javascript; charset=utf-8',
  },
  'fra.traineddata.gz': {
    path: join(process.cwd(), 'node_modules', '@tesseract.js-data', 'fra', '4.0.0_best_int', 'fra.traineddata.gz'),
    type: 'application/gzip',
  },
  'core/tesseract-core-lstm.wasm.js': {
    path: join(process.cwd(), 'node_modules', 'tesseract.js-core', 'tesseract-core-lstm.wasm.js'),
    type: 'text/javascript; charset=utf-8',
  },
  'core/tesseract-core-simd-lstm.wasm.js': {
    path: join(process.cwd(), 'node_modules', 'tesseract.js-core', 'tesseract-core-simd-lstm.wasm.js'),
    type: 'text/javascript; charset=utf-8',
  },
  'core/tesseract-core-relaxedsimd-lstm.wasm.js': {
    path: join(process.cwd(), 'node_modules', 'tesseract.js-core', 'tesseract-core-relaxedsimd-lstm.wasm.js'),
    type: 'text/javascript; charset=utf-8',
  },
};

export async function GET(_request: Request, context: { params: Promise<{ asset: string[] }> }) {
  const key = (await context.params).asset.join('/');
  const asset = assets[key];
  if (!asset) return new Response('Introuvable', { status: 404 });
  return new Response(await readFile(/* turbopackIgnore: true */ asset.path), {
    headers: {
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Type': asset.type,
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
