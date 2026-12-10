import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import manifest from '@/lib/plans-metres/ocr-assets.json';
import { OCR_ASSET_BASE } from '@/lib/plans-metres/ocr';

const root = process.cwd();
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const installedVersion = (name: string) => JSON.parse(readFileSync(join(root, 'node_modules', name, 'package.json'), 'utf8')).version;

describe('ressources OCR statiques', () => {
  it('sert les cinq fichiers depuis un chemin versionné et non depuis une route serveur', () => {
    expect(OCR_ASSET_BASE).toBe(manifest.basePath);
    expect(manifest.basePath).toBe(
      `/plans-ocr/tesseract-${installedVersion('tesseract.js')}-core-${installedVersion('tesseract.js-core')}-fra-${installedVersion('@tesseract.js-data/fra')}`,
    );
    expect(manifest.files.map(file => file.path).sort()).toEqual([
      'core/tesseract-core-lstm.wasm.js',
      'core/tesseract-core-relaxedsimd-lstm.wasm.js',
      'core/tesseract-core-simd-lstm.wasm.js',
      'fra.traineddata.gz',
      'worker.min.js',
    ]);
    expect(existsSync(join(root, 'app', 'api', 'plans', 'ocr-assets'))).toBe(false);
  });

  it('épingle la taille et l’empreinte des fichiers installés', () => {
    for (const file of manifest.files) {
      const bytes = readFileSync(join(root, file.source));
      expect({ path: file.path, bytes: bytes.length, sha256: sha256(bytes) }).toEqual({ path: file.path, bytes: file.bytes, sha256: file.sha256 });
      expect(file.bytes).toBeLessThan(25 * 1024 * 1024);
    }
  });

  it('copie des fichiers identiques dans public avant le build', () => {
    execFileSync(process.execPath, [join(root, 'scripts', 'plans', 'copy-ocr-assets.mjs')], { stdio: 'pipe' });
    for (const file of manifest.files) {
      const copied = readFileSync(join(root, 'public', ...manifest.basePath.split('/').filter(Boolean), ...file.path.split('/')));
      expect(sha256(copied)).toBe(file.sha256);
    }
  });

  it('déclare un cache immuable pour Cloudflare comme pour Next.js', () => {
    const headers = readFileSync(join(root, 'public', '_headers'), 'utf8').replace(/\r\n/g, '\n');
    expect(headers).toMatch(/^\/plans-ocr\/\*\n\s+Cache-Control: public, max-age=31536000, immutable/m);
    expect(headers).toContain('X-Content-Type-Options: nosniff');
    expect(readFileSync(join(root, 'next.config.js'), 'utf8')).toContain("source: '/plans-ocr/:path*'");
  });
});
