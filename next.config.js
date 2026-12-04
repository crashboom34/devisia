const plansBranch = ['codex/v13-plans-metres', 'codex/v132-plans-professionnels'].includes(process.env.VERCEL_GIT_COMMIT_REF);
const isolatedPlansPreview = process.env.VERCEL_ENV === 'preview' && plansBranch;

if (plansBranch && process.env.VERCEL_ENV === 'production') {
  throw new Error('La branche Plans & Métrés est réservée à la qualification.');
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    workerThreads: false,
    cpus: 1,
  },
  compress: true,
  productionBrowserSourceMaps: false,
  outputFileTracingIncludes: {
    '/api/plans/ocr-assets/*': [
      './node_modules/tesseract.js/dist/worker.min.js',
      './node_modules/tesseract.js-core/tesseract-core*-lstm.wasm.js',
      './node_modules/@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz',
    ],
  },
  images: {
    unoptimized: true,
    formats: ['image/avif', 'image/webp'],
  },
  env: {
    NEXT_PUBLIC_PLANS_ISOLATED_PREVIEW: isolatedPlansPreview ? 'true' : 'false',
    NEXT_PUBLIC_SUPABASE_URL: isolatedPlansPreview ? 'https://devizia-plans.invalid' : process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: isolatedPlansPreview ? 'sb_publishable_synthetic_preview_only' : process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  },
  async headers() {
    const demoPolicy = {
      key: 'Content-Security-Policy',
      value: "connect-src 'self' blob:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'self'",
    };
    return [
      { source: isolatedPlansPreview ? '/:path*' : '/demo/plans', headers: [demoPolicy] },
      {
        source: '/:all*(svg|jpg|jpeg|png|gif|ico|webp|avif)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
