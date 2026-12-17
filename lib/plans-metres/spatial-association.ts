import type { NormalizedPoint } from './types';

export interface SpatialPageSize { width: number; height: number }
export interface SpatialBounds { x: number; y: number; width: number; height: number }

export interface SpatialScope {
  documentId: string;
  documentVersionId: string;
  page: number;
  building?: string;
  level?: string;
}

export interface SpatialContour {
  id: string;
  vertices: NormalizedPoint[];
  metersPerPoint: number;
  scope: SpatialScope;
}

export interface SpatialDimension {
  id: string;
  valueMeters: number;
  bounds: SpatialBounds;
  scope: SpatialScope;
}

export interface SpatialSegment { start: NormalizedPoint; end: NormalizedPoint }

export interface DeskewEstimate {
  correctionDegrees: number;
  support: number;
  considered: number;
  requiresHumanReview: true;
}

export interface DimensionAssociation {
  status: 'linked' | 'ambiguous' | 'unmatched';
  contourId?: string;
  edgeIndex?: number;
  distancePoints?: number;
  correctionDegrees?: number;
  requiresHumanReview: true;
  reason: string;
}

const degrees = (radians: number) => radians * 180 / Math.PI;
const MAX_EDGE_COMPARISONS = 20_000;
const normalizeAxisAngle = (angle: number) => ((angle + 45) % 90 + 90) % 90 - 45;
const median = (values: number[]) => {
  const sorted = values.toSorted((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const pagePoint = (point: NormalizedPoint, pageSize: SpatialPageSize) => ({
  x: point.x * pageSize.width,
  y: point.y * pageSize.height,
});

/**
 * Estimates only a small, well-supported rotation relative to page axes.
 * It deliberately returns no correction for sparse or mixed orientations.
 */
export function estimateDeskewCorrection(
  segments: SpatialSegment[],
  pageSize: SpatialPageSize,
  maximumDegrees = 12,
): DeskewEstimate | undefined {
  if (!Number.isFinite(pageSize.width) || !Number.isFinite(pageSize.height)
    || pageSize.width <= 0 || pageSize.height <= 0) return undefined;
  const deviations = segments.flatMap(({ start, end }) => {
    const first = pagePoint(start, pageSize), second = pagePoint(end, pageSize);
    const length = Math.hypot(second.x - first.x, second.y - first.y);
    if (length < 12) return [];
    const deviation = normalizeAxisAngle(degrees(Math.atan2(second.y - first.y, second.x - first.x)));
    return Math.abs(deviation) <= maximumDegrees ? [deviation] : [];
  });
  if (deviations.length < 3) return undefined;
  const candidate = median(deviations);
  const supported = deviations.filter((value) => Math.abs(value - candidate) <= 2.5);
  if (supported.length < 3 || supported.length / deviations.length < .6) return undefined;
  const stable = median(supported);
  if (Math.abs(stable) < .15) return {
    correctionDegrees: 0, support: supported.length, considered: deviations.length, requiresHumanReview: true,
  };
  return {
    correctionDegrees: -stable,
    support: supported.length,
    considered: deviations.length,
    requiresHumanReview: true,
  };
}

function sameScope(left: SpatialScope, right: SpatialScope) {
  return left.documentId === right.documentId
    && left.documentVersionId === right.documentVersionId
    && left.page === right.page
    && left.building === right.building
    && left.level === right.level;
}

function rotatePoint(point: { x: number; y: number }, correctionDegrees: number, pageSize: SpatialPageSize) {
  const radians = correctionDegrees * Math.PI / 180;
  const x = point.x - pageSize.width / 2, y = point.y - pageSize.height / 2;
  return {
    x: pageSize.width / 2 + x * Math.cos(radians) - y * Math.sin(radians),
    y: pageSize.height / 2 + x * Math.sin(radians) + y * Math.cos(radians),
  };
}

function distanceToSegment(
  point: { x: number; y: number },
  start: { x: number; y: number },
  end: { x: number; y: number },
) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point.x - start.x, point.y - start.y);
  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

/**
 * Creates a review proposal only. It never mutates a contour, dimension or
 * takeoff quantity, and refuses equal candidates rather than choosing by order.
 */
export function associateDimensionToContour(
  dimension: SpatialDimension,
  contours: SpatialContour[],
  pageSize: SpatialPageSize,
): DimensionAssociation {
  const rejected: DimensionAssociation = {
    status: 'unmatched', requiresHumanReview: true,
    reason: 'Aucun bord unique, proche et métriquement compatible.',
  };
  if (!Number.isFinite(dimension.valueMeters) || dimension.valueMeters <= 0
    || !Number.isFinite(pageSize.width) || !Number.isFinite(pageSize.height)
    || pageSize.width <= 0 || pageSize.height <= 0) return rejected;
  const scopedContours = contours.filter((contour) => sameScope(dimension.scope, contour.scope));
  const edgeCount = scopedContours.reduce((total, contour) => total + contour.vertices.length, 0);
  if (edgeCount > MAX_EDGE_COMPARISONS) return {
    status: 'unmatched', requiresHumanReview: true,
    reason: `Budget de ${MAX_EDGE_COMPARISONS} segments dépassé ; rapprochement spatial refusé.`,
  };
  const center = {
    x: (dimension.bounds.x + dimension.bounds.width / 2) * pageSize.width,
    y: (dimension.bounds.y + dimension.bounds.height / 2) * pageSize.height,
  };
  const textOrientation = dimension.bounds.width >= dimension.bounds.height * 1.4
    ? 'horizontal' : dimension.bounds.height >= dimension.bounds.width * 1.4 ? 'vertical' : 'unknown';
  const maximumDistance = Math.max(24, Math.min(pageSize.width, pageSize.height) * .075);
  const candidates: Array<{
    contourId: string; edgeIndex: number; distance: number; score: number; correctionDegrees: number;
  }> = [];

  for (const contour of scopedContours) {
    if (contour.vertices.length < 3
      || !Number.isFinite(contour.metersPerPoint) || contour.metersPerPoint <= 0) continue;
    const segments = contour.vertices.map((start, index) => ({
      start,
      end: contour.vertices[(index + 1) % contour.vertices.length],
    }));
    const correctionDegrees = estimateDeskewCorrection(segments, pageSize)?.correctionDegrees ?? 0;
    const correctedCenter = rotatePoint(center, correctionDegrees, pageSize);
    for (let edgeIndex = 0; edgeIndex < segments.length; edgeIndex += 1) {
      const segment = segments[edgeIndex];
      const originalStart = pagePoint(segment.start, pageSize), originalEnd = pagePoint(segment.end, pageSize);
      const lengthPoints = Math.hypot(originalEnd.x - originalStart.x, originalEnd.y - originalStart.y);
      const lengthMeters = lengthPoints * contour.metersPerPoint;
      const toleranceMeters = Math.max(.03, dimension.valueMeters * .025);
      if (Math.abs(lengthMeters - dimension.valueMeters) > toleranceMeters) continue;
      const start = rotatePoint(originalStart, correctionDegrees, pageSize);
      const end = rotatePoint(originalEnd, correctionDegrees, pageSize);
      const horizontal = Math.abs(end.x - start.x) >= Math.abs(end.y - start.y);
      if ((textOrientation === 'horizontal' && !horizontal) || (textOrientation === 'vertical' && horizontal)) continue;
      const distance = distanceToSegment(correctedCenter, start, end);
      if (distance > maximumDistance) continue;
      const midpointDistance = Math.hypot(
        correctedCenter.x - (start.x + end.x) / 2,
        correctedCenter.y - (start.y + end.y) / 2,
      );
      candidates.push({
        contourId: contour.id,
        edgeIndex,
        distance,
        score: distance + midpointDistance * .08,
        correctionDegrees,
      });
    }
  }
  candidates.sort((left, right) => left.score - right.score
    || left.contourId.localeCompare(right.contourId) || left.edgeIndex - right.edgeIndex);
  const best = candidates[0], second = candidates[1];
  if (!best) return rejected;
  if (second && Math.abs(second.score - best.score) <= Math.max(4, best.score * .15)) return {
    status: 'ambiguous', requiresHumanReview: true,
    reason: 'Plusieurs bords équivalents restent possibles.',
  };
  return {
    status: 'linked', contourId: best.contourId, edgeIndex: best.edgeIndex,
    distancePoints: Number(best.distance.toFixed(3)), correctionDegrees: Number(best.correctionDegrees.toFixed(3)),
    requiresHumanReview: true,
    reason: 'Bord unique, proche et compatible avec la valeur inscrite ; validation humaine requise.',
  };
}
