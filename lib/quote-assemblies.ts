import { calculateLineAmounts, roundCents, type EstimateItem } from './pricing/engine';
import { supabase } from './supabase';

/** A reusable selling work item of one organization, with its internal costs per unit. */
export interface QuoteAssembly {
  id: string;
  name: string;
  description: string;
  unit: string;
  unit_price_ht: number;
  tva_percent: number;
  /** Per unit. `null` means unknown, never zero. */
  material_cost: number | null;
  labor_minutes: number | null;
  hourly_cost: number | null;
  price_source: string | null;
  price_observed_on: string | null;
  version: number;
  archived: boolean;
}

export type QuoteAssemblyDraft = Omit<QuoteAssembly, 'id' | 'version' | 'archived'>;

export const VAT_RATES = [0, 2.1, 5.5, 10, 20] as const;
export const LIBRARY_FEATURE = 'library_assemblies';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function finiteOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const number = typeof value === 'string' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number) || number < 0) throw new Error('Montant invalide');
  return number;
}

/** Strict reading of the RPC payload: anything unexpected is refused, not guessed. */
export function parseAssemblies(raw: unknown): QuoteAssembly[] {
  if (!Array.isArray(raw)) throw new Error('Bibliothèque illisible');
  return raw.map((row) => {
    if (!row || typeof row !== 'object') throw new Error('Ouvrage illisible');
    const value = row as Record<string, unknown>;
    const price = finiteOrNull(value.unit_price_ht);
    const vat = finiteOrNull(value.tva_percent);
    if (typeof value.id !== 'string' || !UUID.test(value.id) || typeof value.name !== 'string' || !value.name.trim()
      || typeof value.unit !== 'string' || !value.unit.trim() || price === null || vat === null
      || !(VAT_RATES as readonly number[]).includes(vat) || typeof value.version !== 'number' || value.version < 1
      || typeof value.archived !== 'boolean'
      || (value.price_observed_on !== null && value.price_observed_on !== undefined
        && (typeof value.price_observed_on !== 'string' || !DATE.test(value.price_observed_on)))) {
      throw new Error('Ouvrage illisible');
    }
    return {
      id: value.id, name: value.name, description: typeof value.description === 'string' ? value.description : '',
      unit: value.unit, unit_price_ht: price, tva_percent: vat,
      material_cost: finiteOrNull(value.material_cost), labor_minutes: finiteOrNull(value.labor_minutes),
      hourly_cost: finiteOrNull(value.hourly_cost),
      price_source: typeof value.price_source === 'string' ? value.price_source : null,
      price_observed_on: typeof value.price_observed_on === 'string' ? value.price_observed_on : null,
      version: value.version, archived: value.archived,
    };
  });
}

export interface AssemblyEconomics {
  /** All internal components are known. Otherwise no cost and no margin is claimed. */
  complete: boolean;
  materialPerUnit: number | null;
  laborPerUnit: number | null;
  costPerUnit: number | null;
  marginPerUnit: number | null;
  /** Taux de marque: margin / selling price. */
  markRate: number | null;
  /** Taux de marge: margin / cost. */
  marginRate: number | null;
}

export function assemblyEconomics(assembly: Pick<QuoteAssembly, 'unit_price_ht' | 'material_cost' | 'labor_minutes' | 'hourly_cost'>): AssemblyEconomics {
  const laborPerUnit = assembly.labor_minutes !== null && assembly.hourly_cost !== null
    ? roundCents(assembly.labor_minutes / 60 * assembly.hourly_cost) : null;
  const complete = assembly.material_cost !== null && laborPerUnit !== null;
  const costPerUnit = complete ? roundCents((assembly.material_cost as number) + (laborPerUnit as number)) : null;
  const marginPerUnit = costPerUnit === null ? null : roundCents(assembly.unit_price_ht - costPerUnit);
  return {
    complete,
    materialPerUnit: assembly.material_cost,
    laborPerUnit,
    costPerUnit,
    marginPerUnit,
    markRate: marginPerUnit !== null && assembly.unit_price_ht > 0 ? marginPerUnit / assembly.unit_price_ht : null,
    marginRate: marginPerUnit !== null && costPerUnit !== null && costPerUnit > 0 ? marginPerUnit / costPerUnit : null,
  };
}

/**
 * A quote line that copies the assembly as it is now. Later edits of the
 * assembly never reach this line. Internal costs are set only when complete.
 */
