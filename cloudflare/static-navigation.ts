// Complete, immutable React payloads emitted by this build for the same static
// pages as the HTML shell. Session data is fetched independently by the client.
type NavigationPage = Readonly<{ full: string; tree: string; page: string }>;
const bypassHeaders = [
  'Authorization', 'Content-Type', 'Next-Action', 'X-Nextjs-Data', 'X-Nextjs-Resume',
  'X-Prerender-Revalidate', 'X-Prerender-Revalidate-If-Generated', 'X-Next-Revalidated-Tags',
  'X-Next-Revalidate-Tag-Token', 'X-Matched-Path', 'Next-HMR-Refresh', 'Range',
];

export function staticNavigation(request: Request, pages: Readonly<Record<string, NavigationPage>>): Response | null {
  const h = request.headers;
  if (request.method !== 'GET' || h.get('RSC') !== '1') return null;
  const { pathname } = new URL(request.url);
  if (!Object.hasOwn(pages, pathname) || bypassHeaders.some(key => h.has(key)) ||
      /(?:^|;\s*)(?:__prerender_bypass|__next_preview_data)=/.test(h.get('Cookie') ?? '')) return null;
  const from = h.get('Next-Url');
  if (from !== null && (!from.startsWith('/') || from.startsWith('//') || from.includes('\\'))) return null;
  const page = pages[pathname];
  const segment = h.get('Next-Router-Segment-Prefetch');
  const prefetch = h.get('Next-Router-Prefetch');
  const state = h.get('Next-Router-State-Tree');
  let body: string;
  if (prefetch !== null || segment !== null) {
    // Serve only the two segment shapes verified against Next in a browser.
    if (prefetch !== '1' || !segment || state !== null) return null;
    if (segment === '/_tree') body = page.tree;
    else if (segment === pathname + '/__PAGE__') body = page.page;
    else return null;
  } else {
    if (state !== null) {
      if (state.length > 16_384 || !state.startsWith('%5B')) return null;
      try {
        const tree = JSON.parse(decodeURIComponent(state));
        if (!Array.isArray(tree) || tree[0] !== '' || typeof tree[1] !== 'object' || !tree[1]) return null;
      } catch {
        return null;
      }
    }
    body = page.full;
  }
  if (!body) return null;

  return new Response(body, {
    headers: {
      'Content-Type': 'text/x-component; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      Vary: 'RSC, Next-Router-State-Tree, Next-Router-Prefetch, Next-Router-Segment-Prefetch, Next-Url',
      'X-Nextjs-Prerender': '1',
      'X-Nextjs-Stale-Time': '300',
      ...(segment ? { 'X-Nextjs-Postponed': '2' } : {}),
      'X-Devisia-Route': 'static-navigation',
    },
  });
}
