import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypeScript from 'eslint-config-next/typescript';
import { readFileSync } from 'node:fs';

const ocrAssets = JSON.parse(readFileSync(new URL('./lib/plans-metres/ocr-assets.json', import.meta.url), 'utf8'));

export default defineConfig([
  ...nextVitals,
  ...nextTypeScript,
  {
    linterOptions: {
      reportUnusedDisableDirectives: 'off',
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-empty-object-type': 'off',
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      'react-hooks/immutability': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  globalIgnores([
    '.next/**',
    '.open-next/**',
    '.wrangler/tmp/**',
    // Only the pinned files copied by scripts/plans/copy-ocr-assets.mjs.
    ...ocrAssets.files.map(({ path }) => `public${ocrAssets.basePath}/${path}`),
    'out/**',
    'build/**',
    'next-env.d.ts',
    'supabase/functions/**',
    // Agent skills installed locally, never part of the application.
    '.claude/**',
  ]),
]);