export function assemblyToLine(assembly: QuoteAssembly, quantity: number, key = `new-${crypto.randomUUID()}`): EstimateItem {
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Quantité invalide');
  const base = {
    cost_line_key: key, poste: assembly.name, description: assembly.description, quantity, unit: assembly.unit,
    unit_price_ht: assembly.unit_price_ht, tva_percent: assembly.tva_percent,
  };
  const line: EstimateItem = { ...base, ...calculateLineAmounts(base) };
  const economics = assemblyEconomics(assembly);
  if (economics.complete) {
    line.materials_cost = roundCents(quantity * (economics.materialPerUnit as number));
    line.labor_cost = roundCents(quantity * (economics.laborPerUnit as number));
    line.cost_price = roundCents(line.materials_cost + line.labor_cost);
  }
  return line;
}

/**
 * Prefill an assembly from an existing quote line. Material cost per unit is
 * derived; labour stays to be described as time and hourly cost.
 */
export function lineToAssemblyDraft(item: EstimateItem): QuoteAssemblyDraft & { laborCostPerUnitHint: number | null } {
  const quantity = Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : null;
  const perUnit = (value: number | undefined) => quantity !== null && typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? roundCents(value / quantity) : null;
  return {
    name: item.poste.trim().slice(0, 160),
    description: (item.description ?? '').slice(0, 2000),
    unit: item.unit.trim().slice(0, 20) || 'u',
    unit_price_ht: Number.isFinite(item.unit_price_ht) && item.unit_price_ht >= 0 ? item.unit_price_ht : 0,
    tva_percent: (VAT_RATES as readonly number[]).includes(item.tva_percent) ? item.tva_percent : 20,
    material_cost: perUnit(item.materials_cost),
    labor_minutes: null,
    hourly_cost: null,
    price_source: null,
    price_observed_on: null,
    laborCostPerUnitHint: perUnit(item.labor_cost),
  };
}

export function libraryErrorMessage(code: string | undefined): string {
  switch (code) {
    case '42501': return 'La bibliothèque d’ouvrages n’est pas ouverte pour cette entreprise, ou vous n’en êtes pas administrateur.';
    case '23505': return 'Un ouvrage actif porte déjà ce nom.';
    case '40001': return 'Cet ouvrage a été modifié entre-temps. Rechargez la bibliothèque avant de recommencer.';
    case '22023': return 'Certaines valeurs sont invalides. Vérifiez le nom, l’unité, les montants, la TVA et la date.';
    case '54000': return 'La bibliothèque a atteint 1 000 ouvrages actifs. Archivez-en avant d’en ajouter.';
    default: return 'La bibliothèque n’a pas pu être mise à jour. Réessayez.';
  }
}

export class LibraryError extends Error {
  constructor(public readonly code: string | undefined) { super(libraryErrorMessage(code)); }
}

export async function listAssemblies(organizationId: string, query = '', includeArchived = false): Promise<QuoteAssembly[]> {
  const { data, error } = await supabase.rpc('list_quote_assemblies', {
    p_organization_id: organizationId, p_query: query.trim() || null, p_include_archived: includeArchived,
  });
  if (error) throw new LibraryError(error.code);
  return parseAssemblies(data);
}

export async function saveAssembly(
  organizationId: string, draft: QuoteAssemblyDraft, existing?: Pick<QuoteAssembly, 'id' | 'version'>,
): Promise<QuoteAssembly> {
  const { data, error } = await supabase.rpc('save_quote_assembly', {
    p_organization_id: organizationId, p_assembly_id: existing?.id ?? null, p_expected_version: existing?.version ?? null,
    p_name: draft.name, p_description: draft.description, p_unit: draft.unit,
    p_unit_price_ht: draft.unit_price_ht, p_tva_percent: draft.tva_percent,
    p_material_cost: draft.material_cost, p_labor_minutes: draft.labor_minutes, p_hourly_cost: draft.hourly_cost,
    p_price_source: draft.price_source, p_price_observed_on: draft.price_observed_on,
  });
  if (error) throw new LibraryError(error.code);
  return parseAssemblies([data])[0];
}

export async function archiveAssembly(organizationId: string, assembly: Pick<QuoteAssembly, 'id' | 'version'>): Promise<QuoteAssembly> {
  const { data, error } = await supabase.rpc('archive_quote_assembly', {
    p_organization_id: organizationId, p_assembly_id: assembly.id, p_expected_version: assembly.version,
  });
  if (error) throw new LibraryError(error.code);
  return parseAssemblies([data])[0];
}
