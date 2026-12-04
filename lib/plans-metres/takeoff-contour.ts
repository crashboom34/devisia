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
