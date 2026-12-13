import type { Project } from './supabase';
import type { DashboardEstimateRow } from './dashboard-metrics';

export const actionLabels = {
  import: 'Importer un plan', measures: 'Métrés', purchases: 'Préparer les achats', volume: 'Maquette 3D',
  jobs: 'Rentabilité', quotes: 'Tous les devis', clients: 'Clients', team: 'Équipe', settings: 'Paramètres',
};
export type ActionKey = keyof typeof actionLabels;
export type PlanAction = 'import' | 'measures' | 'purchases' | 'volume';
export const planActions: PlanAction[] = ['import', 'measures', 'purchases', 'volume'];
export const defaultActions: ActionKey[] = [...planActions, 'jobs'];
export type ProjectSummary = Pick<Project, 'id' | 'title' | 'status' | 'updated_at' | 'created_at' | 'client_name'>;
export interface QuoteSummary extends DashboardEstimateRow {
  id: string;
  project_id: string;
  quote_title: string | null;
  estimate_number: string | null;
  client_name: string | null;
  created_at: string;
}
export interface Workspace {
  organization_id: string;
  organizations: { id: string; name: string }[];
  enabled: string[];
  favorites: string[];
  shortcuts: ActionKey[];
}
export type SearchHit = { id: string; project_id?: string | null; kind: string; title: string; subtitle?: string | null };
export const resultLabels: Record<string, string> = { quote: 'Devis', project: 'Dossier', client: 'Client', job: 'Chantier' };
const isId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);

export function parseWorkspace(data: unknown, expected?: string | null): Workspace {
  const x = data as Workspace;
  if (!x || !isId(x.organization_id) || (expected && x.organization_id !== expected)
    || !Array.isArray(x.organizations) || !x.organizations.some(o => o.id === x.organization_id)
    || !x.organizations.every(o => o && isId(o.id) && typeof o.name === 'string')
    || !Array.isArray(x.enabled) || !x.enabled.every(key => typeof key === 'string')
    || !Array.isArray(x.favorites) || !x.favorites.every(isId)
    || !Array.isArray(x.shortcuts) || !x.shortcuts.every(k => Object.hasOwn(actionLabels, k))
    || x.shortcuts.length > 6 || new Set(x.shortcuts).size !== x.shortcuts.length) {
    throw new Error('Droits ou préférences indisponibles');
  }
  return x;
}

export function organizationFilter(params: URLSearchParams) {
  const orgs = params.getAll('entreprise');
  if (!orgs.length) return undefined;
  if (orgs.length !== 1 || !isId(orgs[0])) throw new Error('Entreprise indéterminée');
  return orgs[0];
}

export function workspaceLink(path: string, org?: string) {
  if (!org) return path;
  if (!isId(org)) throw new Error('Entreprise indéterminée');
  return path + (path.includes('?') ? '&' : '?') + 'entreprise=' + org;
}

/** Navigation only. New-site CTAs deliberately use workspaceLink without quote mode. */
export function workspaceDestination(path: string, org?: string) {
  if (path === '/project/new') return workspaceLink('/project/new?mode=devis', org);
  return ['/dashboard', '/dashboard/quotes', '/dashboard/jobs', '/dashboard/team', '/dashboard/clients'].includes(path)
    ? workspaceLink(path, org) : path;
}

export function projectLink(id: string, action?: PlanAction) {
  return '/project/' + encodeURIComponent(id) + (action ? '?atelier=' + action : '');
}
export function resultLink(hit: Pick<SearchHit, 'kind' | 'id' | 'project_id'>) {
  if (!isId(hit.id)) return null;
  switch (hit.kind) {
    case 'project': return projectLink(hit.id);
    case 'quote': return isId(hit.project_id) ? projectLink(hit.project_id) + '?devis=' + hit.id : null;
    case 'job': return '/dashboard/jobs/' + hit.id;
    case 'client': return '/dashboard/clients/' + hit.id;
    default: return null;
  }
}

export function workspaceActions(key: ActionKey, enabled: readonly string[]) {
  if (key === 'jobs') return enabled.includes('job_management');
  if (key === 'import' || key === 'measures') return enabled.includes('plans_metres');
  if (key === 'volume') return enabled.includes('plans_metres') && enabled.includes('plans_3d');
  if (key === 'purchases') return enabled.includes('plans_metres') && enabled.includes('plans_purchasing');
  return true;
}

export function folded(text: string) {
  return text.toLocaleLowerCase('fr-FR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}
export type ProjectFilter = 'recent' | 'current' | 'favorites' | 'completed' | 'archived';
export function filterProjects<T extends { id: string; title: string; client_name?: string | null; status: string | null }>(
  rows: T[], filter: ProjectFilter, favorites: string[], query: string,
) {
  const needle = folded(query);
  return rows.filter(p => {
    if (filter === 'favorites' && !favorites.includes(p.id)) return false;
    if (filter === 'current' && (p.status === 'completed' || p.status === 'archived')) return false;
    if ((filter === 'completed' || filter === 'archived') && p.status !== filter) return false;
    return !needle || folded(p.title + ' ' + (p.client_name ?? '')).includes(needle);
  });
}

// Supabase caps a single response. Do not silently report totals from only the first page.
export async function pageRows<T>(
  fetchPage: (start: number, end: number) => PromiseLike<{ data: T[] | null; error: unknown }>, size = 250,
) {
  const rows: T[] = [];
  for (let offset = 0; ; offset += size) {
    const { data, error } = await fetchPage(offset, offset + size - 1);
    if (error || !data) throw new Error('Lecture interrompue');
    rows.push(...data);
    if (data.length < size) return rows;
  }
}
