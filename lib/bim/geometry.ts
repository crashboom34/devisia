import { buildPlanVolumeScene, polygonArea, type PlanVolumeRoomInput } from '@/lib/plans-metres/volume-model';
import type {
  BimElement,
  BimInput,
  BimIssue,
  BimLevel,
  BimModel,
  BimOpening,
  BimPlate,
  BimResult,
  BimRoom,
  BimSource,
  BimWall,
  ModelOpening,
  ModelPlate,
  ModelWall,
  Point2,
  Point3,
} from './types';

const EPSILON = 1e-8;
const LENGTH_TOLERANCE_M = .001;
const MAX_SOURCE_COORDINATE = 10_000_000;
const MAX_GLOBAL_COORDINATE_M = 1_000_000;
const MAX_POLYGON_VERTICES = 256;
const MAX_SOURCES = 1_000;
const MAX_LEVELS = 100;
const MAX_ELEMENTS = 10_000;
// Aggregate guard for the quadratic topology pass in this local reference engine.
const MAX_PRIMITIVES = 2_048;
const MAX_ISSUES = 50;

type SourceFrame = { source: BimSource; metresPerUnit: number; cosine: number; sine: number };
type BaseContext = { frame: SourceFrame; level: BimLevel };
type PreparedRoom = { input: BimRoom; context: BaseContext; points: Point2[] };
type PreparedWall = { input: BimWall; context: BaseContext; start: Point3; end: Point3; lengthM: number };
type PreparedOpening = { input: BimOpening; model: ModelOpening };
type PreparedPlate = { input: BimPlate; context: BaseContext; points: Point2[]; model: ModelPlate };

const finite = (value: number) => Number.isFinite(value);
const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value.length <= 512 && value.trim().length > 0;
const round = (value: number, precision = 6) => Number(value.toFixed(precision));
const roundPoint2 = ({ x, y }: Point2): Point2 => ({ x: round(x), y: round(y) });
const roundPoint3 = ({ x, y, z }: Point3): Point3 => ({ x: round(x), y: round(y), z: round(z) });
const distance = (a: Point2, b: Point2) => Math.hypot(b.x - a.x, b.y - a.y);
const close = (left: number, right: number, tolerance = EPSILON) => Math.abs(left - right) <= tolerance;
const samePoint = (left: Point2, right: Point2, tolerance = EPSILON) =>
  close(left.x, right.x, tolerance) && close(left.y, right.y, tolerance);

function pointIsFinite(point: Point2, maximum = MAX_SOURCE_COORDINATE) {
  return point && finite(point.x) && finite(point.y) && Math.abs(point.x) <= maximum && Math.abs(point.y) <= maximum;
}

function orientation(a: Point2, b: Point2, c: Point2) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function onSegment(a: Point2, b: Point2, point: Point2) {
  return Math.abs(orientation(a, b, point)) <= EPSILON &&
    point.x >= Math.min(a.x, b.x) - EPSILON && point.x <= Math.max(a.x, b.x) + EPSILON &&
    point.y >= Math.min(a.y, b.y) - EPSILON && point.y <= Math.max(a.y, b.y) + EPSILON;
}

function properIntersection(a: Point2, b: Point2, c: Point2, d: Point2) {
  const abC = orientation(a, b, c);
  const abD = orientation(a, b, d);
  const cdA = orientation(c, d, a);
  const cdB = orientation(c, d, b);
  return ((abC > EPSILON && abD < -EPSILON) || (abC < -EPSILON && abD > EPSILON)) &&
    ((cdA > EPSILON && cdB < -EPSILON) || (cdA < -EPSILON && cdB > EPSILON));
}

function segmentsTouchOrIntersect(a: Point2, b: Point2, c: Point2, d: Point2) {
  return properIntersection(a, b, c, d) || onSegment(a, b, c) || onSegment(a, b, d) ||
    onSegment(c, d, a) || onSegment(c, d, b);
}

