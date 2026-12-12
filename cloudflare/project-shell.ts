// Only real project paths. Next owns /new, /create, RSC and server actions.
const projectPath = /^\/project\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/?$/i;

export function projectLocation(url: URL) {
  const projectId = projectPath.exec(url.pathname)?.[1];
  if (!projectId) return null;
  const quotes = url.searchParams.getAll('devis');
  return { projectId, focusedQuoteId: quotes.length === 1 ? quotes[0] : undefined };
}

export function projectShell(request: Request, html: string) {
  if (!['GET', 'HEAD'].includes(request.method) || request.headers.has('RSC')
    || request.headers.has('Next-Router-State-Tree') || !projectPath.test(new URL(request.url).pathname)) return null;
  return new Response(request.method === 'HEAD' ? null : html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Devisia-Route': 'project-shell',
    },
  });
}
