/** @type {import('next').NextConfig} */
if (process.env.VERCEL_ENV === 'production') throw Error('Cette branche est réservée à la Preview synthétique.');
const nextConfig = {
  experimental: {
    workerThreads: false,
    cpus: 1,
  },
  compress: true,
  productionBrowserSourceMaps: false,
  images: {
    unoptimized: true,
    formats: ['image/avif', 'image/webp'],
  },
  env: {
    NEXT_PUBLIC_SUPABASE_URL: 'https://devizia-v12.invalid',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_synthetic_preview_only',
  },
  async headers() {
    return [
      {source: '/:path*', headers: [{key:'Content-Security-Policy', value:"connect-src 'self' https://devizia-v12.invalid"}]},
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