function collinearOverlapLength(a: Point2, b: Point2, c: Point2, d: Point2) {
  if (Math.abs(orientation(a, b, c)) > EPSILON || Math.abs(orientation(a, b, d)) > EPSILON) return 0;
  const length = distance(a, b);
  if (length <= EPSILON) return 0;
  const dx = (b.x - a.x) / length;
  const dy = (b.y - a.y) / length;
  const projections = [0, length, (c.x - a.x) * dx + (c.y - a.y) * dy, (d.x - a.x) * dx + (d.y - a.y) * dy];
  const left = Math.max(Math.min(projections[0], projections[1]), Math.min(projections[2], projections[3]));
  const right = Math.min(Math.max(projections[0], projections[1]), Math.max(projections[2], projections[3]));
  return Math.max(0, right - left);
}

function polygonIsSimple(points: readonly Point2[]) {
  if (points.length < 3 || polygonArea(points) <= EPSILON) return false;
  for (let index = 0; index < points.length; index += 1) {
    const next = (index + 1) % points.length;
    if (distance(points[index], points[next]) <= EPSILON) return false;
    for (let other = index + 1; other < points.length; other += 1) {
      const otherNext = (other + 1) % points.length;
      if (index === other || next === other || index === otherNext || (index === 0 && otherNext === 0)) continue;
      if (segmentsTouchOrIntersect(points[index], points[next], points[other], points[otherNext])) return false;
    }
  }
  return true;
}

/** -1 outside, 0 on the boundary, 1 strictly inside. */
function pointInPolygon(point: Point2, polygon: readonly Point2[]) {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const a = polygon[previous];
    const b = polygon[index];
    if (onSegment(a, b, point)) return 0;
    if ((a.y > point.y) !== (b.y > point.y)) {
      const crossingX = (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x;
      if (point.x < crossingX) inside = !inside;
    }
  }
  return inside ? 1 : -1;
}

function winding(points: readonly Point2[]) {
  return Math.sign(points.reduce((sum, p, i) => sum + orientation(points[0], p, points[(i + 1) % points.length]), 0));
}

/** Look inside each interval between successive contacts. This also covers a
 * chord whose endpoints lie exactly on the opposite polygon's boundary. */
function hasInteriorEdge(left: readonly Point2[], right: readonly Point2[]) {
  return left.some((a, i) => {
    const b = left[(i + 1) % left.length];
    const contacts = right.filter(q => onSegment(a, b, q) && !samePoint(q, a) && !samePoint(q, b));
    contacts.sort((p, q) => distance(a, p) - distance(a, q));
    let start = a;
    for (const end of [...contacts, b]) {
      const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
      if (pointInPolygon(middle, right) === 1) return true;
      start = end;
    }
    return false;
  });
}

function polygonsOverlapInternally(left: readonly Point2[], right: readonly Point2[]) {
  const relativeWinding = winding(left) * winding(right);
  for (let i = 0; i < left.length; i += 1) {
    const a = left[i], b = left[(i + 1) % left.length];
    for (let j = 0; j < right.length; j += 1) {
      const c = right[j], d = right[(j + 1) % right.length];
      if (properIntersection(a, b, c, d)) return true;
      // Along a shared edge neighbouring polygons have interiors on opposite sides.
      if (collinearOverlapLength(a, b, c, d) > EPSILON &&
          ((b.x - a.x) * (d.x - c.x) + (b.y - a.y) * (d.y - c.y)) * relativeWinding > 0) return true;
    }
  }
  return left.some(p => pointInPolygon(p, right) === 1) ||
    right.some(p => pointInPolygon(p, left) === 1) ||
    hasInteriorEdge(left, right) || hasInteriorEdge(right, left);
}

/** For two planar faces the height difference is linear along a common edge.
 * Comparing both clipped endpoints detects steps and diverging roof pitches. */
