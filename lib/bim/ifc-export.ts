import type { BimModel, ModelOpening, ModelPlate, ModelWall, Point2, Point3 } from './types';
import { IFC_LIMITS, IFC_PROFILE, type IfcExportResult, type IfcIssue } from './ifc-types';
import { IFC_SCHEMA, stableIfcGuid, StepWriter, stepNumber, stepString } from './ifc-step';
import { checkExchangeGeometry } from './ifc-geometry';

type Vector3 = [number, number, number];

const finite = (value: number) => Number.isFinite(value);
const close = (a: number, b: number, tolerance = 1e-7) => Math.abs(a - b) <= tolerance;
const safeText = (value: string) => value.trim().length > 0 && value.length <= IFC_LIMITS.maxTextLength && !/[\r\n\0]/.test(value);

function pushIssue(issues: IfcIssue[], code: string, message: string, elementId?: string) {
  issues.push({ code, message, ...(elementId ? { elementId } : {}) });
}

function validatePoint(issues: IfcIssue[], point: Point2 | Point3, elementId: string) {
  const coordinates = 'z' in point ? [point.x, point.y, point.z] : [point.x, point.y];
  if (coordinates.some(value => !finite(value) || Math.abs(value) > IFC_LIMITS.maxCoordinateM)) {
    pushIssue(issues, 'IFC_COORDINATE_OUT_OF_BOUNDS', 'Coordonnée non finie ou hors de la limite déclarée.', elementId);
  }
}

function validatePolygon(issues: IfcIssue[], points: readonly (Point2 | Point3)[], elementId: string) {
  if (points.length < 3 || points.length > IFC_LIMITS.maxPolygonPoints) {
    pushIssue(issues, 'IFC_POLYGON_SIZE', `Un contour doit contenir de 3 à ${IFC_LIMITS.maxPolygonPoints} sommets.`, elementId);
  }
  points.forEach(point => validatePoint(issues, point, elementId));
}

