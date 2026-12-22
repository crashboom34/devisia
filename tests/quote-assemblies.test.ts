import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  archiveAssembly, assemblyEconomics, assemblyToLine, libraryErrorMessage, lineToAssemblyDraft,
  listAssemblies, parseAssemblies, saveAssembly, type QuoteAssembly,
} from '../lib/quote-assemblies';

const client = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: client }));

const ORG = '02b155da-4c26-4721-908e-83eecfe7ca95';
const ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

const row = {
  id: ID, name: 'Pose faïence murale', description: 'Colle et joints compris', unit: 'm²',
  unit_price_ht: '58.0000', tva_percent: '10.0', material_cost: '14.50', labor_minutes: '45.00', hourly_cost: '42.00',
  price_source: 'Facture Point P', price_observed_on: '2026-11-30', version: 2, archived: false, updated_at: '2026-12-01T10:00:00Z',
};

function assembly(overrides: Partial<QuoteAssembly> = {}): QuoteAssembly {
  return { ...parseAssemblies([row])[0], ...overrides };
}

describe('lecture stricte de la bibliothèque', () => {
  it('convertit les numériques PostgreSQL en nombres', () => {
    const [parsed] = parseAssemblies([row]);
    expect(parsed).toMatchObject({ unit_price_ht: 58, tva_percent: 10, material_cost: 14.5, labor_minutes: 45, hourly_cost: 42 });
    expect(parsed).not.toHaveProperty('updated_at');
  });

  it('garde null pour un coût inconnu, jamais zéro', () => {
    const [parsed] = parseAssemblies([{ ...row, material_cost: null, labor_minutes: null }]);
    expect(parsed.material_cost).toBeNull();
    expect(parsed.labor_minutes).toBeNull();
  });

  it.each([
    ['pas un tableau', { ...row }],
    ['id invalide', [{ ...row, id: 'x' }]],
    ['TVA hors liste', [{ ...row, tva_percent: 7 }]],
    ['prix négatif', [{ ...row, unit_price_ht: -1 }]],
    ['coût non numérique', [{ ...row, material_cost: 'abc' }]],
    ['date mal formée', [{ ...row, price_observed_on: '30/11/2026' }]],
    ['version absente', [{ ...row, version: undefined }]],
  ])('refuse une réponse inattendue : %s', (_label, raw) => {
    expect(() => parseAssemblies(raw)).toThrow();
  });
});

describe('économie d’un ouvrage', () => {
  it('calcule coût, marge, taux de marque et taux de marge par unité', () => {
    const economics = assemblyEconomics(assembly());
    expect(economics).toMatchObject({ complete: true, materialPerUnit: 14.5, laborPerUnit: 31.5, costPerUnit: 46, marginPerUnit: 12 });
    expect(economics.markRate).toBeCloseTo(12 / 58, 10);
    expect(economics.marginRate).toBeCloseTo(12 / 46, 10);
  });

  it.each([
    ['matériau inconnu', { material_cost: null }],
    ['temps inconnu', { labor_minutes: null }],
    ['taux horaire inconnu', { hourly_cost: null }],
  ])('ne prétend aucune marge si un composant manque : %s', (_label, overrides) => {
    const economics = assemblyEconomics(assembly(overrides));
    expect(economics).toMatchObject({ complete: false, costPerUnit: null, marginPerUnit: null, markRate: null, marginRate: null });
  });

  it('accepte un ouvrage sans main-d’œuvre déclarée à zéro minute', () => {
    expect(assemblyEconomics(assembly({ labor_minutes: 0 }))).toMatchObject({ complete: true, laborPerUnit: 0, costPerUnit: 14.5 });
  });

  it('ne divise pas par zéro pour un prix ou un coût nul', () => {
    const economics = assemblyEconomics(assembly({ unit_price_ht: 0, material_cost: 0, labor_minutes: 0 }));
    expect(economics.markRate).toBeNull();
    expect(economics.marginRate).toBeNull();
  });
});