function mismatchedJunction(vertices: PreparedPlate, edges: PreparedPlate) {
  return vertices.points.some((p, i) => edges.points.some((a, j) => {
    const k = (j + 1) % edges.points.length;
    const b = edges.points[k], dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    if (Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) > LENGTH_TOLERANCE_M + EPSILON) return false;
    const z = edges.model.top[j].z + t * (edges.model.top[k].z - edges.model.top[j].z);
    return Math.abs(vertices.model.top[i].z - z) > LENGTH_TOLERANCE_M + EPSILON;
  }));
}

function transformPoint(frame: SourceFrame, point: Point2): Point2 {
  const localX = (point.x - frame.source.anchor.x) * frame.metresPerUnit;
  const localY = (point.y - frame.source.anchor.y) * frame.metresPerUnit;
  return {
    x: frame.source.originM.x + localX * frame.cosine - localY * frame.sine,
    y: frame.source.originM.y + localX * frame.sine + localY * frame.cosine,
  };
}

function cloneSource(source: BimSource): BimSource {
  return {
    ...source,
    scale: source.scale ? { ...source.scale, a: { ...source.scale.a }, b: { ...source.scale.b } } : null,
    control: source.control ? { ...source.control, a: { ...source.control.a }, b: { ...source.control.b } } : null,
    anchor: { ...source.anchor }, originM: { ...source.originM },
  };
}

/**
 * Reconstruit une maquette uniquement quand toutes les mesures, filiations et
 * calibrations sont explicites et cohérentes. Une seule ambiguïté supprime le
 * modèle du résultat : aucune quantité partielle ne peut alors être exportée.
 */