function validateModel(model: BimModel): IfcIssue[] {
  const issues: IfcIssue[] = [];
  if (!Number.isInteger(model.revision) || model.revision < 1) pushIssue(issues, 'IFC_REVISION_INVALID', 'La révision doit être un entier positif.');
  for (const [label, values, maximum] of [
    ['sources', model.sources, IFC_LIMITS.maxSources], ['levels', model.levels, IFC_LIMITS.maxLevels],
    ['rooms', model.rooms, IFC_LIMITS.maxRooms], ['walls', model.walls, IFC_LIMITS.maxWalls],
    ['openings', model.openings, IFC_LIMITS.maxOpenings], ['plates', model.plates, IFC_LIMITS.maxPlates],
  ] as const) {
    if (values.length > maximum) pushIssue(issues, 'IFC_MODEL_LIMIT', `${label}: limite ${maximum} dépassée.`);
  }
  if (issues.length) return issues;
  const sourceIds = new Set<string>();
  for (const source of model.sources) {
    if (!safeText(source.id) || sourceIds.has(source.id)) pushIssue(issues, 'IFC_SOURCE_ID', 'Identifiant de source absent, dupliqué ou trop long.', source.id);
    sourceIds.add(source.id);
    if (![source.versionId, source.digest, source.label].every(safeText) || !Number.isInteger(source.page) || source.page < 1) {
      pushIssue(issues, 'IFC_SOURCE_METADATA', 'La provenance de la source est incomplète.', source.id);
    }
  }
  const levelIds = new Set<string>();
  for (const level of model.levels) {
    if (!safeText(level.id) || levelIds.has(level.id)) pushIssue(issues, 'IFC_LEVEL_ID', 'Identifiant de niveau absent, dupliqué ou trop long.', level.id);
    levelIds.add(level.id);
    if (!safeText(level.label) || !finite(level.elevationM) || !finite(level.heightM) || level.heightM <= 0 || level.heightM > 20) {
      pushIssue(issues, 'IFC_LEVEL_METADATA', 'Altitude ou hauteur de niveau invalide.', level.id);
    }
  }
  const ids = new Set<string>();
  const checkElement = (element: { id: string; levelId: string; sourceId: string; measurementId: string; label: string }) => {
    if (!safeText(element.id) || ids.has(element.id)) pushIssue(issues, 'IFC_ELEMENT_ID', 'Identifiant d’élément absent, dupliqué ou trop long.', element.id);
    ids.add(element.id);
    if (!levelIds.has(element.levelId)) pushIssue(issues, 'IFC_LEVEL_REFERENCE', 'Niveau référencé inconnu.', element.id);
    if (!sourceIds.has(element.sourceId)) pushIssue(issues, 'IFC_SOURCE_REFERENCE', 'Source référencée inconnue.', element.id);
    if (![element.measurementId, element.label].every(safeText)) pushIssue(issues, 'IFC_ELEMENT_METADATA', 'Libellé ou mesure source invalide.', element.id);
  };
  for (const room of model.rooms) {
    checkElement(room);
    validatePolygon(issues, room.footprintMeters, room.id);
    if (![room.heightMeters, room.calculatedAreaSquareMeters, room.calculatedVolumeCubicMeters].every(value => finite(value) && value > 0)) {
      pushIssue(issues, 'IFC_ROOM_QUANTITY', 'Quantités de pièce invalides.', room.id);
    }
  }
  const walls = new Map<string, ModelWall>();
  for (const wall of model.walls) {
    checkElement(wall); walls.set(wall.id, wall);
    validatePoint(issues, wall.start, wall.id); validatePoint(issues, wall.end, wall.id);
    if (![wall.lengthM, wall.heightM, wall.thicknessM, wall.grossAreaM2, wall.netAreaM2, wall.volumeM3].every(value => finite(value) && value > 0) || wall.netAreaM2 > wall.grossAreaM2 + 1e-7) {
      pushIssue(issues, 'IFC_WALL_QUANTITY', 'Géométrie ou quantités de mur invalides.', wall.id);
    }
  }
  for (const opening of model.openings) {
    checkElement(opening);
    const wall = walls.get(opening.wallId);
    if (!wall || wall.levelId !== opening.levelId) pushIssue(issues, 'IFC_OPENING_PARENT', 'Mur parent absent ou situé sur un autre niveau.', opening.id);
    validatePoint(issues, opening.start, opening.id); validatePoint(issues, opening.end, opening.id);
    if (![opening.offsetM, opening.sillM].every(value => finite(value) && value >= 0) ||
      ![opening.widthM, opening.heightM, opening.areaM2].every(value => finite(value) && value > 0) ||
      (wall && (opening.offsetM + opening.widthM > wall.lengthM + 1e-7 || opening.sillM + opening.heightM > wall.heightM + 1e-7))) {
      pushIssue(issues, 'IFC_OPENING_BOUNDS', 'Ouverture hors des limites du mur.', opening.id);
    }
  }
  for (const plate of model.plates) {
    checkElement(plate); validatePolygon(issues, plate.top, plate.id);
    if (![plate.thicknessM, plate.projectedAreaM2, plate.areaM2, plate.volumeM3].every(value => finite(value) && value > 0) ||
      !finite(plate.slope.x) || !finite(plate.slope.y) || Math.hypot(plate.slope.x, plate.slope.y) > 4) {
      pushIssue(issues, 'IFC_PLATE_QUANTITY', 'Géométrie ou quantités de plaque invalides.', plate.id);
    }
  }
  return issues.length ? issues : checkExchangeGeometry(model);
}

class IfcBuilder {
  readonly step = new StepWriter();
  readonly guidByElementId: Record<string, string> = {};
  private readonly origin3: number;
  private readonly up: number;
  private readonly east: number;
  private readonly context: number;
  private readonly buildingPlacement: number;

  constructor() {
    this.origin3 = this.point3([0, 0, 0]);
    this.up = this.direction([0, 0, 1]);
    this.east = this.direction([1, 0, 0]);
    const world = this.step.add('IFCAXIS2PLACEMENT3D', [this.ref(this.origin3), this.ref(this.up), this.ref(this.east)]);
    this.context = this.step.add('IFCGEOMETRICREPRESENTATIONCONTEXT', ['$', stepString('Model'), '3', '1.E-7', this.ref(world), '$']);
    const buildingAxis = this.axis3([0, 0, 0]);
    this.buildingPlacement = this.step.add('IFCLOCALPLACEMENT', ['$', this.ref(buildingAxis)]);
  }

