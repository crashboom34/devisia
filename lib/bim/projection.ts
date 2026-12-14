import type { BimModel, ModelWall, Point2, Point3 } from './types';

export interface Camera {
  point: (p: Point3) => Point2;
  depth: (p: Point3) => number;
  scale: number;
  northDeg: number;
}

export const raised = (p: Point3, dz: number) => ({ ...p, z: p.z + dz });

/** Orthographic projection in a right-handed frame. Only the viewpoint changes. */
export function camera(model: BimModel, yaw: number, overhead: boolean): Camera {
  const phi = (overhead ? 0 : yaw) * Math.PI / 180;
  const pitch = (overhead ? 90 : 29) * Math.PI / 180;
  const cs = Math.cos(phi), sn = Math.sin(phi);
  const x = (p: Point3) => p.x * cs + p.y * sn;
  const depth = (p: Point3) => -p.x * sn + p.y * cs;
  const y = (p: Point3) => -depth(p) * Math.sin(pitch) - p.z * Math.cos(pitch);
  const points = [
    ...model.plates.flatMap(p => [...p.top, ...p.top.map(v => raised(v, -p.thicknessM))]),
    ...model.walls.flatMap(w => [w.start, w.end, raised(w.start, w.heightM), raised(w.end, w.heightM)]),
    ...model.rooms.flatMap(r => r.footprintMeters.map(v => ({ ...v, z: r.levelElevationMeters }))),
  ];
  if (!points.length || !Number.isFinite(yaw)) throw new Error('Repère géométrique indisponible.');
  const u = points.map(x), v = points.map(y);
  const left = Math.min(...u), top = Math.min(...v);
  const width = Math.max(...u) - left, height = Math.max(...v) - top;
  const scale = Math.min(704 / Math.max(width, .1), 365 / Math.max(height, .1));
  if (!Number.isFinite(scale)) throw new Error('Coordonnées de projection invalides.');
  const point = (p: Point3) => ({
    x: 420 + (x(p) - left - width / 2) * scale,
    y: 242 + (y(p) - top - height / 2) * scale,
  });
  const northDeg = Math.atan2(sn, cs * Math.sin(pitch)) * 180 / Math.PI;
  return { point, depth, scale, northDeg };
}

export function wallCorners(wall: ModelWall, thickness: number) {
  const a = wall.start, b = wall.end;
  const x = (a.y - b.y) * thickness / wall.lengthM;
  const y = (b.x - a.x) * thickness / wall.lengthM;
  return [a, b, { x: b.x + x, y: b.y + y, z: b.z }, { x: a.x + x, y: a.y + y, z: a.z }];
}

export function openingBounds(a: Point3, b: Point3, height: number) {
  return [a, b, raised(b, height), raised(a, height)];
}