export function reconstructBim(input: BimInput): BimResult {
  const issues: BimIssue[] = [];
  const addIssue = (code: string, elementId: string, message: string) => {
    if (issues.length < MAX_ISSUES) issues.push({ code, elementId, message });
  };

  if (!input || typeof input !== 'object' ||
      !Array.isArray(input.sources) || !Array.isArray(input.levels) || !Array.isArray(input.rooms) ||
      !Array.isArray(input.walls) || !Array.isArray(input.openings) || !Array.isArray(input.plates)) {
    return { ok: false, issues: [{ code: 'invalid_input', elementId: 'model', message: 'Les collections BIM doivent être explicites.' }] };
  }
  if (!Number.isSafeInteger(input.revision) || input.revision <= 0) {
    addIssue('invalid_revision', 'model', 'La révision BIM doit être un entier positif.');
  }
  const elementCount = input.rooms.length + input.walls.length + input.openings.length + input.plates.length;
  if (input.sources.length > MAX_SOURCES || input.levels.length > MAX_LEVELS || elementCount > MAX_ELEMENTS) {
    return { ok: false, issues: [{ code: 'limit_exceeded', elementId: 'model', message: 'La maquette dépasse les limites de sources, niveaux ou objets.' }] };
  }

  if (!elementCount) {
    return { ok: false, issues: [{ code: 'empty_model', elementId: 'model', message: 'Aucun objet géométrique à contrôler.' }] };
  }
  const primitives = [...input.rooms, ...input.plates].reduce((count, item) =>
    count + (Array.isArray(item?.contour) ? Math.max(1, item.contour.length - 1) : 1), input.walls.length + input.openings.length);
  if (primitives > MAX_PRIMITIVES) {
    return { ok: false, issues: [{ code: 'limit_exceeded', elementId: 'model', message: 'Trop de segments pour le contrôle topologique local.' }] };
  }
  const sourceIds = new Set<string>();
  const frames = new Map<string, SourceFrame>();
  for (const source of input.sources) {
    const elementId = nonEmpty(source?.id) ? source.id : 'source';
    let valid = true;
    const reject = (code: string, message: string) => { valid = false; addIssue(code, elementId, message); };
    if (!source || !nonEmpty(source.id) || !nonEmpty(source.versionId) || !nonEmpty(source.digest) || !nonEmpty(source.label) ||
        !Number.isInteger(source.page) || source.page <= 0 || !['pdf-pt', 'mm', 'm'].includes(source.unit)) {
      reject('invalid_source', 'Identifiant, version, page, empreinte, libellé et unité de source sont obligatoires.');
    }
    if (sourceIds.has(source?.id)) reject('duplicate_id', 'Identifiant de source déjà utilisé.');
    else if (nonEmpty(source?.id)) sourceIds.add(source.id);
    if (!pointIsFinite(source?.anchor) || !pointIsFinite(source?.originM, MAX_GLOBAL_COORDINATE_M) ||
        !finite(source?.rotationDeg) || Math.abs(source.rotationDeg) > 1_000_000) {
      reject('invalid_transform', 'Ancrage, origine et rotation doivent être finis et bornés.');
    }
    if (!source?.scale) {
      reject('missing_scale', 'Une échelle explicite est requise pour cette page.');
    }
    let metresPerUnit = Number.NaN;
    if (source?.scale) {
      const scaleLength = pointIsFinite(source.scale.a) && pointIsFinite(source.scale.b)
        ? distance(source.scale.a, source.scale.b) : 0;
      if (scaleLength <= EPSILON || !finite(source.scale.metres) || source.scale.metres <= 0 || source.scale.metres > 1_000_000) {
        reject('invalid_scale', 'La calibration doit relier deux points distincts à une longueur positive et bornée.');
      } else {
        metresPerUnit = source.scale.metres / scaleLength;
        if (!finite(metresPerUnit) || metresPerUnit <= 0 || metresPerUnit > 1_000_000) {
          reject('invalid_scale', 'Le facteur d’échelle calculé est invalide ou non borné.');
        }
        const expected = source.unit === 'm' ? 1 : source.unit === 'mm' ? .001 : null;
        if (expected !== null && Math.abs(metresPerUnit - expected) > Math.max(1e-9, expected * .001)) {
          reject('unit_scale_conflict', 'L’échelle contredit l’unité déclarée par la source.');
        }
      }
    }
    if (!source?.control) {
      reject('missing_control', 'Une cote de contrôle indépendante est requise pour cette page.');
    } else {
      const control = source.control;
      const controlLength = pointIsFinite(control.a) && pointIsFinite(control.b) ? distance(control.a, control.b) : 0;
      if (controlLength <= EPSILON || !finite(control.metres) || control.metres <= 0 ||
          !finite(control.toleranceM) || control.toleranceM < 0 || control.toleranceM > 1) {
        reject('invalid_control', 'La cote de contrôle et sa tolérance doivent être positives, finies et bornées.');
      } else if (source.scale && finite(metresPerUnit)) {
        const sameCalibrationSegment = (samePoint(control.a, source.scale.a) && samePoint(control.b, source.scale.b)) ||
          (samePoint(control.a, source.scale.b) && samePoint(control.b, source.scale.a));
        if (sameCalibrationSegment) {
          reject('control_not_independent', 'La cote de contrôle doit être distincte de la cote de calibration.');
        } else if (finite(metresPerUnit) && Math.abs(controlLength * metresPerUnit - control.metres) > control.toleranceM + EPSILON) {
          reject('scale_control_conflict', 'La cote de contrôle contredit l’échelle de la page.');
        }
      }
    }
    if (valid) {
      const radians = source.rotationDeg * Math.PI / 180;
      frames.set(source.id, { source, metresPerUnit, cosine: Math.cos(radians), sine: Math.sin(radians) });
    }
  }

  const levelIds = new Set<string>();
  const levels = new Map<string, BimLevel>();
  for (const level of input.levels) {
    const elementId = nonEmpty(level?.id) ? level.id : 'level';
    if (!level || !nonEmpty(level.id) || !nonEmpty(level.label) || !finite(level.elevationM) ||
        !finite(level.heightM) || Math.abs(level.elevationM) > 10_000 || level.heightM <= 0 || level.heightM > 20) {
      addIssue('invalid_level', elementId, 'Le niveau doit avoir une altitude et une hauteur finies et bornées.');
      continue;
    }
    if (levelIds.has(level.id)) {
      addIssue('duplicate_id', level.id, 'Identifiant de niveau déjà utilisé.');
      continue;
    }
    levelIds.add(level.id);
    levels.set(level.id, level);
  }
  const orderedLevels = Array.from(levels.values())
    .sort((left, right) => left.elevationM - right.elevationM || left.id.localeCompare(right.id));
  for (let index = 1; index < orderedLevels.length; index += 1) {
    const lower = orderedLevels[index - 1];
    const upper = orderedLevels[index];
    if (lower.elevationM + lower.heightM > upper.elevationM + LENGTH_TOLERANCE_M) {
      addIssue('level_overlap', upper.id, `Le niveau ${upper.id} recouvre l’intervalle vertical du niveau ${lower.id}.`);
    }
  }

  const elementIds = new Set<string>();
  const measurementIds = new Set<string>();
  const prepareBase = (element: BimElement): BaseContext | null => {
    const elementId = nonEmpty(element?.id) ? element.id : 'element';
    let valid = true;
    if (!element || !nonEmpty(element.id) || !nonEmpty(element.label) || !nonEmpty(element.sourceId) ||
        !nonEmpty(element.measurementId) || !nonEmpty(element.levelId)) {
      addIssue('invalid_provenance', elementId, 'Objet, mesure, source, niveau et libellé sont obligatoires.');
      return null;
    }
    if (elementIds.has(element.id)) { valid = false; addIssue('duplicate_id', element.id, 'Identifiant d’objet déjà utilisé.'); }
    else elementIds.add(element.id);
    if (measurementIds.has(element.measurementId)) {
      valid = false; addIssue('duplicate_measurement', element.id, 'Cette mesure source est déjà reliée à un autre objet.');
    } else measurementIds.add(element.measurementId);
    const frame = frames.get(element.sourceId);
    const level = levels.get(element.levelId);
    if (!frame) { valid = false; addIssue('missing_source', element.id, 'La source de cet objet est absente ou invalide.'); }
    if (!level) { valid = false; addIssue('missing_level', element.id, 'Le niveau de cet objet est absent ou invalide.'); }
    return valid && frame && level ? { frame, level } : null;
  };

  const prepareContour = (contour: Point2[], elementId: string, frame: SourceFrame): Point2[] | null => {
    if (!Array.isArray(contour) || contour.length < 4) {
      addIssue('invalid_geometry', elementId, 'Un contour fermé doit comporter au moins trois sommets et son point de fermeture.');
      return null;
    }
    if (contour.length > MAX_POLYGON_VERTICES + 1) {
      addIssue('limit_exceeded', elementId, `Un contour ne peut pas dépasser ${MAX_POLYGON_VERTICES} sommets.`);
      return null;
    }
    if (contour.some((point) => !pointIsFinite(point))) {
      addIssue('invalid_geometry', elementId, 'Le contour contient une coordonnée non finie ou non bornée.');
      return null;
    }
    if (!samePoint(contour[0], contour[contour.length - 1])) {
      addIssue('open_contour', elementId, 'Le contour doit répéter explicitement son premier sommet à la fin.');
      return null;
    }
    const points = contour.slice(0, -1).map((point) => transformPoint(frame, point));
    if (points.some((point) => !pointIsFinite(point, MAX_GLOBAL_COORDINATE_M)) || !polygonIsSimple(points)) {
      addIssue('invalid_geometry', elementId, 'Le contour transformé est dégénéré, répété ou auto-intersecté.');
      return null;
    }
    return points;
  };

  const preparedRooms: PreparedRoom[] = [];
  for (const room of input.rooms) {
    const context = prepareBase(room);
    if (!context) continue;
    if (!finite(room.measuredAreaM2) || room.measuredAreaM2 <= 0 || !finite(room.measuredVolumeM3) || room.measuredVolumeM3 <= 0) {
      addIssue('invalid_room', room.id, 'Surface et volume mesurés doivent être positifs et finis.');
      continue;
    }
    const points = prepareContour(room.contour, room.id, context.frame);
    if (points) preparedRooms.push({ input: room, context, points });
  }
  for (let left = 0; left < preparedRooms.length; left += 1) {
    for (let right = left + 1; right < preparedRooms.length; right += 1) {
      const first = preparedRooms[left];
      const second = preparedRooms[right];
      if (first.input.levelId === second.input.levelId && polygonsOverlapInternally(first.points, second.points)) {
        addIssue('geometry_overlap', second.input.id, `Le contour recouvre la pièce ${first.input.id}.`);
      }
    }
  }

  const volumeInputs: PlanVolumeRoomInput[] = preparedRooms.map(({ input: room, context, points }) => ({
    id: room.id,
    measurementId: room.measurementId,
    label: room.label,
    level: room.levelId,
    levelElevationMeters: context.level.elevationM,
    heightMeters: context.level.heightM,
    areaSquareMeters: room.measuredAreaM2,
    volumeCubicMeters: room.measuredVolumeM3,
    footprintMeters: points,
    sourceLabel: `${context.frame.source.label} · ${context.frame.source.versionId} · page ${context.frame.source.page} · ${context.frame.source.digest}`,
  }));
  const volumeScene = buildPlanVolumeScene(volumeInputs);
  for (const rejection of volumeScene.rejected) {
    const code = rejection.reason === 'area_mismatch' ? 'area_mismatch'
      : rejection.reason === 'volume_mismatch' ? 'volume_mismatch'
        : rejection.reason === 'level_elevation_mismatch' ? 'altitude_conflict'
          : rejection.reason === 'duplicate_measurement' ? 'duplicate_measurement'
            : rejection.reason === 'duplicate_id' ? 'duplicate_id' : 'invalid_geometry';
    addIssue(code, rejection.id, rejection.message);
  }

  const preparedWalls: PreparedWall[] = [];
  for (const wall of input.walls) {
    const context = prepareBase(wall);
    if (!context) continue;
    if (!['wall', 'partition'].includes(wall.kind) || !pointIsFinite(wall.a) || !pointIsFinite(wall.b) ||
        !finite(wall.thicknessM) || wall.thicknessM <= 0 || wall.thicknessM > 5) {
      addIssue('invalid_wall', wall.id, 'Le segment et l’épaisseur du mur doivent être finis, positifs et bornés.');
      continue;
    }
    const start2 = transformPoint(context.frame, wall.a);
    const end2 = transformPoint(context.frame, wall.b);
    const lengthM = distance(start2, end2);
    if (!pointIsFinite(start2, MAX_GLOBAL_COORDINATE_M) || !pointIsFinite(end2, MAX_GLOBAL_COORDINATE_M) ||
        lengthM <= LENGTH_TOLERANCE_M || lengthM > MAX_GLOBAL_COORDINATE_M) {
      addIssue('invalid_wall', wall.id, 'Le mur transformé est dégénéré ou non borné.');
      continue;
    }
    preparedWalls.push({
      input: wall, context, lengthM,
      start: { ...start2, z: context.level.elevationM },
      end: { ...end2, z: context.level.elevationM },
    });
  }
  for (let left = 0; left < preparedWalls.length; left += 1) {
    for (let right = left + 1; right < preparedWalls.length; right += 1) {
      const first = preparedWalls[left];
      const second = preparedWalls[right];
      if (first.input.levelId !== second.input.levelId) continue;
      if (collinearOverlapLength(first.start, first.end, second.start, second.end) > LENGTH_TOLERANCE_M) {
        addIssue('wall_overlap', second.input.id, `Le mur recouvre le segment du mur ${first.input.id}.`);
      } else if (properIntersection(first.start, first.end, second.start, second.end)) {
        addIssue('wall_intersection', second.input.id, `Le mur croise ${first.input.id} sans sommet topologique explicite.`);
      }
    }
  }

  const modelWalls: ModelWall[] = preparedWalls.map(({ input: wall, context, start, end, lengthM }) => {
    const grossAreaM2 = lengthM * context.level.heightM;
    return {
      ...wall,
      a: { ...wall.a }, b: { ...wall.b },
      start: roundPoint3(start), end: roundPoint3(end),
      lengthM: round(lengthM), heightM: round(context.level.heightM),
      grossAreaM2: round(grossAreaM2), netAreaM2: round(grossAreaM2),
      volumeM3: round(grossAreaM2 * wall.thicknessM),
    };
  });
  const wallById = new Map(preparedWalls.map((wall, index) => [wall.input.id, { wall, model: modelWalls[index] }]));

  const preparedOpenings: PreparedOpening[] = [];
  for (const opening of input.openings) {
    const context = prepareBase(opening);
    if (!context) continue;
    const parent = wallById.get(opening.wallId);
    if (!parent) {
      addIssue('missing_parent', opening.id, 'Le mur parent de l’ouverture est absent ou invalide.');
      continue;
    }
    if (opening.levelId !== parent.wall.input.levelId) {
      addIssue('parent_level_conflict', opening.id, 'L’ouverture et son mur parent doivent appartenir au même niveau.');
      continue;
    }
    if (!['door', 'window'].includes(opening.kind) ||
        ![opening.offsetM, opening.sillM, opening.widthM, opening.heightM].every(finite) ||
        opening.offsetM < 0 || opening.sillM < 0 || opening.widthM <= 0 || opening.heightM <= 0 ||
        opening.widthM > 100 || opening.heightM > 20) {
      addIssue('invalid_opening', opening.id, 'Position et dimensions d’ouverture doivent être positives, finies et bornées.');
      continue;
    }
    if (opening.offsetM + opening.widthM > parent.wall.lengthM + LENGTH_TOLERANCE_M ||
        opening.sillM + opening.heightM > context.level.heightM + LENGTH_TOLERANCE_M) {
      addIssue('opening_out_of_bounds', opening.id, 'L’ouverture dépasse la longueur ou la hauteur de son mur parent.');
      continue;
    }
    const dx = (parent.wall.end.x - parent.wall.start.x) / parent.wall.lengthM;
    const dy = (parent.wall.end.y - parent.wall.start.y) / parent.wall.lengthM;
    const start: Point3 = {
      x: parent.wall.start.x + dx * opening.offsetM,
      y: parent.wall.start.y + dy * opening.offsetM,
      z: context.level.elevationM + opening.sillM,
    };
    const end: Point3 = {
      x: start.x + dx * opening.widthM,
      y: start.y + dy * opening.widthM,
      z: start.z,
    };
    preparedOpenings.push({
      input: opening,
      model: { ...opening, start: roundPoint3(start), end: roundPoint3(end), areaM2: round(opening.widthM * opening.heightM) },
    });
  }
  for (let left = 0; left < preparedOpenings.length; left += 1) {
    for (let right = left + 1; right < preparedOpenings.length; right += 1) {
      const first = preparedOpenings[left].input;
      const second = preparedOpenings[right].input;
      if (first.wallId !== second.wallId) continue;
      const horizontalOverlap = Math.min(first.offsetM + first.widthM, second.offsetM + second.widthM) -
        Math.max(first.offsetM, second.offsetM);
      const verticalOverlap = Math.min(first.sillM + first.heightM, second.sillM + second.heightM) -
        Math.max(first.sillM, second.sillM);
      if (horizontalOverlap > LENGTH_TOLERANCE_M && verticalOverlap > LENGTH_TOLERANCE_M) {
        addIssue('opening_overlap', second.id, `L’ouverture recouvre l’ouverture ${first.id}.`);
      }
    }
  }
  for (const wall of modelWalls) {
    const openingsArea = preparedOpenings.filter(({ input: opening }) => opening.wallId === wall.id)
      .reduce((sum, { model: opening }) => sum + opening.areaM2, 0);
    wall.netAreaM2 = round(wall.grossAreaM2 - openingsArea);
    wall.volumeM3 = round(wall.netAreaM2 * wall.thicknessM);
    if (wall.netAreaM2 < -EPSILON) addIssue('opening_area_conflict', wall.id, 'Les ouvertures dépassent la surface nominale du mur.');
  }

  const preparedPlates: PreparedPlate[] = [];
  for (const plate of input.plates) {
    const context = prepareBase(plate);
    if (!context) continue;
    if (!['slab', 'floor', 'roof'].includes(plate.kind) || !finite(plate.zM) || Math.abs(plate.zM) > 1_000 ||
        !finite(plate.thicknessM) || plate.thicknessM <= 0 || plate.thicknessM > 5 ||
        !pointIsFinite(plate.slope, 10)) {
      addIssue('invalid_plate', plate.id, 'Type, altitude, épaisseur et pente doivent être finis et bornés.');
      continue;
    }
    if (plate.kind !== 'roof' && (Math.abs(plate.slope.x) > EPSILON || Math.abs(plate.slope.y) > EPSILON)) {
      addIssue('invalid_plate', plate.id, 'Seuls les pans de toiture peuvent être inclinés.');
      continue;
    }
    const points = prepareContour(plate.contour, plate.id, context.frame);
    if (!points) continue;
    const first = points[0];
    const top = points.map((point) => ({
      x: point.x,
      y: point.y,
      z: context.level.elevationM + plate.zM + plate.slope.x * (point.x - first.x) + plate.slope.y * (point.y - first.y),
    }));
    if (top.some((point) => !finite(point.z) || Math.abs(point.z) > 10_000)) {
      addIssue('altitude_conflict', plate.id, 'La pente produit une altitude non finie ou non bornée.');
      continue;
    }
    const projectedAreaM2 = polygonArea(points);
    const areaM2 = projectedAreaM2 * Math.sqrt(1 + plate.slope.x ** 2 + plate.slope.y ** 2);
    const model: ModelPlate = {
      ...plate,
      contour: plate.contour.map((point) => ({ ...point })), slope: { ...plate.slope },
      top: top.map(roundPoint3),
      projectedAreaM2: round(projectedAreaM2), areaM2: round(areaM2),
      // thicknessM is explicitly vertical in the shared contract.
      volumeM3: round(projectedAreaM2 * plate.thicknessM),
    };
    preparedPlates.push({ input: plate, context, points, model });
  }
  for (let left = 0; left < preparedPlates.length; left += 1) {
    for (let right = left + 1; right < preparedPlates.length; right += 1) {
      const first = preparedPlates[left];
      const second = preparedPlates[right];
      if (first.input.levelId !== second.input.levelId || first.input.kind !== second.input.kind) continue;
      if (polygonsOverlapInternally(first.points, second.points)) {
        addIssue('geometry_overlap', second.input.id, `La surface recouvre ${first.input.id}.`);
        continue;
      }
      if (mismatchedJunction(first, second) || mismatchedJunction(second, first)) {
        addIssue('altitude_conflict', second.input.id, `La jonction avec ${first.input.id} présente deux altitudes incompatibles.`);
      }
    }
  }

  if (issues.length) return { ok: false, issues };

  const roomById = new Map(preparedRooms.map((room) => [room.input.id, room.input]));
  const modelRooms: BimModel['rooms'] = volumeScene.rooms.map((room) => {
    const source = roomById.get(room.id)!;
    return {
      ...room,
      footprintMeters: room.footprintMeters.map(roundPoint2),
      sourceContour: source.contour.map(point => ({ ...point })),
      levelId: source.levelId,
      sourceId: source.sourceId,
      measurementId: source.measurementId,
    };
  });
  return {
    ok: true,
    model: {
      revision: input.revision,
      sources: input.sources.map(cloneSource),
      levels: input.levels.map((level) => ({ ...level })),
      rooms: modelRooms,
      walls: modelWalls,
      openings: preparedOpenings.map(({ model }) => model),
      plates: preparedPlates.map(({ model }) => model),
    },
  };
}