  ref(id: number) { return this.step.ref(id); }
  guid(scope: string) { return stepString(stableIfcGuid(scope)); }
  point2([x, y]: readonly number[]) { return this.step.add('IFCCARTESIANPOINT', [`(${stepNumber(x)},${stepNumber(y)})`]); }
  point3([x, y, z]: readonly number[]) { return this.step.add('IFCCARTESIANPOINT', [`(${stepNumber(x)},${stepNumber(y)},${stepNumber(z)})`]); }
  direction([x, y, z]: Vector3) { return this.step.add('IFCDIRECTION', [`(${stepNumber(x)},${stepNumber(y)},${stepNumber(z)})`]); }
  axis3(origin: Vector3, z: Vector3 = [0, 0, 1], x: Vector3 = [1, 0, 0]) {
    return this.step.add('IFCAXIS2PLACEMENT3D', [this.ref(this.point3(origin)), this.ref(this.direction(z)), this.ref(this.direction(x))]);
  }
  placement(parent: number | null, origin: Vector3, z: Vector3 = [0, 0, 1], x: Vector3 = [1, 0, 0]) {
    return this.step.add('IFCLOCALPLACEMENT', [parent === null ? '$' : this.ref(parent), this.ref(this.axis3(origin, z, x))]);
  }
  rectangleSolid(x: number, y: number, depth: number, origin: Vector3 = [0, 0, 0], extrusion: Vector3 = [0, 0, 1]) {
    const profileOrigin = this.step.add('IFCAXIS2PLACEMENT2D', [this.ref(this.point2([x / 2, 0])), '$']);
    const profile = this.step.add('IFCRECTANGLEPROFILEDEF', ['.AREA.', '$', this.ref(profileOrigin), stepNumber(x), stepNumber(y)]);
    return this.step.add('IFCEXTRUDEDAREASOLID', [this.ref(profile), this.ref(this.axis3(origin)), this.ref(this.direction(extrusion)), stepNumber(depth)]);
  }
  polygonSolid(points: readonly Point2[], depth: number, origin: Vector3, z: Vector3 = [0, 0, 1], x: Vector3 = [1, 0, 0], extrusion: Vector3 = [0, 0, 1]) {
    const pointRefs = points.map(point => this.point2([point.x, point.y]));
    pointRefs.push(pointRefs[0]);
    const polyline = this.step.add('IFCPOLYLINE', [this.step.list(pointRefs)]);
    const profile = this.step.add('IFCARBITRARYCLOSEDPROFILEDEF', ['.AREA.', '$', this.ref(polyline)]);
    return this.step.add('IFCEXTRUDEDAREASOLID', [this.ref(profile), this.ref(this.axis3(origin, z, x)), this.ref(this.direction(extrusion)), stepNumber(depth)]);
  }
  shape(solid: number) {
    const representation = this.step.add('IFCSHAPEREPRESENTATION', [this.ref(this.context), stepString('Body'), stepString('SweptSolid'), `(${this.ref(solid)})`]);
    return this.step.add('IFCPRODUCTDEFINITIONSHAPE', ['$', '$', `(${this.ref(representation)})`]);
  }
  propertySet(target: number, scope: string, properties: Readonly<Record<string, string | number | null>>) {
    const propertyRefs: number[] = [];
    for (const [name, value] of Object.entries(properties)) {
      if (value === null) continue;
      const nominal = typeof value === 'number' ? `IFCREAL(${stepNumber(value)})` : `IFCTEXT(${stepString(value)})`;
      propertyRefs.push(this.step.add('IFCPROPERTYSINGLEVALUE', [stepString(name), '$', nominal, '$']));
    }
    const pset = this.step.add('IFCPROPERTYSET', [this.guid(`pset:${scope}`), '$', stepString('Pset_DevisiaExchange'), '$', this.step.list(propertyRefs)]);
    this.step.add('IFCRELDEFINESBYPROPERTIES', [this.guid(`defines:${scope}`), '$', '$', '$', `(${this.ref(target)})`, this.ref(pset)]);
  }
  quantities(target: number, scope: string, name: string, values: Readonly<Record<string, { type: 'LENGTH' | 'AREA' | 'VOLUME'; value: number }>>) {
    const refs = Object.entries(values).map(([quantityName, quantity]) =>
      this.step.add(`IFCQUANTITY${quantity.type}`, [stepString(quantityName), '$', '$', stepNumber(quantity.value), '$']));
    const quantitySet = this.step.add('IFCELEMENTQUANTITY', [this.guid(`quantities:${scope}`), '$', stepString(name), '$', '$', this.step.list(refs)]);
    this.step.add('IFCRELDEFINESBYPROPERTIES', [this.guid(`quantity-rel:${scope}`), '$', '$', '$', `(${this.ref(target)})`, this.ref(quantitySet)]);
  }
  registerElement(id: string, kind: string) {
    const guid = stableIfcGuid(`${kind}:${id}`);
    this.guidByElementId[id] = guid;
    return stepString(guid);
  }
  getContext() { return this.context; }
  getBuildingPlacement() { return this.buildingPlacement; }
}

