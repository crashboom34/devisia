import type { MeasurementKind, NormalizedPoint } from './types';

export interface PageCalibration {
  page: number;
  points: [NormalizedPoint, NormalizedPoint];
  knownDistance: number;
  unit: 'm';
  pageSize: {
    width: number;
    height: number;
  };
}

const EPSILON = 1e-9;

function assertPageSize(pageSize: PageCalibration['pageSize']) {
  if (!Number.isFinite(pageSize.width) || !Number.isFinite(pageSize.height)
    || pageSize.width <= 0 || pageSize.height <= 0) {
    throw new Error('Les dimensions de la page sont invalides.');
  }
}

function assertPoints(points: NormalizedPoint[]) {
  if (points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y)
    || point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1)) {
    throw new Error('Les coordonnées de la mesure sont invalides.');
  }
}

function pagePoint(point: NormalizedPoint, pageSize: PageCalibration['pageSize']) {
  return { x: point.x * pageSize.width, y: point.y * pageSize.height };
}

function pageDistance(
  left: NormalizedPoint,
  right: NormalizedPoint,
  pageSize: PageCalibration['pageSize'],
) {
  const first = pagePoint(left, pageSize);
  const second = pagePoint(right, pageSize);
  return Math.hypot(second.x - first.x, second.y - first.y);
}

export function clampPoint(point: NormalizedPoint): NormalizedPoint {
  return {
    x: Math.min(1, Math.max(0, point.x)),
    y: Math.min(1, Math.max(0, point.y)),
  };
}

export function metersPerNormalizedUnit(calibration: PageCalibration): number {
  assertPageSize(calibration.pageSize);
  assertPoints(calibration.points);
  const referenceLength = pageDistance(calibration.points[0], calibration.points[1], calibration.pageSize);
  if (!Number.isFinite(calibration.knownDistance) || calibration.knownDistance <= 0 || referenceLength <= EPSILON) {
    throw new Error('La calibration doit relier deux points distincts à une distance positive.');
  }
  return calibration.knownDistance / referenceLength;
}

export function calculateLength(points: NormalizedPoint[], calibration: PageCalibration): number {
  if (points.length < 2) throw new Error('Une longueur nécessite au moins deux points.');
  const scale = metersPerNormalizedUnit(calibration);
  assertPoints(points);
  return points.slice(1).reduce(
    (total, point, index) => total + pageDistance(points[index], point, calibration.pageSize) * scale,
    0,
  );
}

export function calculateArea(points: NormalizedPoint[], calibration: PageCalibration): number {
  if (points.length < 3) throw new Error('Une surface nécessite au moins trois points.');
  assertPoints(points);
  assertSimplePolygon(points, calibration.pageSize);
  const pagePoints = points.map((point) => pagePoint(point, calibration.pageSize));
  const twicePageArea = pagePoints.reduce((sum, point, index) => {
    const next = pagePoints[(index + 1) % pagePoints.length];
    return sum + point.x * next.y - next.x * point.y;
  }, 0);
  const scale = metersPerNormalizedUnit(calibration);
  const area = Math.abs(twicePageArea) * 0.5 * scale * scale;
  if (!Number.isFinite(area) || area <= EPSILON) throw new Error('La surface tracée est dégénérée.');
  return area;
}

export function calculateQuantity(
  kind: MeasurementKind,
  points: NormalizedPoint[],
  calibration?: PageCalibration,
): number {
  if (kind === 'count') return points.length;
  if (kind === 'volume') throw new Error('Un volume nécessite une surface source et une hauteur vérifiable.');
  if (!calibration) throw new Error("Calibrez d'abord cette page à partir d'une cote connue.");
  return kind === 'length'
    ? calculateLength(points, calibration)
    : calculateArea(points, calibration);
}

function assertSimplePolygon(points: NormalizedPoint[], pageSize: PageCalibration['pageSize']) {
  const pagePoints = points.map((point) => pagePoint(point, pageSize));
  const unique = new Set(pagePoints.map((point) => `${point.x.toPrecision(14)}:${point.y.toPrecision(14)}`));
  if (unique.size !== pagePoints.length) throw new Error('La surface contient des points répétés.');

  for (let first = 0; first < pagePoints.length; first += 1) {
    const firstNext = (first + 1) % pagePoints.length;
    for (let second = first + 1; second < pagePoints.length; second += 1) {
      const secondNext = (second + 1) % pagePoints.length;
      const adjacent = first === second || firstNext === second || secondNext === first;
      if (!adjacent && segmentsIntersect(
        pagePoints[first], pagePoints[firstNext], pagePoints[second], pagePoints[secondNext],
      )) throw new Error('La surface tracée se croise. Corrigez son contour.');
    }
  }
}

function segmentsIntersect(
  a: NormalizedPoint,
  b: NormalizedPoint,
  c: NormalizedPoint,
  d: NormalizedPoint,
) {
  const orientation = (p: NormalizedPoint, q: NormalizedPoint, r: NormalizedPoint) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const first = orientation(a, b, c);
  const second = orientation(a, b, d);
  const third = orientation(c, d, a);
  const fourth = orientation(c, d, b);
  return first * second < -EPSILON && third * fourth < -EPSILON;
}

export function requiredPointCount(kind: MeasurementKind) {
  if (kind === 'length') return 2;
  if (kind === 'area') return 3;
  if (kind === 'volume') return 3;
  return 1;
}
