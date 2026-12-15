const EPSILON = 1e-9;

type Point = { x: number; y: number };
export type PlanGeometrySource = {
  page: number;
  lot?: string;
  heightMeters?: number;
  pageSize: { width: number; height: number; unit: "pt" | "px" };
  normalizedPoints: Point[];
  scale?: {
    referencePoints: [Point, Point];
    drawingUnits: number;
    realUnits: number;
    unit: "mm" | "cm" | "m";
  };
};

export function verifyPlanGeometry(
  kind: string,
  method: string,
  unit: string,
  claimed: number,
  source: PlanGeometrySource,
): number {
  if (method !== "geometric") return claimed;
  if (
    !source.scale || !validPage(source.pageSize) ||
    !validPoints(source.normalizedPoints) ||
    !validPoints(source.scale.referencePoints)
  ) throw new Error("INVALID_GEOMETRY");
  const referenceLength = distance(
    source.scale.referencePoints[0],
    source.scale.referencePoints[1],
    source.pageSize,
  );
  if (
    !close(referenceLength, source.scale.drawingUnits, 1e-6) ||
    referenceLength <= EPSILON || source.scale.realUnits <= 0
  ) throw new Error("INVALID_CALIBRATION");
  const meters = source.scale.realUnits *
    (source.scale.unit === "mm" ? .001 : source.scale.unit === "cm" ? .01 : 1);
  const ratio = meters / referenceLength;
  let quantity: number;
  if (
    kind === "length" && unit === "m" && source.normalizedPoints.length >= 2
  ) {
    quantity = source.normalizedPoints.slice(1).reduce(
      (sum, point, index) =>
        sum +
        distance(source.normalizedPoints[index], point, source.pageSize) *
          ratio,
      0,
    );
  } else if (
    ((kind === "area" && unit === "m²") ||
      (kind === "volume" && unit === "m³")) &&
    source.normalizedPoints.length >= 3
  ) {
    assertSimple(source.normalizedPoints, source.pageSize);
    const points = source.normalizedPoints.map((point) =>
      pagePoint(point, source.pageSize)
    );
    quantity = Math.abs(points.reduce((sum, point, index) => {
      const next = points[(index + 1) % points.length];
      return sum + point.x * next.y - next.x * point.y;
    }, 0)) * .5 * ratio * ratio;
    if (kind === "volume") {
      const height = source.heightMeters;
      if (
        typeof height !== "number" || !Number.isFinite(height) || height <= 0 ||
        height > 100
      ) throw new Error("INVALID_HEIGHT");
      quantity *= height;
    }
  } else throw new Error("INVALID_GEOMETRY_UNIT");
  if (
    !Number.isFinite(quantity) || quantity <= EPSILON ||
    !close(quantity, claimed, 1e-5)
  ) throw new Error("QUANTITY_MISMATCH");
  return quantity;
}

function validPage(page: { width: number; height: number }) {
  return Number.isFinite(page.width) && Number.isFinite(page.height) &&
    page.width > 0 && page.height > 0;
}
function validPoints(points: Point[]) {
  return Array.isArray(points) && points.length <= 2000 &&
    points.every((point) =>
      Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 &&
      point.x <= 1 && point.y >= 0 && point.y <= 1
    );
}
function pagePoint(point: Point, page: { width: number; height: number }) {
  return { x: point.x * page.width, y: point.y * page.height };
}
function distance(a: Point, b: Point, page: { width: number; height: number }) {
  const left = pagePoint(a, page), right = pagePoint(b, page);
  return Math.hypot(right.x - left.x, right.y - left.y);
}
function close(actual: number, claimed: number, tolerance: number) {
  return Number.isFinite(actual) && Number.isFinite(claimed) &&
    Math.abs(actual - claimed) <=
      Math.max(tolerance, Math.abs(actual) * tolerance);
}
function assertSimple(
  normalized: Point[],
  page: { width: number; height: number },
) {
  const points = normalized.map((point) => pagePoint(point, page));
  if (
    new Set(
      points.map((point) =>
        `${point.x.toPrecision(14)}:${point.y.toPrecision(14)}`
      ),
    ).size !== points.length
  ) throw new Error("REPEATED_POLYGON_POINT");
  for (let first = 0; first < points.length; first += 1) {
    const firstNext = (first + 1) % points.length;
    for (let second = first + 1; second < points.length; second += 1) {
      const secondNext = (second + 1) % points.length;
      const adjacent = first === second || firstNext === second ||
        secondNext === first;
      if (
        !adjacent &&
        intersects(
          points[first],
          points[firstNext],
          points[second],
          points[secondNext],
        )
      ) throw new Error("CROSSED_POLYGON");
    }
  }
}
function intersects(a: Point, b: Point, c: Point, d: Point) {
  const orientation = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return orientation(a, b, c) * orientation(a, b, d) < -EPSILON &&
    orientation(c, d, a) * orientation(c, d, b) < -EPSILON;
}
