import { describe, expect, it } from 'vitest';
import { filterProjects, parseWorkspace, projectLink, resultLink, workspaceActions, pageRows, workspaceLink, organizationFilter, workspaceDestination } from '../lib/workspace';

const id = '13700000-0000-4000-8000-000000000002';
const other = '13700000-0000-4000-8000-000000000003';
const context = { organization_id: id, organizations: [{ id, name: 'Atelier' }], favorites: [other], enabled: ['workspace_favorites'], shortcuts: [] };

describe('Espace de travail', () => {
  it('propage le périmètre aux parcours métier sans l’ajouter aux pages personnelles ou administratives', () => {
    for (const href of ['/dashboard', '/dashboard/quotes', '/dashboard/clients', '/dashboard/jobs', '/dashboard/team']) {
      expect(workspaceDestination(href, id)).toBe(href + '?entreprise=' + id);
    }
    expect(workspaceDestination('/project/new', id)).toBe('/project/new?mode=devis&entreprise=' + id);
    expect(workspaceDestination('/project/new')).toBe('/project/new?mode=devis');
    expect(workspaceDestination('/admin', id)).toBe('/admin');
    expect(workspaceDestination('/settings/parametres', id)).toBe('/settings/parametres');
    expect(() => workspaceDestination('/dashboard/jobs', 'autre')).toThrow();
  });
  it('porte une seule entreprise vers la création et les listes sans repli sur un autre compte', () => {
    expect(workspaceLink('/project/new?mode=devis', id)).toBe('/project/new?mode=devis&entreprise=' + id);
    expect(workspaceLink('/dashboard/quotes', id)).toBe('/dashboard/quotes?entreprise=' + id);
    expect(organizationFilter(new URLSearchParams('entreprise=' + id))).toBe(id);
    expect(organizationFilter(new URLSearchParams(''))).toBeUndefined();
    expect(() => organizationFilter(new URLSearchParams('entreprise=' + id + '&entreprise=' + other))).toThrow();
    expect(() => organizationFilter(new URLSearchParams('entreprise=non-valide'))).toThrow();
  });
  it('refuse une liste étrangère, un tenant ou un raccourci incohérent', () => {
    expect(parseWorkspace(context, id)).toEqual(context);
    expect(() => parseWorkspace(context, other)).toThrow();
    expect(() => parseWorkspace({ ...context, organizations: [] })).toThrow();
    expect(() => parseWorkspace({ ...context, favorites: ['../admin'] })).toThrow();
    expect(() => parseWorkspace({ ...context, shortcuts: ['admin'] })).toThrow();
  });
  it('construit uniquement des liens locaux et refuse les cibles inconnues', () => {
    expect(projectLink(id, 'volume')).toBe('/project/' + id + '?atelier=volume');
    expect(projectLink(id, 'purchases')).toBe('/project/' + id + '?atelier=purchases');
    expect(resultLink({ kind: 'quote', id, project_id: other })).toBe('/project/' + other + '?devis=' + id);
    expect(resultLink({ kind: 'job', id })).toBe('/dashboard/jobs/' + id);
    expect(resultLink({ kind: 'client', id })).toBe('/dashboard/clients/' + id);
    expect(resultLink({ kind: 'quote', id, project_id: 'https://example.test' })).toBeNull();
    expect(resultLink({ kind: 'admin', id })).toBeNull();
  });
  it('filtre les dossiers et préserve le tri de la source', () => {
    const rows = [{ id, title: 'Rénovation', status: 'draft' }, { id: other, title: 'Pignon', status: 'completed' }];
    expect(filterProjects(rows, 'favorites', [other], '')).toEqual([rows[1]]);
    expect(filterProjects(rows, 'current', [], 'reno')).toEqual([rows[0]]);
    expect(filterProjects(rows, 'completed', [], 'reno')).toEqual([]);
  });
  it('ne donne aucun accès par personnalisation', () => {
    expect(workspaceActions('volume', ['plans_metres'])).toBe(false);
    expect(workspaceActions('import', ['plans_metres'])).toBe(true);
    expect(workspaceActions('purchases', ['plans_purchasing'])).toBe(false);
    expect(workspaceActions('volume', ['plans_metres', 'plans_3d'])).toBe(true);
  });
  it('charge toutes les pages et écarte les résultats partiels', async () => {
    const rows = [1,2,3,4,5];
    expect(await pageRows(async (lo, hi) => ({ data: rows.slice(lo, hi + 1), error: null }), 2)).toEqual(rows);
    await expect(pageRows(async (lo) => lo ? { data: null, error: 'indisponible' } : { data: [1,2], error: null }, 2)).rejects.toThrow();
  });
});
