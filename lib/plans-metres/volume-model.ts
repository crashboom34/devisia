export interface PlanVolumePoint {
  x: number;
  y: number;
}

export interface PlanVolumeRoomInput {
  id: string;
  measurementId: string;
  volumeMeasurementId?: string;
  label: string;
  level: string;
  levelElevationMeters: number;
  heightMeters: number;
  areaSquareMeters: number;
  volumeCubicMeters?: number;
  /** Contour validé, exprimé en mètres dans le même repère que toutes les autres pièces. */
  footprintMeters: PlanVolumePoint[];
  sourceLabel: string;
}

export interface PlanVolumeRoom extends PlanVolumeRoomInput {
  calculatedAreaSquareMeters: number;
  calculatedVolumeCubicMeters: number;
}

export interface RejectedPlanVolumeRoom {
  id: string;
  label: string;
  reason: 'duplicate_id' | 'duplicate_measurement' | 'invalid_metadata' | 'invalid_geometry' |
    'area_mismatch' | 'volume_mismatch' | 'level_elevation_mismatch';
  message: string;
}

export interface PlanVolumeScene {
  rooms: PlanVolumeRoom[];
  levels: Array<{ id: string; elevationMeters: number }>;
  rejected: RejectedPlanVolumeRoom[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

const EPSILON = 1e-8;
const round = (value: number, precision = 4) => Number(value.toFixed(precision));
const finite = (value: number) => Number.isFinite(value);

export function polygonArea(points: readonly PlanVolumePoint[]): number {
  if (points.length < 3) return 0;
  return Math.abs(points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length];
    return sum + point.x * next.y - next.x * point.y;
  }, 0)) / 2;
}

function orientation(a: PlanVolumePoint, b: PlanVolumePoint, c: PlanVolumePoint) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function onSegment(a: PlanVolumePoint, b: PlanVolumePoint, point: PlanVolumePoint) {
  return Math.abs(orientation(a, b, point)) <= EPSILON &&
    point.x >= Math.min(a.x, b.x) - EPSILON && point.x <= Math.max(a.x, b.x) + EPSILON &&
    point.y >= Math.min(a.y, b.y) - EPSILON && point.y <= Math.max(a.y, b.y) + EPSILON;
}

function segmentsIntersect(a: PlanVolumePoint, b: PlanVolumePoint, c: PlanVolumePoint, d: PlanVolumePoint) {
  const abC = orientation(a, b, c);
  const abD = orientation(a, b, d);
  const cdA = orientation(c, d, a);
  const cdB = orientation(c, d, b);
  if (((abC > EPSILON && abD < -EPSILON) || (abC < -EPSILON && abD > EPSILON)) &&
      ((cdA > EPSILON && cdB < -EPSILON) || (cdA < -EPSILON && cdB > EPSILON))) return true;
  return (Math.abs(abC) <= EPSILON && onSegment(a, b, c)) ||
    (Math.abs(abD) <= EPSILON && onSegment(a, b, d)) ||
    (Math.abs(cdA) <= EPSILON && onSegment(c, d, a)) ||
    (Math.abs(cdB) <= EPSILON && onSegment(c, d, b));
}

function isSimplePolygon(points: readonly PlanVolumePoint[]) {
  if (points.length < 3 || points.length > 256 || points.some(({ x, y }) => !finite(x) || !finite(y))) return false;
  for (let index = 0; index < points.length; index += 1) {
    const next = (index + 1) % points.length;
    if (Math.hypot(points[index].x - points[next].x, points[index].y - points[next].y) <= EPSILON) return false;
    for (let other = index + 1; other < points.length; other += 1) {
      const otherNext = (other + 1) % points.length;
      if (index === other || next === other || index === otherNext) continue;
      if (index === 0 && otherNext === 0) continue;
      if (segmentsIntersect(points[index], points[next], points[other], points[otherNext])) return false;
    }
  }
  return polygonArea(points) > EPSILON;
}

function closeEnough(actual: number, expected: number, absoluteTolerance: number) {
  return Math.abs(actual - expected) <= Math.max(absoluteTolerance, Math.abs(expected) * .001);
}

