import { reconstructBim } from '@/lib/bim/geometry';
import { maisonInput } from '@/lib/bim/maison';
import type { BimWorkspace } from '@/lib/bim/workspace';
import type { TceCode, TceLine, TceSource } from './types';

export const lots: Record<TceCode, { title: string; label: string; pack: string; origin: string }> = {
  'GO-01': { title: 'Gros œuvre', label: 'Film sous dalle', pack: 'rouleau', origin: 'Dalle basse · emprise du plan' },
  'DB-01': { title: 'Doublage', label: 'Plaques sur mur sud', pack: 'plaque', origin: 'Mur sud · hors baies et porte' },
  'PE-01': { title: 'Peinture', label: 'Façades, deux couches', pack: 'pot', origin: 'Quatre faces · hors baies et porte' },
  'EL-01': { title: 'Électricité', label: 'Appareillages', pack: 'boîte', origin: 'Comptage manuel · dossier synthétique' },
};

/** Demonstration data, expressed in euros HT per complete pack and per hour. Never a tariff. */
export function costDefaults(): TceLine[] {
  return [
    { code: 'GO-01', manualQuantity: null, manualReason: '', wastePercent: 5, wasteReason: 'Recouvrement des lés',
      packSize: 25, packCostCents: 3840, unitsPerHour: 24, hourlyCostCents: 4200 },
    { code: 'DB-01', manualQuantity: null, manualReason: '', wastePercent: 8, wasteReason: 'Découpes autour des baies',
      packSize: 3, packCostCents: 2490, unitsPerHour: 2, hourlyCostCents: 4200 },
    { code: 'PE-01', manualQuantity: null, manualReason: '', wastePercent: 5, wasteReason: 'Raccords et reprises',
      packSize: 25, packCostCents: 6250, unitsPerHour: 5, hourlyCostCents: 4000 },
    { code: 'EL-01', manualQuantity: 21, manualReason: 'Relevé de 21 points sur la fiche de visite', wastePercent: 0,
      wasteReason: '', packSize: 10, packCostCents: 4800, unitsPerHour: 4, hourlyCostCents: 4600 },
  ];
}

const area = (m2: number) => Math.round(m2 * 10000) / 10000;

function measured(bim: BimWorkspace) {
  if (bim.latest === null || bim.revision !== 1 || bim.workspaceRevision < 2) return null;
  try {
    const built = reconstructBim(maisonInput(bim.sources, bim.revision, bim.latest));
    return built.ok && built.model.sources.every(x => x.scale && x.control) ? built.model : null;
  } catch {
    return null;
  }
}

export function openingSchedule(bim: BimWorkspace) {
  const model = measured(bim);
  return model?.openings.map(o => ({
    id: o.id, offset: o.offsetM, sill: o.sillM, width: o.widthM, height: o.heightM, areaM2: area(o.areaM2),
  })) ?? null;
}

/** One measured plane per task. The two paint coats belong to the rate and pack coverage. */
export function sourceSchedule(bim: BimWorkspace): TceSource[] | null {
  const model = measured(bim);
  if (!model) return null;
  const slab = model.plates.find(x => x.id === 'dalle' && x.kind === 'slab');
  const south = model.walls.find(x => x.id === 'sud');
  const doorsAndWindows = model.openings.filter(x => x.wallId === 'sud');
  if (!slab || !south || model.walls.length !== 4 || doorsAndWindows.length !== 3 ||
      doorsAndWindows.length !== model.openings.length) return null;
  const deductions = area(doorsAndWindows.reduce((sum, o) => sum + o.areaM2, 0));
  const gross = area(model.walls.reduce((sum, wall) => sum + wall.grossAreaM2, 0));
  const base = { unit: 'm²' as const, fingerprint: bim.fingerprint, revision: bim.workspaceRevision, scaleVerified: true };
  const openings = doorsAndWindows.map(o => o.measurementId);
  return [
    { ...base, code: 'GO-01', gross: area(slab.projectedAreaM2), deductions: 0, measurementIds: [slab.measurementId] },
    { ...base, code: 'DB-01', gross: area(south.grossAreaM2), deductions, measurementIds: [south.measurementId, ...openings] },
    { ...base, code: 'PE-01', gross, deductions, measurementIds: [...model.walls.map(w => w.measurementId), ...openings] },
  ];
}
