// A document navigation selects the precompiled HTML path, not a dynamic Next RSC response.
export function openProject(projectId: string, quoteId?: string, intent?: 'cadrage') {
  const url = new URL('/project/' + encodeURIComponent(projectId), window.location.origin);
  if (quoteId) url.searchParams.set('devis', quoteId);
  else if (intent) url.searchParams.set('atelier', intent);
  window.location.assign(url.href);
}
