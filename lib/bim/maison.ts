import { calculateArea, type PageCalibration } from '../plans-metres/geometry';
import { syntheticSheets } from '../vision/workspace';
import { makeReferencePdf } from '../vision/reference-pdf';
import { demo } from '../../prototype/vision/dossier';
import type { BimInput, BimSource, Point2 } from './types';

export type SheetBinding = {
  role: 'plan' | 'facade';
  name: string;
  page: number;
  versionId: string;
  version: number;
  sha256Hex: string;
};

export const controlLimit = { expectedMm: 6400, toleranceMm: 10 } as const;

export function parseControl(value: string) {
  const match = /^(\d{1,3})(?:[,.](\d{1,3}))?$/.exec(value.trim());
  if (!match) return null;
  const mm = Number(match[1]) * 1000 + Number((match[2] ?? '').padEnd(3, '0'));
  return mm > 0 ? mm : null;
}

export function acceptsControl(mm: unknown): mm is number {
  return typeof mm === 'number' && Number.isSafeInteger(mm) &&
    Math.abs(mm - controlLimit.expectedMm) <= controlLimit.toleranceMm;
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
export function isBinding(value: unknown): value is SheetBinding {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<SheetBinding>;
  return (v.role === 'plan' || v.role === 'facade') &&
    v.sha256Hex === syntheticSheets[v.role] && v.page === 1 &&
    typeof v.versionId === 'string' && uuid.test(v.versionId) &&
    typeof v.version === 'number' && Number.isSafeInteger(v.version) && v.version > 0 &&
    typeof v.name === 'string' && v.name.length <= 180 && !!v.name.trim() &&
    !/[/\\]/.test(v.name) && !Array.from(v.name).some(c => c.charCodeAt(0) < 32);
}

/** Verify the exact synthetic bytes before opening a page or reconstructing a model. */
export async function referenceBytes(sheet: SheetBinding) {
  if (!isBinding(sheet)) throw new Error('Unrecognized reference.');
  const bytes = makeReferencePdf(sheet.role);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hash = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
  if (hash !== sheet.sha256Hex) throw new Error('Digest mismatch.');
  return bytes;
}

const point = (x: number, y: number) => ({ x, y });
const sheetSize = { width: 842, height: 595 };
const normalized = ({ x, y }: Point2) => ({ x: x / sheetSize.width, y: (sheetSize.height - y) / sheetSize.height });

/** Measured PDF segments in the two sealed test sheets. The second span checks
 * the first independently. Revising the check never changes the scale. */
function measuredSheet(binding: SheetBinding, mm: number): BimSource {
  const isPlan = binding.role === 'plan';
  const low = isPlan ? 121.5 : 207.3;
  const origin = point(124, low);
  return {
    id: binding.role, page: binding.page, digest: binding.sha256Hex,
    versionId: binding.versionId, label: binding.name + ' · v' + binding.version,
    unit: 'pdf-pt', anchor: origin, originM: point(0, 0), rotationDeg: 0,
    scale: { a: origin, b: point(718, low), metres: 10.8 },
    control: { a: origin, b: point(124, isPlan ? 473.5 : 387.7),
      metres: isPlan ? mm / 1000 : 3.28, toleranceM: .01 },
  };
}

/** The PDF contains an outline, clear height, top height and facade dimensions.
 * Nominal thicknesses are explicit assumptions, never inferred measurements. */
export const studyAssumptions = { wall: .20, slab: .18, roof: .16 } as const;

export function maisonInput(sheets: SheetBinding[], revision: number, controlMm: number): BimInput {
  if (!Number.isSafeInteger(revision) || revision < 1 || !acceptsControl(controlMm))
    throw new Error('Contrôle indépendant absent ou contradictoire.');
  if (!Array.isArray(sheets) || sheets.length !== 2 || !sheets.every(isBinding) ||
      sheets[0].role === sheets[1].role || sheets[0].versionId === sheets[1].versionId)
    throw new Error('Pièces de référence incompatibles.');
  const plan = measuredSheet(sheets.find(s => s.role === 'plan')!, controlMm);
  const facade = measuredSheet(sheets.find(s => s.role === 'facade')!, controlMm);
  const vertices = [point(124, 121.5), point(718, 121.5), point(718, 473.5), point(124, 473.5)];
  const contour = [...vertices, vertices[0]];
  const calibration: PageCalibration = {
    page: plan.page, pageSize: sheetSize, points: [normalized(vertices[0]), normalized(vertices[1])],
    unit: 'm', knownDistance: plan.scale!.metres,
  };
  const measuredAreaM2 = calculateArea(vertices.map(normalized), calibration);
  const element = (id: string, label: string, from = plan) => ({
    id, label, levelId: 'rdc', sourceId: from.id, measurementId: from.versionId + '/' + id,
  });
  const sides = ['sud', 'est', 'nord', 'ouest'];
  return {
    revision, sources: [plan, facade],
    levels: [{ id: 'rdc', elevationM: 0, heightM: demo.ceiling, label: 'Rez-de-chaussée' }],
    rooms: [{ ...element('sejour', 'Séjour · enveloppe'), contour, measuredAreaM2,
      measuredVolumeM3: measuredAreaM2 * demo.ceiling }],
    walls: sides.map((id, i) => ({
      ...element(id, 'Mur ' + id), kind: 'wall', thicknessM: studyAssumptions.wall,
      a: contour[i], b: contour[i + 1],
    })),
    openings: demo.openings.map(o => ({
      ...element(o.ref, (o.ref === 'P01' ? 'Porte ' : 'Baie ') + o.ref, facade),
      kind: o.ref === 'P01' ? 'door' : 'window', wallId: 'sud', offsetM: o.x,
      widthM: o.width, heightM: o.height, sillM: o.sill,
    })),
    plates: [
      { ...element('dalle', 'Dalle basse'), kind: 'slab', contour, zM: 0,
        thicknessM: studyAssumptions.slab, slope: point(0, 0) },
      { ...element('toit', 'Toit-terrasse'), kind: 'roof', contour, zM: demo.top,
        thicknessM: studyAssumptions.roof, slope: point(0, 0) },
    ],
  };
}
