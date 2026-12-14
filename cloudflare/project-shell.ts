import type { PlanAction } from '../lib/workspace';

// /project/new is a distinct, prerendered page. Only UUIDs can select a dossier.
const intents: readonly (PlanAction | 'cadrage')[] = ['import', 'measures', 'purchases', 'volume', 'cadrage'];
const projectPath = /^\/project\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/?$/i;
const nextRequestHeaders = [
  'RSC', 'Next-Action', 'Next-Router-State-Tree', 'Next-Router-Prefetch',
  'Next-Router-Segment-Prefetch', 'Next-Url', 'X-Nextjs-Data',
];

export function projectLocation(url: URL) {
  const projectId = projectPath.exec(url.pathname)?.[1];
  if (!projectId) return null;
  const quotes = url.searchParams.getAll('devis');
  const targets = url.searchParams.getAll('atelier');
  const intent = !quotes.length && targets.length === 1 ? intents.find(item => item === targets[0]) : undefined;
  return { projectId, focusedQuoteId: quotes.length === 1 ? quotes[0] : undefined, intent };
}

export function documentShell(
  request: Request,
  projectHtml: string,
  commercialHtml: Readonly<Record<string, string>>,
) {
  if ((request.method !== 'GET' && request.method !== 'HEAD')
    || nextRequestHeaders.some(header => request.headers.has(header))
    || request.headers.get('Accept')?.includes('text/x-component')) return null;

  const url = new URL(request.url);
  if (url.searchParams.has('_rsc')) return null;
  const project = projectPath.test(url.pathname);
  const html = project ? projectHtml : commercialHtml[url.pathname];
  if (!html) return null;

  return new Response(request.method === 'HEAD' ? null : html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Devisia-Route': project ? 'project-shell' : 'commercial-shell',
    },
  });
}