function rejection(input: PlanVolumeRoomInput, reason: RejectedPlanVolumeRoom['reason'], message: string): RejectedPlanVolumeRoom {
  return { id: input.id, label: input.label || 'Pièce sans libellé', reason, message };
}

/**
 * Construit uniquement une scène issue de données métriques explicites et cohérentes.
 * Les entrées rejetées restent consultables dans `rejected`; aucune coordonnée n'est estimée.
 */
export function buildPlanVolumeScene(inputs: readonly PlanVolumeRoomInput[]): PlanVolumeScene {
  const rooms: PlanVolumeRoom[] = [];
  const rejected: RejectedPlanVolumeRoom[] = [];
  const ids = new Set<string>();
  const measurementIds = new Set<string>();
  const levelElevations = new Map<string, number>();

  for (const input of inputs) {
    if (ids.has(input.id)) {
      rejected.push(rejection(input, 'duplicate_id', 'Identifiant de pièce déjà utilisé.'));
      continue;
    }
    ids.add(input.id);
    if (measurementIds.has(input.measurementId)) {
      rejected.push(rejection(input, 'duplicate_measurement', 'La mesure de surface est déjà reliée à une autre pièce.'));
      continue;
    }
    measurementIds.add(input.measurementId);
    if (![input.id, input.measurementId, input.label, input.level, input.sourceLabel].every((value) => value.trim()) ||
      ![input.levelElevationMeters, input.heightMeters, input.areaSquareMeters].every(finite) ||
      input.heightMeters <= 0 || input.areaSquareMeters <= 0 || input.heightMeters > 20 ||
      (input.volumeCubicMeters !== undefined && (!finite(input.volumeCubicMeters) || input.volumeCubicMeters <= 0))) {
      rejected.push(rejection(input, 'invalid_metadata', 'Niveau, hauteur, surface et provenance doivent être explicites et valides.'));
      continue;
    }
    const knownElevation = levelElevations.get(input.level);
    if (knownElevation !== undefined && !closeEnough(input.levelElevationMeters, knownElevation, .001)) {
      rejected.push(rejection(input, 'level_elevation_mismatch', 'Un même niveau ne peut pas avoir plusieurs altitudes.'));
      continue;
    }
    if (!isSimplePolygon(input.footprintMeters)) {
      rejected.push(rejection(input, 'invalid_geometry', 'Le contour métrique est absent, ouvert, dégénéré ou auto-intersecté.'));
      continue;
    }
    const calculatedAreaSquareMeters = polygonArea(input.footprintMeters);
    if (!closeEnough(calculatedAreaSquareMeters, input.areaSquareMeters, .01)) {
      rejected.push(rejection(input, 'area_mismatch', 'La surface annoncée ne correspond pas au contour métrique validé.'));
      continue;
    }
    const calculatedVolumeCubicMeters = calculatedAreaSquareMeters * input.heightMeters;
    if (input.volumeCubicMeters !== undefined && !closeEnough(calculatedVolumeCubicMeters, input.volumeCubicMeters, .01)) {
      rejected.push(rejection(input, 'volume_mismatch', 'Le volume annoncé ne correspond pas à la surface multipliée par la hauteur.'));
      continue;
    }
    levelElevations.set(input.level, input.levelElevationMeters);
    rooms.push({
      ...input,
      footprintMeters: input.footprintMeters.map((point) => ({ ...point })),
      calculatedAreaSquareMeters: round(calculatedAreaSquareMeters),
      calculatedVolumeCubicMeters: round(calculatedVolumeCubicMeters),
    });
  }

  const allPoints = rooms.flatMap(({ footprintMeters }) => footprintMeters);
  const bounds = allPoints.length ? {
    minX: Math.min(...allPoints.map(({ x }) => x)), minY: Math.min(...allPoints.map(({ y }) => y)),
    maxX: Math.max(...allPoints.map(({ x }) => x)), maxY: Math.max(...allPoints.map(({ y }) => y)),
  } : null;
  const levels = Array.from(levelElevations, ([id, elevationMeters]) => ({ id, elevationMeters }))
    .sort((a, b) => a.elevationMeters - b.elevationMeters || a.id.localeCompare(b.id, 'fr'));
  return { rooms, levels, rejected, bounds };
}