function normalize(vector: Vector3): Vector3 {
  const length = Math.hypot(...vector);
  return [vector[0] / length, vector[1] / length, vector[2] / length];
}
function dot(a: Vector3, b: Vector3) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a: Vector3, b: Vector3): Vector3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function localPlateGeometry(plate: ModelPlate) {
  const lower = plate.top.map(point => ({ ...point, z: point.z - plate.thicknessM }));
  const origin: Vector3 = [lower[0].x, lower[0].y, lower[0].z];
  const x = normalize([1, 0, plate.slope.x]);
  const normal = normalize([-plate.slope.x, -plate.slope.y, 1]);
  const y = normalize(cross(normal, x));
  const points = lower.map(point => {
    const delta: Vector3 = [point.x - origin[0], point.y - origin[1], point.z - origin[2]];
    return { x: dot(delta, x), y: dot(delta, y) };
  });
  const up: Vector3 = [0, 0, 1];
  const extrusion: Vector3 = [dot(up, x), dot(up, y), dot(up, normal)];
  return { origin, x, normal, points, extrusion };
}

export function exportIfc43(model: BimModel): IfcExportResult {
  const issues = validateModel(model);
  if (issues.length) return { ok: false, issues };
  const ifc = new IfcBuilder();
  const metre = ifc.step.add('IFCSIUNIT', ['*', '.LENGTHUNIT.', '$', '.METRE.']);
  const squareMetre = ifc.step.add('IFCSIUNIT', ['*', '.AREAUNIT.', '$', '.SQUARE_METRE.']);
  const cubicMetre = ifc.step.add('IFCSIUNIT', ['*', '.VOLUMEUNIT.', '$', '.CUBIC_METRE.']);
  const radian = ifc.step.add('IFCSIUNIT', ['*', '.PLANEANGLEUNIT.', '$', '.RADIAN.']);
  const units = ifc.step.add('IFCUNITASSIGNMENT', [ifc.step.list([metre, squareMetre, cubicMetre, radian])]);
  const project = ifc.step.add('IFCPROJECT', [ifc.guid('project'), '$', stepString('Devisia BIM V1.5'), '$', '$', '$', '$', `(${ifc.ref(ifc.getContext())})`, ifc.ref(units)]);
  const sitePlacement = ifc.placement(null, [0, 0, 0]);
  const site = ifc.step.add('IFCSITE', [ifc.guid('site'), '$', stepString('Site synthétique'), '$', '$', ifc.ref(sitePlacement), '$', '$', '.ELEMENT.', '$', '$', '$', '$', '$']);
  const building = ifc.step.add('IFCBUILDING', [ifc.guid('building'), '$', stepString('Bâtiment synthétique'), '$', '$', ifc.ref(ifc.getBuildingPlacement()), '$', '$', '.ELEMENT.', '$', '$', '$']);
  ifc.step.add('IFCRELAGGREGATES', [ifc.guid('aggregate:project-site'), '$', '$', '$', ifc.ref(project), `(${ifc.ref(site)})`]);
  ifc.step.add('IFCRELAGGREGATES', [ifc.guid('aggregate:site-building'), '$', '$', '$', ifc.ref(site), `(${ifc.ref(building)})`]);
  ifc.propertySet(project, 'project', {
    Profile: IFC_PROFILE,
    ModelRevision: model.revision,
    SourcesJson: JSON.stringify(model.sources),
  });

  const storeys = new Map<string, { entity: number; placement: number; elementRefs: number[]; spaceRefs: number[] }>();
  for (const level of model.levels) {
    const placement = ifc.placement(ifc.getBuildingPlacement(), [0, 0, level.elevationM]);
    const entity = ifc.step.add('IFCBUILDINGSTOREY', [ifc.registerElement(level.id, 'level'), '$', stepString(level.label), '$', '$', ifc.ref(placement), '$', '$', '.ELEMENT.', stepNumber(level.elevationM)]);
    storeys.set(level.id, { entity, placement, elementRefs: [], spaceRefs: [] });
    ifc.propertySet(entity, `level:${level.id}`, { DevisiaId: level.id, HeightM: level.heightM });
  }
  ifc.step.add('IFCRELAGGREGATES', [ifc.guid('aggregate:building-storeys'), '$', '$', '$', ifc.ref(building), ifc.step.list(Array.from(storeys.values(), item => item.entity))]);

  for (const room of model.rooms) {
    const storey = storeys.get(room.levelId)!;
    const solid = ifc.polygonSolid(room.footprintMeters, room.heightMeters, [0, 0, 0]);
    const entity = ifc.step.add('IFCSPACE', [ifc.registerElement(room.id, 'room'), '$', stepString(room.label), '$', '$', ifc.ref(storey.placement), ifc.ref(ifc.shape(solid)), '$', '.ELEMENT.', '.INTERNAL.', stepNumber(room.levelElevationMeters)]);
    storey.spaceRefs.push(entity);
    ifc.propertySet(entity, `room:${room.id}`, {
      DevisiaId: room.id, LevelId: room.levelId, SourceId: room.sourceId,
      MeasurementId: room.measurementId, VolumeMeasurementId: room.volumeMeasurementId ?? null,
      SourceLabel: room.sourceLabel,
      SourceContourJson: JSON.stringify(room.sourceContour),
    });
    ifc.quantities(entity, `room:${room.id}`, 'Qto_SpaceBaseQuantities', {
      Height: { type: 'LENGTH', value: room.heightMeters },
      NetFloorArea: { type: 'AREA', value: room.calculatedAreaSquareMeters },
      NetVolume: { type: 'VOLUME', value: room.calculatedVolumeCubicMeters },
    });
  }
  for (const storey of Array.from(storeys.values())) {
    if (storey.spaceRefs.length) ifc.step.add('IFCRELAGGREGATES', [ifc.guid(`aggregate:storey-spaces:${storey.entity}`), '$', '$', '$', ifc.ref(storey.entity), ifc.step.list(storey.spaceRefs)]);
  }

  const wallRefs = new Map<string, { entity: number; placement: number; wall: ModelWall }>();
  for (const wall of model.walls) {
    const storey = storeys.get(wall.levelId)!;
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const direction: Vector3 = [dx / wall.lengthM, dy / wall.lengthM, 0];
    const placement = ifc.placement(storey.placement, [wall.start.x, wall.start.y, wall.start.z - model.levels.find(level => level.id === wall.levelId)!.elevationM], [0, 0, 1], direction);
    // The survey follows the outside face, with material on the left of the segment.
    const solid = ifc.rectangleSolid(wall.lengthM, wall.thicknessM, wall.heightM, [0, wall.thicknessM / 2, 0]);
    const entity = ifc.step.add('IFCWALL', [ifc.registerElement(wall.id, 'wall'), '$', stepString(wall.label), '$', wall.kind === 'partition' ? stepString('Partition') : '$', ifc.ref(placement), ifc.ref(ifc.shape(solid)), '$', wall.kind === 'partition' ? '.PARTITIONING.' : '.SOLIDWALL.']);
    storey.elementRefs.push(entity); wallRefs.set(wall.id, { entity, placement, wall });
    ifc.propertySet(entity, `wall:${wall.id}`, {
      DevisiaId: wall.id, LevelId: wall.levelId, SourceId: wall.sourceId,
      MeasurementId: wall.measurementId, Kind: wall.kind,
      SourceAJson: JSON.stringify(wall.a), SourceBJson: JSON.stringify(wall.b),
    });
    ifc.quantities(entity, `wall:${wall.id}`, 'Qto_WallBaseQuantities', {
      Length: { type: 'LENGTH', value: wall.lengthM }, Height: { type: 'LENGTH', value: wall.heightM },
      Width: { type: 'LENGTH', value: wall.thicknessM }, GrossArea: { type: 'AREA', value: wall.grossAreaM2 },
      NetArea: { type: 'AREA', value: wall.netAreaM2 }, NetVolume: { type: 'VOLUME', value: wall.volumeM3 },
    });
  }

  for (const opening of model.openings) {
    const parent = wallRefs.get(opening.wallId)!;
    const placement = ifc.placement(parent.placement, [opening.offsetM, 0, opening.sillM]);
    const solid = ifc.rectangleSolid(opening.widthM, parent.wall.thicknessM + 0.02, opening.heightM,
      [0, parent.wall.thicknessM / 2, 0]);
    const entity = ifc.step.add('IFCOPENINGELEMENT', [ifc.registerElement(opening.id, 'opening'), '$', stepString(opening.label), '$', '$', ifc.ref(placement), ifc.ref(ifc.shape(solid)), '$', '.OPENING.']);
    ifc.propertySet(entity, `opening:${opening.id}`, {
      DevisiaId: opening.id, LevelId: opening.levelId, SourceId: opening.sourceId,
      MeasurementId: opening.measurementId, Kind: opening.kind, WallId: opening.wallId,
    });
    ifc.quantities(entity, `opening:${opening.id}`, 'Qto_OpeningElementBaseQuantities', {
      Width: { type: 'LENGTH', value: opening.widthM }, Height: { type: 'LENGTH', value: opening.heightM },
      Area: { type: 'AREA', value: opening.areaM2 },
    });
    ifc.step.add('IFCRELVOIDSELEMENT', [ifc.guid(`void:${opening.id}`), '$', '$', '$', ifc.ref(parent.entity), ifc.ref(entity)]);
  }

  for (const plate of model.plates) {
    const storey = storeys.get(plate.levelId)!;
    const local = localPlateGeometry(plate);
    const level = model.levels.find(item => item.id === plate.levelId)!;
    const origin: Vector3 = [local.origin[0], local.origin[1], local.origin[2] - level.elevationM];
    const solid = ifc.polygonSolid(local.points, plate.thicknessM, origin, local.normal, local.x, local.extrusion);
    const shape = ifc.shape(solid);
    const entityType = plate.kind === 'roof' ? 'IFCROOF' : 'IFCSLAB';
    const predefined = plate.kind === 'roof' ? '.NOTDEFINED.' : plate.kind === 'floor' ? '.FLOOR.' : '.BASESLAB.';
    const entity = ifc.step.add(entityType, [ifc.registerElement(plate.id, 'plate'), '$', stepString(plate.label), '$', '$', ifc.ref(storey.placement), ifc.ref(shape), '$', predefined]);
    storey.elementRefs.push(entity);
    ifc.propertySet(entity, `plate:${plate.id}`, {
      DevisiaId: plate.id, LevelId: plate.levelId, SourceId: plate.sourceId,
      MeasurementId: plate.measurementId, Kind: plate.kind,
      SourceContourJson: JSON.stringify(plate.contour), ZM: plate.zM,
      SlopeX: plate.slope.x, SlopeY: plate.slope.y,
    });
    ifc.quantities(entity, `plate:${plate.id}`, 'Qto_SlabBaseQuantities', {
      Thickness: { type: 'LENGTH', value: plate.thicknessM },
      ProjectedArea: { type: 'AREA', value: plate.projectedAreaM2 },
      GrossArea: { type: 'AREA', value: plate.areaM2 },
      NetVolume: { type: 'VOLUME', value: plate.volumeM3 },
    });
  }
  for (const [levelId, storey] of Array.from(storeys.entries())) {
    if (storey.elementRefs.length) ifc.step.add('IFCRELCONTAINEDINSPATIALSTRUCTURE', [ifc.guid(`contain:${levelId}`), '$', '$', '$', ifc.step.list(storey.elementRefs), ifc.ref(storey.entity)]);
  }

  const header = [
    'ISO-10303-21;', 'HEADER;', "FILE_DESCRIPTION(('ViewDefinition [DesignTransferView]'),'2;1');",
    "FILE_NAME('devisia-v15.ifc','1970-01-01T00:00:00',('Devisia'),('Devisia'),'Devisia V1.5','Devisia IFC exporter','');",
    `FILE_SCHEMA(('${IFC_SCHEMA}'));`, 'ENDSEC;', 'DATA;',
  ].join('\n');
  const text = `${header}\n${ifc.step.data()}\nENDSEC;\nEND-ISO-10303-21;\n`;
  const byteLength = new TextEncoder().encode(text).byteLength;
  if (byteLength > IFC_LIMITS.maxBytes || ifc.step.count() > IFC_LIMITS.maxEntities ||
      text.split('\n').some(line => line.length > IFC_LIMITS.maxLineLength)) {
    return { ok: false, issues: [{ code: 'IFC_EXPORT_LIMIT', message: 'L’export dépasse les limites déclarées.' }] };
  }
  return {
    ok: true,
    text,
    manifest: {
      schema: IFC_SCHEMA,
      profile: IFC_PROFILE,
      units: 'metre',
      modelRevision: model.revision,
      entityCount: ifc.step.count(),
      guidByElementId: Object.freeze({ ...ifc.guidByElementId }),
    },
  };
}
