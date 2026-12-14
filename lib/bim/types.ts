import type { PlanVolumePoint, PlanVolumeRoom } from '@/lib/plans-metres/volume-model';

export type Point2 = PlanVolumePoint;
export type Point3 = Point2 & { z: number };
export interface BimSource {
  id: string;
  versionId: string;
  page: number;
  digest: string;
  label: string;
  unit: 'pdf-pt' | 'mm' | 'm';
  /** Paper coordinates. The two independent spans calibrate and check the same sheet. */
  scale: { a: Point2; b: Point2; metres: number } | null;
  control: { a: Point2; b: Point2; metres: number; toleranceM: number } | null;
  /** Local coordinates relative to the sheet anchor rotate counterclockwise, then translate. */
  anchor: Point2;
  originM: Point2;
  rotationDeg: number;
}
export interface BimLevel { id: string; label: string; elevationM: number; heightM: number }
export interface BimElement {
  id: string;
  levelId: string;
  label: string;
  sourceId: string;
  /** Id of the validated source measurement in the current revision. */
  measurementId: string;
}
export interface BimRoom extends BimElement {
  /** An explicitly closed contour in sheet coordinates, repeated last vertex. */
  contour: Point2[];
  measuredAreaM2: number;
  measuredVolumeM3: number;
}
export interface BimWall extends BimElement {
  kind: 'wall' | 'partition';
  /** Measured segment on the source sheet. */
  a: Point2; b: Point2;
  thicknessM: number;
}
export interface BimOpening extends BimElement {
  kind: 'door' | 'window';
  wallId: string;
  /** Along the parent segment from its first point, in metres. */
  offsetM: number;
  sillM: number;
  widthM: number;
  heightM: number;
}
export interface BimPlate extends BimElement {
  kind: 'slab' | 'floor' | 'roof';
  /** Closed polygon. zM is elevation relative to the level at the first corner. */
  contour: Point2[];
  zM: number;
  /** Vertical thickness. Only roof planes can slope. */
  thicknessM: number;
  /** Rise per horizontal metre along the global X and Y axes. */
  slope: Point2;
}
export interface BimInput {
  revision: number;
  sources: BimSource[];
  levels: BimLevel[];
  rooms: BimRoom[];
  walls: BimWall[];
  openings: BimOpening[];
  plates: BimPlate[];
}
export interface BimIssue {
  code: string;
  elementId: string;
  message: string;
}
export interface ModelWall extends BimWall {
  /** Global segment in metres, lower edge. a and b on the source stay in sheet units. */
  start: Point3; end: Point3;
  lengthM: number; heightM: number;
  grossAreaM2: number; netAreaM2: number; volumeM3: number;
}
export interface ModelOpening extends BimOpening {
  /** Global lower edge of the opening, including sill. */
  start: Point3; end: Point3; areaM2: number;
}
export interface ModelPlate extends BimPlate {
  /** Global upper face in metres, without a repeated closing point. */
  top: Point3[];
  projectedAreaM2: number;
  areaM2: number;
  volumeM3: number;
}
export interface BimModel {
  revision: number;
  sources: BimSource[];
  levels: BimLevel[];
  rooms: Array<PlanVolumeRoom & BimElement & { sourceContour: Point2[] }>;
  walls: ModelWall[];
  openings: ModelOpening[];
  plates: ModelPlate[];
}
export type BimResult = { ok: true; model: BimModel }
  | { ok: false; issues: BimIssue[] };
