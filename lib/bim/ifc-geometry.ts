import { reconstructBim } from './geometry';
import { isReferenceStudy } from './ifc-reference';
import type { BimModel, Point3 } from './types';
import type { IfcIssue } from './ifc-types';

const same = (a: number, b: number) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 0.00001;
const samePoint = (a: Point3, b: Point3) => same(a.x, b.x) && same(a.y, b.y) && same(a.z, b.z);

/** Independent of both the STEP writer and reader. Geometry, relationships and
 * quantities must all be derivable from the declared sheets and measurements. */
export function checkExchangeGeometry(model: BimModel): IfcIssue[] {
  const elements = [...model.levels, ...model.rooms, ...model.plates, ...model.walls, ...model.openings];
  const identifiers = new Set(elements.map(e => e.id));
  if (identifiers.size !== elements.length || identifiers.has('__proto__')) {
    return [{ code: 'IFC_ID_COLLISION', message: 'Chaque niveau et objet exige un identifiant métier distinct.' }];
  }
  const rebuilt = reconstructBim({
    revision: model.revision, levels: model.levels, sources: model.sources, walls: model.walls,
    openings: model.openings, plates: model.plates,
    rooms: model.rooms.map(room => ({
      id: room.id, sourceId: room.sourceId, levelId: room.levelId, measurementId: room.measurementId,
      label: room.label, contour: room.sourceContour, measuredAreaM2: room.areaSquareMeters,
      measuredVolumeM3: room.volumeCubicMeters ?? Number.NaN,
    })),
  });
  if (!rebuilt.ok) return rebuilt.issues.map(issue => ({ ...issue, code: 'IFC_' + issue.code.toUpperCase() }));
  const proof = rebuilt.model;
  const rooms = new Map(proof.rooms.map(room => [room.id, room]));
  const inconsistent = model.rooms.some(r => {
    const expected = rooms.get(r.id);
    return !expected || r.level !== expected.level || !same(r.levelElevationMeters, expected.levelElevationMeters) ||
      !same(r.heightMeters, expected.heightMeters) || !same(r.calculatedAreaSquareMeters, expected.calculatedAreaSquareMeters) ||
      !same(r.calculatedVolumeCubicMeters, expected.calculatedVolumeCubicMeters) ||
      r.footprintMeters.length !== expected.footprintMeters.length || r.footprintMeters.some((point,j) =>
        !same(point.x, expected.footprintMeters[j].x) || !same(point.y, expected.footprintMeters[j].y));
  }) || model.walls.some((w,i) => {
    const expected = proof.walls[i];
    return !samePoint(w.start, expected.start) || !samePoint(w.end, expected.end) ||
      !same(w.lengthM, expected.lengthM) || !same(w.heightM, expected.heightM) ||
      !same(w.grossAreaM2, expected.grossAreaM2) || !same(w.netAreaM2, expected.netAreaM2) ||
      !same(w.volumeM3, expected.volumeM3);
  }) || model.openings.some((o,i) => {
    const expected = proof.openings[i];
    return !samePoint(o.start, expected.start) || !samePoint(o.end, expected.end) || !same(o.areaM2, expected.areaM2);
  }) || model.plates.some((p,i) => {
    const expected = proof.plates[i];
    return p.top.length !== expected.top.length || p.top.some((point,j) => !samePoint(point, expected.top[j])) ||
      !same(p.areaM2, expected.areaM2) || !same(p.projectedAreaM2, expected.projectedAreaM2) ||
      !same(p.volumeM3, expected.volumeM3);
  });
  if (inconsistent)
    return [{ code: 'IFC_SOURCE_DRIFT', message: 'Le modèle diffère des mesures et des sources déclarées.' }];
  return isReferenceStudy(model) ? [] :
    [{ code: 'IFC_STUDY_CLOSED', message: 'Seules les deux études synthétiques de référence sont admises.' }];
}
