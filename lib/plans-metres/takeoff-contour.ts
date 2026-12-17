import type { NormalizedPoint } from './types';

const tolerance = 1e-10;

function orientation(a: NormalizedPoint, b: NormalizedPoint, c: NormalizedPoint) {
  const determinant = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return Math.abs(determinant) <= tolerance ? 0 : Math.sign(determinant);
}

function onSegment(a: NormalizedPoint, b: NormalizedPoint, p: NormalizedPoint) {
  return orientation(a, b, p) === 0
    && p.x >= Math.min(a.x, b.x) - tolerance && p.x <= Math.max(a.x, b.x) + tolerance
    && p.y >= Math.min(a.y, b.y) - tolerance && p.y <= Math.max(a.y, b.y) + tolerance;
}

function intersects(a: NormalizedPoint, b: NormalizedPoint, c: NormalizedPoint, d: NormalizedPoint) {
  return (orientation(a, b, c) * orientation(a, b, d) < 0
    && orientation(c, d, a) * orientation(c, d, b) < 0)
    || onSegment(a, b, c) || onSegment(a, b, d) || onSegment(c, d, a) || onSegment(c, d, b);
}

export function isSimpleContour(points: NormalizedPoint[]) {
  if (points.length < 3 || points.length > 256 || points.some(({ x, y }) =>
    !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1)) return false;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const next = (i + 1) % points.length;
    const b = points[next];
    const c = points[(next + 1) % points.length];
    if (Math.hypot(b.x - a.x, b.y - a.y) <= tolerance
      || onSegment(a, b, c) || onSegment(b, c, a)) return false;
    for (let j = i + 2; j < points.length; j += 1) {
      if (i === 0 && j === points.length - 1) continue;
      if (intersects(a, b, points[j], points[(j + 1) % points.length])) return false;
    }
  }
  return true;
}

export function pointInContour(point: NormalizedPoint, contour: NormalizedPoint[]) {
  let inside = false;
  for (let i = 0; i < contour.length; i += 1) {
    const a = contour[i], b = contour[(i + 1) % contour.length];
    if (onSegment(a, b, point)) return false;
    if ((a.y > point.y) !== (b.y > point.y)
      && point.x < a.x + (b.x - a.x) * (point.y - a.y) / (b.y - a.y)) inside = !inside;
  }
  return inside;
}

// Equal rings can be stroked and filled separately. The starting vertex and winding may differ.
export function contourKey(contour: NormalizedPoint[]) {
  const vertices = contour.map(({ x, y }) => `${x.toFixed(7)}:${y.toFixed(7)}`);
  const first = vertices.indexOf(vertices.reduce((a, b) => a < b ? a : b));
  const ordered = [...vertices.slice(first), ...vertices.slice(0, first)];
  const forward = ordered.join('|');
  const reverse = [ordered[0], ...ordered.slice(1).reverse()].join('|');
  return forward < reverse ? forward : reverse;
}

export interface ContourCandidate {
  bounds: { x: number; y: number; width: number; height: number };
  closed: boolean;
  vertices: NormalizedPoint[];
}

export interface ContourSelection<T extends ContourCandidate> {
  paths: T[];
  candidatePaths: number;
  duplicatePaths: number;
  filteredPaths: number;
  truncatedPaths: number;
  partialPaths: number;
}

/**
 * Keeps useful geometry in a bounded, order-independent-enough working set.
 * Labelled contours have priority; unlabelled symbols and hatches are limited
 * by shape and page zone instead of making the whole page fail.
 */
export function createProgressiveContourSelector<T extends ContourCandidate>(
  focusPoints: NormalizedPoint[],
  maxPaths = 4_096,
) {
  const entries: Array<{ path: T; focused: boolean; key: string }> = [];
  const retainedKeys = new Set<string>();
  const shapeCounts = new Map<string, number>();
  const zoneCounts = new Map<string, number>();
  const zoneQuota = Math.max(8, Math.floor(maxPaths / 64));
  let candidatePaths = 0;
  let duplicatePaths = 0;
  let filteredPaths = 0;
  let truncatedPaths = 0;

  function add(path: T) {
    candidatePaths += 1;
    if (!path.closed || !isSimpleContour(path.vertices)) {
      filteredPaths += 1;
      return;
    }
    const key = contourKey(path.vertices);
    if (retainedKeys.has(key)) {
      duplicatePaths += 1;
      return;
    }
    const focused = focusPoints.some((point) => pointInContour(point, path.vertices));
    const area = path.bounds.width * path.bounds.height;
    if (!focused && (path.bounds.width <= .0015 || path.bounds.height <= .0015 || area <= 2.25e-6)) {
      filteredPaths += 1;
      return;
    }
    const shape = `${path.vertices.length}:${path.bounds.width.toFixed(3)}:${path.bounds.height.toFixed(3)}`;
    const centerX = path.bounds.x + path.bounds.width / 2;
    const centerY = path.bounds.y + path.bounds.height / 2;
    const zone = `${Math.min(7, Math.max(0, Math.floor(centerX * 8)))}:${Math.min(7, Math.max(0, Math.floor(centerY * 8)))}`;
    if (!focused && ((shapeCounts.get(shape) ?? 0) >= 48 || (zoneCounts.get(zone) ?? 0) >= zoneQuota)) {
      filteredPaths += 1;
      return;
    }
    if (entries.length >= maxPaths) {
      if (!focused) {
        truncatedPaths += 1;
        return;
      }
      const replaceIndex = entries.findIndex((entry) => !entry.focused);
      if (replaceIndex < 0) {
        truncatedPaths += 1;
        return;
      }
      const [removed] = entries.splice(replaceIndex, 1);
      retainedKeys.delete(removed.key);
      truncatedPaths += 1;
    }
    entries.push({ path, focused, key });
    retainedKeys.add(key);
    shapeCounts.set(shape, (shapeCounts.get(shape) ?? 0) + 1);
    zoneCounts.set(zone, (zoneCounts.get(zone) ?? 0) + 1);
  }

  function finish(): ContourSelection<T> {
    return {
      paths: entries.map((entry) => entry.path),
      candidatePaths,
      duplicatePaths,
      filteredPaths,
      truncatedPaths,
      partialPaths: filteredPaths + truncatedPaths,
    };
  }

  return { add, finish };
}
