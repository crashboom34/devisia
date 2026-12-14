import type { Dossier, Opening } from './dossier';

export type Point = readonly [number, number, number];
export type Project = (x: number, y: number, z: number) => [number, number];

export function camera(d: Dossier, view: 'exterior' | 'interior'): Project {
  // Vertical lines stay vertical. Horizontal field depends on the distance to
  // the camera. The two views see opposite sides of the very same south wall.
  if (view === 'interior') {
    const eye = d.depth - 0.26;
    return (x, y, z) => [540 + (d.width * 0.5 - x) * 635 / (eye - z), 316 + (1.48 - y) * 635 / (eye - z)];
  }
  const eyeX = d.width + 4.65;
  const eyeZ = -15.5;
  const axis = Math.atan2(eyeX - d.width / 2, 1.8 - eyeZ);
  const c = Math.cos(axis), s = Math.sin(axis);
  return (x, y, z) => {
    const u = x - eyeX, w = z - eyeZ, scale = 1340 / (w * c - u * s);
    return [565 + (u * c + w * s) * scale, 238 + (3.15 - y) * scale];
  };
}

export const panel = (x: number, y: number, z: number, width: number, height: number): Point[] =>
  [[x, y, z], [x + width, y, z], [x + width, y + height, z], [x, y + height, z]];
export const side = (x: number, y: number, z: number, depth: number, height: number): Point[] =>
  [[x, y, z], [x, y, z + depth], [x, y + height, z + depth], [x, y + height, z]];
export const deck = (x: number, y: number, z: number, width: number, depth: number): Point[] =>
  [[x, y, z], [x + width, y, z], [x + width, y, z + depth], [x, y, z + depth]];
export const aperture = (opening: Opening): Point[] =>
  panel(opening.x, opening.sill, 0, opening.width, opening.height);
export const points = (project: Project, corners: readonly Point[]) =>
  corners.map(p => project(...p).map(value => value.toFixed(2)).join(',')).join(' ');