describe('insertion dans un devis', () => {
  it('copie l’ouvrage et calcule montants et coûts internes de la ligne', () => {
    const line = assemblyToLine(assembly(), 12.5, 'new-test');
    expect(line).toEqual({
      cost_line_key: 'new-test', poste: 'Pose faïence murale', description: 'Colle et joints compris',
      quantity: 12.5, unit: 'm²', unit_price_ht: 58, tva_percent: 10,
      amount_ht: 725, tva_amount: 72.5, amount_ttc: 797.5,
      materials_cost: 181.25, labor_cost: 393.75, cost_price: 575,
    });
  });

  it('insère sans coût interne quand l’ouvrage est incomplet', () => {
    const line = assemblyToLine(assembly({ hourly_cost: null }), 3, 'new-test');
    expect(line.amount_ht).toBe(174);
    expect(line).not.toHaveProperty('materials_cost');
    expect(line).not.toHaveProperty('labor_cost');
    expect(line).not.toHaveProperty('cost_price');
  });

  it('génère une clé de ligne nouvelle par défaut', () => {
    const first = assemblyToLine(assembly(), 1);
    const second = assemblyToLine(assembly(), 1);
    expect(first.cost_line_key).toMatch(/^new-/);
    expect(first.cost_line_key).not.toBe(second.cost_line_key);
  });

  it.each([0, -2, Number.NaN, Number.POSITIVE_INFINITY])('refuse la quantité %s', (quantity) => {
    expect(() => assemblyToLine(assembly(), quantity)).toThrow('Quantité invalide');
  });
});

describe('enregistrement d’une ligne comme ouvrage', () => {
  const item = {
    cost_line_key: 'line-1', poste: '  Receveur extra-plat  ', description: '90 × 120', quantity: 2, unit: 'u',
    unit_price_ht: 380, tva_percent: 10, amount_ht: 760, tva_amount: 76, amount_ttc: 836,
    materials_cost: 501, labor_cost: 180, cost_price: 681,
  };

  it('ramène le matériau à l’unité et laisse la main-d’œuvre à décrire', () => {
    expect(lineToAssemblyDraft(item)).toEqual({
      name: 'Receveur extra-plat', description: '90 × 120', unit: 'u', unit_price_ht: 380, tva_percent: 10,
      material_cost: 250.5, labor_minutes: null, hourly_cost: null, price_source: null, price_observed_on: null,
      laborCostPerUnitHint: 90,
    });
  });

  it('laisse les coûts inconnus quand la ligne n’en porte pas', () => {
    const { materials_cost: _m, labor_cost: _l, cost_price: _c, ...bare } = item;
    const draft = lineToAssemblyDraft({ ...bare, tva_percent: 7, unit: ' ' });
    expect(draft).toMatchObject({ material_cost: null, laborCostPerUnitHint: null, tva_percent: 20, unit: 'u' });
  });
});

describe('appels à la base', () => {
  beforeEach(() => client.rpc.mockReset());

  it('liste avec recherche nettoyée', async () => {
    client.rpc.mockResolvedValue({ data: [row], error: null });
    const list = await listAssemblies(ORG, '  faïence ');
    expect(client.rpc).toHaveBeenCalledWith('list_quote_assemblies', { p_organization_id: ORG, p_query: 'faïence', p_include_archived: false });
    expect(list).toHaveLength(1);
  });

  it('crée sans id ni version, met à jour avec la version attendue', async () => {
    client.rpc.mockResolvedValue({ data: row, error: null });
    const draft = lineToAssemblyDraft(assemblyToLine(assembly(), 1, 'k'));
    await saveAssembly(ORG, draft);
    expect(client.rpc.mock.calls[0][1]).toMatchObject({ p_assembly_id: null, p_expected_version: null, p_name: 'Pose faïence murale' });
    await saveAssembly(ORG, draft, { id: ID, version: 2 });
    expect(client.rpc.mock.calls[1][1]).toMatchObject({ p_assembly_id: ID, p_expected_version: 2 });
    expect(client.rpc.mock.calls[1][1]).not.toHaveProperty('laborCostPerUnitHint');
  });

  it('archive avec la version attendue', async () => {
    client.rpc.mockResolvedValue({ data: { ...row, archived: true, version: 3 }, error: null });
    const archived = await archiveAssembly(ORG, { id: ID, version: 2 });
    expect(client.rpc).toHaveBeenCalledWith('archive_quote_assembly', { p_organization_id: ORG, p_assembly_id: ID, p_expected_version: 2 });
    expect(archived.archived).toBe(true);
  });

  it.each(['42501', '23505', '40001', '22023', '54000'])('traduit le code %s sans fuite technique', async (code) => {
    client.rpc.mockResolvedValue({ data: null, error: { code, message: 'raw postgres detail' } });
    await expect(listAssemblies(ORG)).rejects.toThrow(libraryErrorMessage(code));
    expect(libraryErrorMessage(code)).not.toMatch(/postgres|raw/i);
  });

  it('donne un message générique pour un code inconnu', () => {
    expect(libraryErrorMessage(undefined)).toBe('La bibliothèque n’a pas pu être mise à jour. Réessayez.');
  });
});
