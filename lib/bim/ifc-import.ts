import type { BimLevel, BimModel, BimSource, ModelOpening, ModelPlate, ModelWall, Point2, Point3 } from './types';
import { checkExchangeGeometry } from './ifc-geometry';
import {
  IFC_IGNORED_ENTITY_TYPES, IFC_LIMITS, IFC_PROFILE, IFC_SUPPORTED_ENTITY_TYPES,
  type IfcIgnoredEntity, type IfcImportResult, type IfcIssue,
} from './ifc-types';
import {
  decodeStepString, IFC_SCHEMA, parseRef, parseRefList, parseStepNumber, stableIfcGuid,
  splitStepArguments, type StepEntity, unwrapTyped,
} from './ifc-step';

type Vector3 = [number, number, number];
interface Transform { origin: Vector3; x: Vector3; y: Vector3; z: Vector3 }
interface SolidGeometry {
  lower: Point3[];
  upper: Point3[];
  extrusion: Vector3;
  depth: number;
  rectangle: { x: number; y: number } | null;
}
type Properties = Map<string, string | number>;
type Quantities = Map<string, number>;

const identity: Transform = { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const finite = (value: number) => Number.isFinite(value);
const close = (actual: number, expected: number, tolerance = 1e-6) =>
  Math.abs(actual - expected) <= Math.max(tolerance, Math.abs(expected) * 1e-7);
const round = (value: number, precision = 6) => Number(value.toFixed(precision));
const roundPoint3 = (value: Point3): Point3 => ({ x: round(value.x), y: round(value.y), z: round(value.z) });
const add = (a: Vector3, b: Vector3): Vector3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vector3, factor: number): Vector3 => [a[0] * factor, a[1] * factor, a[2] * factor];
const dot = (a: Vector3, b: Vector3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vector3, b: Vector3): Vector3 => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
function normalize(value: Vector3): Vector3 | null {
  const length = Math.hypot(...value);
  return finite(length) && length > 1e-12 ? scale(value, 1 / length) : null;
}
function point(transform: Transform, local: Vector3): Vector3 {
  return add(transform.origin, add(scale(transform.x, local[0]), add(scale(transform.y, local[1]), scale(transform.z, local[2]))));
}
function direction(transform: Transform, local: Vector3): Vector3 {
  return add(scale(transform.x, local[0]), add(scale(transform.y, local[1]), scale(transform.z, local[2])));
}
function combine(parent: Transform, local: Transform): Transform {
  return {
    origin: point(parent, local.origin),
    x: direction(parent, local.x), y: direction(parent, local.y), z: direction(parent, local.z),
  };
}

class ImportContext {
  readonly issues: IfcIssue[] = [];
  readonly ignored: IfcIgnoredEntity[] = [];
  readonly entities = new Map<number, StepEntity>();
  readonly properties = new Map<number, Properties>();
  readonly quantities = new Map<number, Quantities>();
  private readonly placementCache = new Map<number, Transform>();

  issue(code: string, message: string, stepId?: number, elementId?: string) {
    if (this.issues.length >= 50) return;
    this.issues.push({ code, message, ...(stepId ? { stepId } : {}), ...(elementId ? { elementId } : {}) });
  }
  entity(id: number | null, type?: string): StepEntity | null {
    if (id === null) return null;
    const entity = this.entities.get(id) ?? null;
    if (!entity || (type && entity.type !== type)) return null;
    return entity;
  }
  string(token: string): string | null { return decodeStepString(token.trim()); }
  number(token: string): number | null { return parseStepNumber(token.trim()); }
  vector(ref: number | null, dimensions: 2 | 3): Vector3 | null {
    const entity = this.entity(ref);
    if (!entity || !['IFCCARTESIANPOINT', 'IFCDIRECTION'].includes(entity.type) || entity.args.length !== 1) return null;
    const token = entity.args[0];
    if (!token.startsWith('(') || !token.endsWith(')')) return null;
    const args = splitStepArguments(token.slice(1, -1));
    if (!args || args.length !== dimensions) return null;
    const values = args.map(value => this.number(value));
    if (values.some(value => value === null)) return null;
    return [values[0]!, values[1]!, dimensions === 3 ? values[2]! : 0];
  }
  axis3(ref: number | null): Transform | null {
    const entity = this.entity(ref, 'IFCAXIS2PLACEMENT3D');
    if (!entity || entity.args.length !== 3) return null;
    const origin = this.vector(parseRef(entity.args[0]), 3);
    const z = entity.args[1] === '$' ? [0, 0, 1] as Vector3 : this.vector(parseRef(entity.args[1]), 3);
    const x = entity.args[2] === '$' ? [1, 0, 0] as Vector3 : this.vector(parseRef(entity.args[2]), 3);
    if (!origin || !z || !x) return null;
    const normalizedZ = normalize(z); const normalizedX = normalize(x);
    if (!normalizedZ || !normalizedX || Math.abs(dot(normalizedZ, normalizedX)) > 1e-7) return null;
    const y = normalize(cross(normalizedZ, normalizedX));
    return y ? { origin, x: normalizedX, y, z: normalizedZ } : null;
  }
  placement(ref: number | null, visiting = new Set<number>()): Transform | null {
    if (ref === null) return null;
    const cached = this.placementCache.get(ref); if (cached) return cached;
    if (visiting.has(ref) || visiting.size >= 16) return null;
    const entity = this.entity(ref, 'IFCLOCALPLACEMENT');
    if (!entity || entity.args.length !== 2) return null;
    visiting.add(ref);
    const local = this.axis3(parseRef(entity.args[1]));
    const parent = entity.args[0] === '$' ? identity : this.placement(parseRef(entity.args[0]), visiting);
    visiting.delete(ref);
    if (!local || !parent) return null;
    const result = combine(parent, local); this.placementCache.set(ref, result); return result;
  }
  axis2(ref: number | null): { origin: [number, number]; x: [number, number]; y: [number, number] } | null {
    const entity = this.entity(ref, 'IFCAXIS2PLACEMENT2D');
    if (!entity || entity.args.length !== 2) return null;
    const origin = this.vector(parseRef(entity.args[0]), 2);
    const refDirection = entity.args[1] === '$' ? [1, 0, 0] as Vector3 : this.vector(parseRef(entity.args[1]), 2);
    if (!origin || !refDirection) return null;
    const x = normalize(refDirection); if (!x) return null;
    return { origin: [origin[0], origin[1]], x: [x[0], x[1]], y: [-x[1], x[0]] };
  }
  profile(ref: number | null): { points: Point2[]; rectangle: { x: number; y: number } | null } | null {
    const entity = this.entity(ref); if (!entity) return null;
    if (entity.type === 'IFCRECTANGLEPROFILEDEF' && entity.args.length === 5) {
      const placement = this.axis2(parseRef(entity.args[2]));
      const x = this.number(entity.args[3]); const y = this.number(entity.args[4]);
      if (!placement || x === null || y === null || x <= 0 || y <= 0) return null;
      const corners: [number, number][] = [[-x / 2, -y / 2], [x / 2, -y / 2], [x / 2, y / 2], [-x / 2, y / 2]];
      return {
        points: corners.map(([u, v]) => ({
          x: placement.origin[0] + placement.x[0] * u + placement.y[0] * v,
          y: placement.origin[1] + placement.x[1] * u + placement.y[1] * v,
        })),
        rectangle: { x, y },
      };
    }
    if (entity.type === 'IFCARBITRARYCLOSEDPROFILEDEF' && entity.args.length === 3) {
      const polyline = this.entity(parseRef(entity.args[2]), 'IFCPOLYLINE');
      const refs = polyline?.args.length === 1 ? parseRefList(polyline.args[0]) : null;
      if (!refs || refs.length < 4 || refs.length > IFC_LIMITS.maxPolygonPoints + 1 || refs[0] !== refs[refs.length - 1]) return null;
      const points = refs.slice(0, -1).map(pointRef => this.vector(pointRef, 2));
      if (points.some(value => value === null)) return null;
      return { points: points.map(value => ({ x: value![0], y: value![1] })), rectangle: null };
    }
    return null;
  }
  solidForProduct(product: StepEntity): SolidGeometry | null {
    const productTransform = this.placement(parseRef(product.args[5]));
    const shape = this.entity(parseRef(product.args[6]), 'IFCPRODUCTDEFINITIONSHAPE');
    const reps = shape?.args.length === 3 ? parseRefList(shape.args[2]) : null;
    if (!productTransform || !reps || reps.length !== 1) return null;
    const representation = this.entity(reps[0], 'IFCSHAPEREPRESENTATION');
    const items = representation?.args.length === 4 ? parseRefList(representation.args[3]) : null;
    if (!representation || this.string(representation.args[1]) !== 'Body' || this.string(representation.args[2]) !== 'SweptSolid' || !items || items.length !== 1) return null;
    const solid = this.entity(items[0], 'IFCEXTRUDEDAREASOLID');
    if (!solid || solid.args.length !== 4) return null;
    const profile = this.profile(parseRef(solid.args[0]));
    const solidAxis = this.axis3(parseRef(solid.args[1]));
    const extrusionLocal = this.vector(parseRef(solid.args[2]), 3);
    const depth = this.number(solid.args[3]);
    if (!profile || !solidAxis || !extrusionLocal || depth === null || depth <= 0) return null;
    const transform = combine(productTransform, solidAxis);
    const extrusion = normalize(direction(transform, extrusionLocal));
    if (!extrusion) return null;
    const lower = profile.points.map(item => {
      const value = point(transform, [item.x, item.y, 0]); return { x: value[0], y: value[1], z: value[2] };
    });
    const upper = lower.map(item => ({
      x: item.x + extrusion[0] * depth, y: item.y + extrusion[1] * depth, z: item.z + extrusion[2] * depth,
    }));
    return { lower, upper, extrusion, depth, rectangle: profile.rectangle };
  }
}

function preflight(text: string, ctx: ImportContext): string[] | null {
  if (typeof text !== 'string' || text.length > IFC_LIMITS.maxBytes) {
    ctx.issue('IFC_INPUT_SIZE', 'Taille IFC hors limite.');
    return null;
  }
  const byteLength = new TextEncoder().encode(text).byteLength;
  if (byteLength === 0 || byteLength > IFC_LIMITS.maxBytes) {
    ctx.issue('IFC_INPUT_SIZE', `Taille IFC hors de la limite 1-${IFC_LIMITS.maxBytes} octets.`); return null;
  }
  if (text.includes('\0')) { ctx.issue('IFC_INPUT_NUL', 'Octet nul interdit.'); return null; }
  const lines = text.split(/\r?\n/);
  if (lines.length > IFC_LIMITS.maxLines || lines.some(line => line.length > IFC_LIMITS.maxLineLength)) {
    ctx.issue('IFC_INPUT_STRUCTURE_LIMIT', 'Nombre ou longueur de lignes hors limite.'); return null;
  }
  const headers = lines.filter(line => line.trim().startsWith('FILE_SCHEMA('));
  if (headers.length !== 1 || headers[0].trim() !== `FILE_SCHEMA(('${IFC_SCHEMA}'));`) {
    ctx.issue('IFC_SCHEMA_REFUSED', `Seul ${IFC_SCHEMA} est accepté.`); return null;
  }
  if (lines[0]?.trim() !== 'ISO-10303-21;' || lines[lines.length - 2]?.trim() !== 'END-ISO-10303-21;') {
    ctx.issue('IFC_ENVELOPE_INVALID', 'Enveloppe STEP incomplète.'); return null;
  }
  const dataIndex = lines.findIndex(line => line.trim() === 'DATA;');
  if (dataIndex < 0) { ctx.issue('IFC_DATA_MISSING', 'Section DATA absente.'); return null; }
  const dataEnd = lines.findIndex((line, index) => index > dataIndex && line.trim() === 'ENDSEC;');
  if (dataEnd !== lines.length - 3 || lines.at(-1) !== '' || lines[1] !== 'HEADER;' ||
      lines[dataIndex - 1] !== 'ENDSEC;' || !lines.slice(2, dataIndex - 1).includes(headers[0]) ||
      lines.filter(l => l.trim() === 'DATA;').length !== 1) {
    ctx.issue('IFC_DATA_MISSING', 'Une section DATA unique et complète est requise.'); return null;
  }
  return lines.slice(dataIndex + 1, dataEnd);
}

function parseEntities(lines: readonly string[], ctx: ImportContext) {
  const seen = new Set<number>();
  const arity: Record<string, number> = {
    IFCPROJECT: 9, IFCSITE: 14, IFCBUILDING: 12, IFCBUILDINGSTOREY: 10, IFCSPACE: 11,
    IFCSLAB: 9, IFCROOF: 9, IFCWALL: 9, IFCOPENINGELEMENT: 9,
    IFCRELVOIDSELEMENT: 6, IFCRELAGGREGATES: 6, IFCRELCONTAINEDINSPATIALSTRUCTURE: 6,
  };
  const counts = new Map<string, number>();
  for (const rawLine of lines) {
    if (ctx.issues.length >= 50) return;
    const raw = rawLine.trim(); if (!raw) continue;
    const match = /^#([1-9][0-9]*)=([A-Z][A-Z0-9_]*)\(([\s\S]*)\);$/.exec(raw);
    if (!match) { ctx.issue('IFC_ENTITY_SYNTAX', 'Une entité ne respecte pas le profil ligne par ligne.'); continue; }
    const id = Number(match[1]); const type = match[2]; const args = splitStepArguments(match[3]);
    if (!Number.isSafeInteger(id) || !args || seen.has(id) || (Object.hasOwn(arity, type) && args.length !== arity[type])) {
      ctx.issue('IFC_ENTITY_SYNTAX', 'Arguments invalides ou identifiant STEP dupliqué.', id); continue;
    }
    seen.add(id);
    if (seen.size > IFC_LIMITS.maxEntities) {
      ctx.issue('IFC_ENTITY_LIMIT', 'Nombre maximal d’entités dépassé.');
      return;
    }
    counts.set(type, (counts.get(type) ?? 0) + 1);
    if (IFC_IGNORED_ENTITY_TYPES.has(type)) {
      ctx.ignored.push({ stepId: id, type, reason: 'presentation-only' }); continue;
    }
    if (!IFC_SUPPORTED_ENTITY_TYPES.has(type)) { ctx.issue('IFC_ENTITY_REFUSED', `Entité hors sous-ensemble: ${type}.`, id); continue; }
    ctx.entities.set(id, { id, type, args, raw });
  }
  const count = (type: string) => counts.get(type) ?? 0;
  if (count('IFCBUILDINGSTOREY') > IFC_LIMITS.maxLevels || count('IFCSPACE') > IFC_LIMITS.maxRooms ||
      count('IFCWALL') > IFC_LIMITS.maxWalls || count('IFCOPENINGELEMENT') > IFC_LIMITS.maxOpenings ||
      count('IFCROOF') + count('IFCSLAB') > IFC_LIMITS.maxPlates) {
    ctx.issue('IFC_MODEL_LIMIT', 'Trop de niveaux ou d’objets dans la maquette.');
  }
}

function typedValue(token: string, ctx: ImportContext): string | number | null {
  const typed = unwrapTyped(token); if (!typed) return null;
  if (['IFCTEXT', 'IFCLABEL', 'IFCIDENTIFIER'].includes(typed.type)) return ctx.string(typed.value);
  if (['IFCREAL', 'IFCINTEGER', 'IFCLENGTHMEASURE', 'IFCAREAMEASURE', 'IFCVOLUMEMEASURE'].includes(typed.type)) return ctx.number(typed.value);
  return null;
}

function indexProperties(ctx: ImportContext) {
  const propertySets = new Map<number, Properties>();
  const quantitySets = new Map<number, Quantities>();
  for (const entity of Array.from(ctx.entities.values())) {
    if (entity.type === 'IFCPROPERTYSET' && entity.args.length === 5) {
      const refs = parseRefList(entity.args[4]); const properties = new Map<string, string | number>();
      if (!refs) { ctx.issue('IFC_PROPERTY_INVALID', 'Liste de propriétés invalide.', entity.id); continue; }
      for (const ref of refs) {
        const property = ctx.entity(ref, 'IFCPROPERTYSINGLEVALUE');
        if (!property || property.args.length !== 4) { ctx.issue('IFC_PROPERTY_INVALID', 'Propriété simple attendue.', ref); continue; }
        const name = ctx.string(property.args[0]); const value = typedValue(property.args[2], ctx);
        if (name === null || value === null || properties.has(name)) ctx.issue('IFC_PROPERTY_INVALID', 'Nom ou valeur de propriété invalide.', ref);
        else properties.set(name, value);
      }
      propertySets.set(entity.id, properties);
    }
    if (entity.type === 'IFCELEMENTQUANTITY' && entity.args.length === 6) {
      const refs = parseRefList(entity.args[5]); const quantities = new Map<string, number>();
      if (!refs) { ctx.issue('IFC_QUANTITY_INVALID', 'Liste de quantités invalide.', entity.id); continue; }
      for (const ref of refs) {
        const quantity = ctx.entity(ref);
        if (!quantity || !['IFCQUANTITYLENGTH', 'IFCQUANTITYAREA', 'IFCQUANTITYVOLUME'].includes(quantity.type) || quantity.args.length !== 5) {
          ctx.issue('IFC_QUANTITY_INVALID', 'Quantité hors contrat.', ref); continue;
        }
        const name = ctx.string(quantity.args[0]); const value = ctx.number(quantity.args[3]);
        const type = name === 'NetVolume' ? 'IFCQUANTITYVOLUME'
          : ['NetFloorArea','GrossArea','NetArea','ProjectedArea','Area'].includes(name ?? '') ? 'IFCQUANTITYAREA'
            : ['Height','Length','Width','Thickness'].includes(name ?? '') ? 'IFCQUANTITYLENGTH' : null;
        if (name === null || value === null || value < 0 || quantities.has(name) ||
            quantity.args[2] !== '$' || quantity.type !== type)
          ctx.issue('IFC_QUANTITY_INVALID', 'Nom, unité, dimension ou valeur de quantité invalide.', ref);
        else quantities.set(name, value);
      }
      quantitySets.set(entity.id, quantities);
    }
  }
  for (const relation of Array.from(ctx.entities.values()).filter(entity => entity.type === 'IFCRELDEFINESBYPROPERTIES')) {
    if (relation.args.length !== 6) { ctx.issue('IFC_RELATION_INVALID', 'Relation de propriétés invalide.', relation.id); continue; }
    const targets = parseRefList(relation.args[4]); const definition = parseRef(relation.args[5]);
    if (!targets || targets.length !== 1 || !ctx.entities.has(targets[0]) || definition === null) {
      ctx.issue('IFC_RELATION_INVALID', 'Cible de propriétés invalide.', relation.id); continue;
    }
    const properties = propertySets.get(definition); const quantities = quantitySets.get(definition);
    if (properties) {
      if (ctx.properties.has(targets[0])) ctx.issue('IFC_PROPERTY_DUPLICATE', 'Plusieurs Pset Devisia sur un même objet.', targets[0]);
      else ctx.properties.set(targets[0], properties);
    } else if (quantities) {
      if (ctx.quantities.has(targets[0])) ctx.issue('IFC_QUANTITY_DUPLICATE', 'Plusieurs jeux de quantités sur un même objet.', targets[0]);
      else ctx.quantities.set(targets[0], quantities);
    } else ctx.issue('IFC_PROPERTY_INVALID', 'Définition de propriétés inconnue.', relation.id);
  }
}

function requiredString(properties: Properties | undefined, name: string, ctx: ImportContext, stepId: number, maxLength: number = IFC_LIMITS.maxTextLength): string | null {
  const value = properties?.get(name);
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    ctx.issue('IFC_METADATA_REQUIRED', `Propriété texte ${name} absente.`, stepId); return null;
  }
  return value;
}
function requiredNumber(properties: Properties | undefined, name: string, ctx: ImportContext, stepId: number): number | null {
  const value = properties?.get(name);
  if (typeof value !== 'number' || !finite(value)) { ctx.issue('IFC_METADATA_REQUIRED', `Propriété numérique ${name} absente.`, stepId); return null; }
  return value;
}
function requiredQuantity(quantities: Quantities | undefined, name: string, expected: number, ctx: ImportContext, stepId: number): number | null {
  const value = quantities?.get(name);
  if (typeof value !== 'number' || !close(value, expected)) {
    ctx.issue('IFC_QUANTITY_MISMATCH', `${name} ne correspond pas à la géométrie.`, stepId); return null;
  }
  return value;
}
function parsePointJson(value: string | null): Point2 | null {
  if (value === null) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== 'object' || parsed === null || !('x' in parsed) || !('y' in parsed)) return null;
    const point = parsed as { x: unknown; y: unknown };
    return typeof point.x === 'number' && typeof point.y === 'number' && finite(point.x) && finite(point.y) ? { x: point.x, y: point.y } : null;
  } catch { return null; }
}
function parseContourJson(value: string | null): Point2[] | null {
  if (value === null) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed) || parsed.length < 4 || parsed.length > IFC_LIMITS.maxPolygonPoints + 1) return null;
    const points = parsed.map(item => parsePointJson(JSON.stringify(item)));
    return points.some(item => item === null) ? null : points as Point2[];
  } catch { return null; }
}

function parseSources(value: string, ctx: ImportContext, stepId: number): BimSource[] | null {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed) || parsed.length > IFC_LIMITS.maxSources) throw new Error('array');
    const sources: BimSource[] = [];
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null) throw new Error('object');
      const source = item as Record<string, unknown>;
      const anchor = parsePointJson(JSON.stringify(source.anchor)); const originM = parsePointJson(JSON.stringify(source.originM));
      if (![source.id, source.versionId, source.digest, source.label].every(value => typeof value === 'string') ||
        !Number.isInteger(source.page) || !['pdf-pt', 'mm', 'm'].includes(String(source.unit)) || !anchor || !originM ||
        typeof source.rotationDeg !== 'number' || !finite(source.rotationDeg)) throw new Error('fields');
      const parseCalibration = (candidate: unknown) => {
        if (candidate === null) return null;
        if (typeof candidate !== 'object' || candidate === null) throw new Error('calibration');
        const fields = candidate as Record<string, unknown>;
        const a = parsePointJson(JSON.stringify(fields.a)); const b = parsePointJson(JSON.stringify(fields.b));
        if (!a || !b || typeof fields.metres !== 'number' || !finite(fields.metres) || fields.metres <= 0) throw new Error('calibration');
        return { a, b, metres: fields.metres };
      };
      const parseControl = (candidate: unknown) => {
        if (candidate === null) return null;
        if (typeof candidate !== 'object' || candidate === null) throw new Error('control');
        const fields = candidate as Record<string, unknown>;
        const calibration = parseCalibration(candidate);
        if (!calibration || typeof fields.toleranceM !== 'number' || !finite(fields.toleranceM) || fields.toleranceM < 0) throw new Error('control');
        return { ...calibration, toleranceM: fields.toleranceM };
      };
      sources.push({
        id: source.id as string, versionId: source.versionId as string, page: source.page as number,
        digest: source.digest as string, label: source.label as string, unit: source.unit as BimSource['unit'],
        scale: parseCalibration(source.scale), control: parseControl(source.control),
        anchor, originM, rotationDeg: source.rotationDeg,
      });
    }
    return sources;
  } catch {
    ctx.issue('IFC_SOURCES_INVALID', 'La provenance des sources est invalide.', stepId); return null;
  }
}

function polygonArea2(points: readonly Point3[]) {
  return Math.abs(points.reduce((sum, item, index) => {
    const next = points[(index + 1) % points.length]; return sum + item.x * next.y - next.x * item.y;
  }, 0)) / 2;
}
function polygonArea3(points: readonly Point3[]) {
  let vector: Vector3 = [0, 0, 0];
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index]; const b = points[(index + 1) % points.length];
    vector = add(vector, cross([a.x, a.y, a.z], [b.x, b.y, b.z]));
  }
  return Math.hypot(...vector) / 2;
}

const rootEntityTypes = new Set([
  'IFCBUILDING', 'IFCBUILDINGSTOREY', 'IFCELEMENTQUANTITY', 'IFCOPENINGELEMENT',
  'IFCPROJECT', 'IFCPROPERTYSET', 'IFCRELAGGREGATES', 'IFCRELCONTAINEDINSPATIALSTRUCTURE',
  'IFCRELDEFINESBYPROPERTIES', 'IFCRELVOIDSELEMENT', 'IFCROOF', 'IFCSITE', 'IFCSLAB',
  'IFCSPACE', 'IFCWALL',
]);

function validateCoreContract(ctx: ImportContext, project: StepEntity) {
  const guidPattern = /^[0-3][0-9A-Za-z_$]{21}$/;
  const guids = new Set<string>();
  for (const entity of Array.from(ctx.entities.values()).filter(item => rootEntityTypes.has(item.type))) {
    const guid = entity.args.length ? ctx.string(entity.args[0]) : null;
    if (!guid || !guidPattern.test(guid) || guids.has(guid)) ctx.issue('IFC_GUID_INVALID', 'GUID IFC absent, invalide ou dupliqué.', entity.id);
    else guids.add(guid);
  }
  if (project.args.length !== 9) {
    ctx.issue('IFC_PROJECT_INVALID', 'Signature IfcProject invalide.', project.id); return;
  }
  const assignment = ctx.entity(parseRef(project.args[8]), 'IFCUNITASSIGNMENT');
  const unitRefs = assignment?.args.length === 1 ? parseRefList(assignment.args[0]) : null;
  if (!unitRefs || unitRefs.length !== 4) {
    ctx.issue('IFC_UNITS_REFUSED', 'Les quatre unités SI déclarées sont requises.', assignment?.id); return;
  }
  const signatures = new Set(unitRefs.map(ref => {
    const unit = ctx.entity(ref, 'IFCSIUNIT');
    return unit?.args.length === 4 ? unit.args.join(',') : '';
  }));
  const expected = [
    '*,.LENGTHUNIT.,$,.METRE.', '*,.AREAUNIT.,$,.SQUARE_METRE.',
    '*,.VOLUMEUNIT.,$,.CUBIC_METRE.', '*,.PLANEANGLEUNIT.,$,.RADIAN.',
  ];
  if (signatures.size !== expected.length || expected.some(signature => !signatures.has(signature))) {
    ctx.issue('IFC_UNITS_REFUSED', 'Seules les unités SI m, m², m³ et radian sont acceptées.', assignment?.id);
  }
}

/** Validate the actual IFC relation graph independently of the mirrored business keys. */
function checkSpatialLinks(ctx: ImportContext, project: StepEntity) {
  const parent = new Map<number, number>();
  const entries = Array.from(ctx.entities.values());
  const sites = entries.filter(e => e.type === 'IFCSITE');
  const buildings = entries.filter(e => e.type === 'IFCBUILDING');
  if (sites.length !== 1 || buildings.length !== 1) {
    ctx.issue('IFC_SPATIAL_GRAPH', 'Un site et un bâtiment uniques sont requis.');
    return;
  }
  const storeys = new Map<string, number>();
  for (const e of entries) {
    if (e.type === 'IFCBUILDINGSTOREY') {
      const id = ctx.properties.get(e.id)?.get('DevisiaId');
      if (typeof id === 'string') storeys.set(id, e.id);
    }
    const aggregate = e.type === 'IFCRELAGGREGATES';
    if (!aggregate && e.type !== 'IFCRELCONTAINEDINSPATIALSTRUCTURE') continue;
    const container = parseRef(e.args[aggregate ? 4 : 5]);
    const children = parseRefList(e.args[aggregate ? 5 : 4]);
    if (container === null || !ctx.entities.has(container) || !children?.length) {
      ctx.issue('IFC_SPATIAL_GRAPH', 'Relation spatiale vide ou incomplète.', e.id);
      continue;
    }
    for (const child of children) {
      const type = ctx.entities.get(child)?.type ?? '';
      if (parent.has(child) || !(aggregate
        ? ['IFCSITE','IFCBUILDING','IFCBUILDINGSTOREY','IFCSPACE']
        : ['IFCWALL','IFCSLAB','IFCROOF']).includes(type)) {
        ctx.issue('IFC_SPATIAL_GRAPH', 'Objet inconnu, multiple ou mal rattaché.', e.id);
      }
      parent.set(child, container);
    }
  }
  const roles: Record<string, string> = { IFCBUILDINGSTOREY: 'level', IFCSPACE: 'room',
    IFCWALL: 'wall', IFCOPENINGELEMENT: 'opening', IFCSLAB: 'plate', IFCROOF: 'plate' };
  const idSet = new Set<string>();
  for (const e of entries) {
    if (e.type === 'IFCSITE' || e.type === 'IFCBUILDING') {
      if (parent.get(e.id) !== (e.type === 'IFCSITE' ? project.id : sites[0].id))
        ctx.issue('IFC_SPATIAL_GRAPH', 'Rattachement du site ou du bâtiment absent.', e.id);
      continue;
    }
    if (!Object.hasOwn(roles, e.type)) continue;
    const props = ctx.properties.get(e.id);
    const id = props?.get('DevisiaId');
    if (typeof id !== 'string' || idSet.has(id) || id === '__proto__' ||
        ctx.string(e.args[0]) !== stableIfcGuid(roles[e.type] + ':' + id)) {
      ctx.issue('IFC_IDENTITY', 'Identifiant métier ou GUID incompatible avec le profil.', e.id);
      continue;
    }
    idSet.add(id);
    if (e.type === 'IFCOPENINGELEMENT') continue;
    const expected = e.type === 'IFCBUILDINGSTOREY' ? buildings[0].id : storeys.get(String(props?.get('LevelId')));
    if (!expected || parent.get(e.id) !== expected)
      ctx.issue('IFC_SPATIAL_GRAPH', 'Le niveau déclaré et le rattachement spatial diffèrent.', e.id);
  }
}

/** A survey segment describes the exterior edge. A void extends 10 mm on both sides. */
function rectangularPrismMatches(solid: SolidGeometry, placement: Transform, thickness: number, bleed = 0) {
  if (!solid.rectangle || !close(solid.rectangle.y, thickness + bleed * 2) ||
      !close(placement.z[2], 1) || !close(solid.extrusion[2], 1)) return false;
  const length = solid.rectangle.x;
  const corners = [[0, -bleed], [length, -bleed], [length, thickness + bleed], [0, thickness + bleed]];
  return corners.every(([x, y], i) => {
    const expected = point(placement, [x, y, 0]);
    const actual = solid.lower[i];
    return close(actual.x, expected[0]) && close(actual.y, expected[1]) && close(actual.z, expected[2]);
  });
}

function reconstruct(ctx: ImportContext): BimModel | null {
  const project = Array.from(ctx.entities.values()).filter(entity => entity.type === 'IFCPROJECT');
  if (project.length !== 1) { ctx.issue('IFC_PROJECT_COUNT', 'Un projet IFC unique est requis.'); return null; }
  validateCoreContract(ctx, project[0]);
  checkSpatialLinks(ctx, project[0]);
  if (ctx.issues.length) return null;
  const projectProperties = ctx.properties.get(project[0].id);
  const profile = requiredString(projectProperties, 'Profile', ctx, project[0].id);
  const revision = requiredNumber(projectProperties, 'ModelRevision', ctx, project[0].id);
  const sourcesJson = requiredString(projectProperties, 'SourcesJson', ctx, project[0].id, IFC_LIMITS.maxLineLength);
  if (profile !== IFC_PROFILE) ctx.issue('IFC_PROFILE_REFUSED', `Profil requis: ${IFC_PROFILE}.`, project[0].id);
  const sources = sourcesJson === null ? null : parseSources(sourcesJson, ctx, project[0].id);

  const levels: BimLevel[] = [];
  const levelById = new Map<string, BimLevel>();
  for (const storey of Array.from(ctx.entities.values()).filter(entity => entity.type === 'IFCBUILDINGSTOREY')) {
    const props = ctx.properties.get(storey.id);
    const id = requiredString(props, 'DevisiaId', ctx, storey.id); const height = requiredNumber(props, 'HeightM', ctx, storey.id);
    const label = ctx.string(storey.args[2]); const elevation = storey.args.length === 10 ? ctx.number(storey.args[9]) : null;
    const placement = storey.args.length === 10 ? ctx.placement(parseRef(storey.args[5])) : null;
    const guid = ctx.string(storey.args[0]);
    if (id === null || height === null || label === null || elevation === null || guid === null || !placement ||
      !close(placement.origin[0], 0) || !close(placement.origin[1], 0) || !close(placement.origin[2], elevation) || levelById.has(id)) {
      ctx.issue('IFC_LEVEL_INVALID', 'Niveau invalide ou dupliqué.', storey.id); continue;
    }
    const level = { id, label, elevationM: elevation, heightM: height };
    levels.push(level); levelById.set(id, level);
  }
  levels.sort((a, b) => a.elevationM - b.elevationM || a.id.localeCompare(b.id));

  const voidParent = new Map<number, number>();
  for (const relation of Array.from(ctx.entities.values()).filter(entity => entity.type === 'IFCRELVOIDSELEMENT')) {
    if (relation.args.length !== 6) { ctx.issue('IFC_VOID_RELATION', 'Relation de percement invalide.', relation.id); continue; }
    const wall = parseRef(relation.args[4]); const opening = parseRef(relation.args[5]);
    if (wall === null || opening === null || voidParent.has(opening) ||
        !ctx.entity(wall, 'IFCWALL') || !ctx.entity(opening, 'IFCOPENINGELEMENT'))
      ctx.issue('IFC_VOID_RELATION', 'Ouverture sans parent unique.', relation.id);
    else voidParent.set(opening, wall);
  }

  const wallByStep = new Map<number, ModelWall>();
  const walls: ModelWall[] = [];
  for (const entity of Array.from(ctx.entities.values()).filter(item => item.type === 'IFCWALL')) {
    const props = ctx.properties.get(entity.id); const quantities = ctx.quantities.get(entity.id);
    const id = requiredString(props, 'DevisiaId', ctx, entity.id); const levelId = requiredString(props, 'LevelId', ctx, entity.id);
    const sourceId = requiredString(props, 'SourceId', ctx, entity.id); const measurementId = requiredString(props, 'MeasurementId', ctx, entity.id);
    const kind = requiredString(props, 'Kind', ctx, entity.id); const label = ctx.string(entity.args[2]); const guid = ctx.string(entity.args[0]);
    const sourceA = parsePointJson(requiredString(props, 'SourceAJson', ctx, entity.id)); const sourceB = parsePointJson(requiredString(props, 'SourceBJson', ctx, entity.id));
    const solid = ctx.solidForProduct(entity); const placement = ctx.placement(parseRef(entity.args[5]));
    if (!id || !levelId || !sourceId || !measurementId || !label || !guid || !sourceA || !sourceB || !solid?.rectangle || !placement || !['wall', 'partition'].includes(kind ?? '') || !levelById.has(levelId)) {
      ctx.issue('IFC_WALL_INVALID', 'Mur hors du profil géométrique.', entity.id, id ?? undefined); continue;
    }
    const length = solid.rectangle.x; const thickness = solid.rectangle.y; const height = solid.depth;
    if (!rectangularPrismMatches(solid, placement, thickness))
      ctx.issue('IFC_WALL_INVALID', 'Solide décalé par rapport au mur.', entity.id);
    const start = { x: placement.origin[0], y: placement.origin[1], z: placement.origin[2] };
    const end = { x: start.x + placement.x[0] * length, y: start.y + placement.x[1] * length, z: start.z + placement.x[2] * length };
    const gross = length * height;
    const netQuantity = quantities?.get('NetArea'); const volumeQuantity = quantities?.get('NetVolume');
    requiredQuantity(quantities, 'Length', length, ctx, entity.id); requiredQuantity(quantities, 'Height', height, ctx, entity.id);
    requiredQuantity(quantities, 'Width', thickness, ctx, entity.id); requiredQuantity(quantities, 'GrossArea', gross, ctx, entity.id);
    if (netQuantity === undefined || volumeQuantity === undefined) ctx.issue('IFC_QUANTITY_MISMATCH', 'Quantités nettes de mur absentes.', entity.id);
    const wall: ModelWall = {
      id, levelId, sourceId, measurementId, label, kind: kind as ModelWall['kind'], a: sourceA, b: sourceB,
      thicknessM: thickness, start: roundPoint3(start), end: roundPoint3(end), lengthM: round(length), heightM: round(height), grossAreaM2: round(gross),
      netAreaM2: netQuantity ?? 0, volumeM3: volumeQuantity ?? 0,
    };
    walls.push(wall); wallByStep.set(entity.id, wall);
  }

  const openings: ModelOpening[] = [];
  const voidAreas = new Map<string, number>();
  for (const entity of Array.from(ctx.entities.values()).filter(item => item.type === 'IFCOPENINGELEMENT')) {
    const props = ctx.properties.get(entity.id); const quantities = ctx.quantities.get(entity.id);
    const id = requiredString(props, 'DevisiaId', ctx, entity.id); const levelId = requiredString(props, 'LevelId', ctx, entity.id);
    const sourceId = requiredString(props, 'SourceId', ctx, entity.id); const measurementId = requiredString(props, 'MeasurementId', ctx, entity.id);
    const kind = requiredString(props, 'Kind', ctx, entity.id); const wallId = requiredString(props, 'WallId', ctx, entity.id);
    const label = ctx.string(entity.args[2]); const guid = ctx.string(entity.args[0]); const solid = ctx.solidForProduct(entity);
    const placement = ctx.placement(parseRef(entity.args[5])); const parentStep = voidParent.get(entity.id); const wall = parentStep ? wallByStep.get(parentStep) : undefined;
    if (!id || !levelId || !sourceId || !measurementId || !kind || !wallId || !label || !guid || !solid?.rectangle || !placement || !wall || wall.id !== wallId || wall.levelId !== levelId || !['door', 'window'].includes(kind)) {
      ctx.issue('IFC_OPENING_INVALID', 'Ouverture ou relation de percement invalide.', entity.id, id ?? undefined); continue;
    }
    const width = solid.rectangle.x; const height = solid.depth; const area = width * height;
    const wallDirection: Vector3 = [(wall.end.x - wall.start.x) / wall.lengthM, (wall.end.y - wall.start.y) / wall.lengthM, (wall.end.z - wall.start.z) / wall.lengthM];
    if (!rectangularPrismMatches(solid, placement, wall.thicknessM, .01) || !close(dot(wallDirection, placement.x), 1))
      ctx.issue('IFC_OPENING_INVALID', 'Le percement ne traverse pas le mur de référence.', entity.id);
    const offset = dot([placement.origin[0] - wall.start.x, placement.origin[1] - wall.start.y, placement.origin[2] - wall.start.z], wallDirection);
    const sill = placement.origin[2] - wall.start.z;
    requiredQuantity(quantities, 'Width', width, ctx, entity.id); requiredQuantity(quantities, 'Height', height, ctx, entity.id); requiredQuantity(quantities, 'Area', area, ctx, entity.id);
    const opening: ModelOpening = {
      id, levelId, sourceId, measurementId, label, kind: kind as ModelOpening['kind'], wallId,
      offsetM: round(offset), sillM: round(sill), widthM: round(width), heightM: round(height),
      start: roundPoint3({ x: placement.origin[0], y: placement.origin[1], z: placement.origin[2] }),
      end: roundPoint3({ x: placement.origin[0] + wallDirection[0] * width, y: placement.origin[1] + wallDirection[1] * width, z: placement.origin[2] + wallDirection[2] * width }),
      areaM2: round(area),
    };
    openings.push(opening);
    voidAreas.set(wallId, (voidAreas.get(wallId) ?? 0) + opening.areaM2);
  }
  for (const [stepId, wall] of Array.from(wallByStep.entries())) {
    const openingArea = voidAreas.get(wall.id) ?? 0;
    const expectedNet = wall.grossAreaM2 - openingArea;
    if (!close(wall.netAreaM2, expectedNet) || !close(wall.volumeM3, expectedNet * wall.thicknessM)) ctx.issue('IFC_WALL_NET_MISMATCH', 'Surface ou volume net du mur incohérent avec ses ouvertures.', stepId, wall.id);
  }

  const rooms: BimModel['rooms'] = [];
  for (const entity of Array.from(ctx.entities.values()).filter(item => item.type === 'IFCSPACE')) {
    const props = ctx.properties.get(entity.id); const quantities = ctx.quantities.get(entity.id); const solid = ctx.solidForProduct(entity);
    const id = requiredString(props, 'DevisiaId', ctx, entity.id); const levelId = requiredString(props, 'LevelId', ctx, entity.id);
    const sourceId = requiredString(props, 'SourceId', ctx, entity.id); const measurementId = requiredString(props, 'MeasurementId', ctx, entity.id);
    const sourceLabel = requiredString(props, 'SourceLabel', ctx, entity.id); const label = ctx.string(entity.args[2]); const guid = ctx.string(entity.args[0]);
    const level = levelId ? levelById.get(levelId) : undefined;
    const sourceContour = parseContourJson(requiredString(props, 'SourceContourJson', ctx, entity.id, IFC_LIMITS.maxLineLength));
    if (!id || !levelId || !sourceId || !measurementId || !sourceLabel || !label || !guid || !solid || solid.rectangle || !level ||
        !sourceContour || !close(solid.extrusion[2], 1) || solid.lower.some(p => !close(p.z, level.elevationM))) {
      ctx.issue('IFC_ROOM_INVALID', 'Pièce hors du profil géométrique.', entity.id, id ?? undefined); continue;
    }
    const area = polygonArea2(solid.lower); const volume = area * solid.depth;
    requiredQuantity(quantities, 'Height', solid.depth, ctx, entity.id); requiredQuantity(quantities, 'NetFloorArea', area, ctx, entity.id); requiredQuantity(quantities, 'NetVolume', volume, ctx, entity.id);
    rooms.push({
      id, levelId, sourceId, measurementId, label, sourceContour, level: levelId, levelElevationMeters: level.elevationM,
      heightMeters: round(solid.depth), areaSquareMeters: round(area), volumeCubicMeters: round(volume),
      footprintMeters: solid.lower.map(item => ({ x: round(item.x), y: round(item.y) })), sourceLabel,
      calculatedAreaSquareMeters: round(area), calculatedVolumeCubicMeters: round(volume),
      ...(typeof props?.get('VolumeMeasurementId') === 'string' ? { volumeMeasurementId: props.get('VolumeMeasurementId') as string } : {}),
    });
  }

  const plates: ModelPlate[] = [];
  for (const entity of Array.from(ctx.entities.values()).filter(item => item.type === 'IFCSLAB' || item.type === 'IFCROOF')) {
    const props = ctx.properties.get(entity.id); const quantities = ctx.quantities.get(entity.id); const solid = ctx.solidForProduct(entity);
    const id = requiredString(props, 'DevisiaId', ctx, entity.id); const levelId = requiredString(props, 'LevelId', ctx, entity.id);
    const sourceId = requiredString(props, 'SourceId', ctx, entity.id); const measurementId = requiredString(props, 'MeasurementId', ctx, entity.id);
    const kind = requiredString(props, 'Kind', ctx, entity.id); const label = ctx.string(entity.args[2]); const guid = ctx.string(entity.args[0]);
    const contour = parseContourJson(requiredString(props, 'SourceContourJson', ctx, entity.id, IFC_LIMITS.maxLineLength));
    const zM = requiredNumber(props, 'ZM', ctx, entity.id); const slopeX = requiredNumber(props, 'SlopeX', ctx, entity.id); const slopeY = requiredNumber(props, 'SlopeY', ctx, entity.id);
    if (!id || !levelId || !sourceId || !measurementId || !kind || !label || !guid || !contour || zM === null || slopeX === null || slopeY === null || !solid || solid.rectangle || !levelById.has(levelId) || !['slab', 'floor', 'roof'].includes(kind)) {
      ctx.issue('IFC_PLATE_INVALID', 'Plaque hors du profil géométrique.', entity.id, id ?? undefined); continue;
    }
    if ((kind === 'roof') !== (entity.type === 'IFCROOF') || !close(solid.extrusion[2], 1)) {
      ctx.issue('IFC_PLATE_INVALID', 'Type de plaque ou extrusion hors profil.', entity.id);
    }
    const projectedArea = polygonArea2(solid.upper); const area = polygonArea3(solid.upper);
    const verticalThickness = solid.upper.reduce((sum, item, index) => sum + item.z - solid.lower[index].z, 0) / solid.upper.length;
    const volume = projectedArea * verticalThickness;
    requiredQuantity(quantities, 'Thickness', verticalThickness, ctx, entity.id); requiredQuantity(quantities, 'ProjectedArea', projectedArea, ctx, entity.id);
    requiredQuantity(quantities, 'GrossArea', area, ctx, entity.id); requiredQuantity(quantities, 'NetVolume', volume, ctx, entity.id);
    for (const item of solid.upper) {
      const expectedZ = solid.upper[0].z + slopeX * (item.x - solid.upper[0].x) + slopeY * (item.y - solid.upper[0].y);
      if (!close(item.z, expectedZ)) ctx.issue('IFC_PLATE_SLOPE_MISMATCH', 'La face ne correspond pas à la pente déclarée.', entity.id, id);
    }
    plates.push({
      id, levelId, sourceId, measurementId, label, kind: kind as ModelPlate['kind'], contour, zM,
      thicknessM: round(verticalThickness), slope: { x: slopeX, y: slopeY }, top: solid.upper.map(roundPoint3),
      projectedAreaM2: round(projectedArea), areaM2: round(area), volumeM3: round(volume),
    });
  }

  if (!sources || revision === null || !Number.isInteger(revision) || revision < 1 || ctx.issues.length) return null;
  return { revision, sources, levels, rooms, walls, openings, plates };
}

export function importIfc43(text: string): IfcImportResult {
  const ctx = new ImportContext();
  const lines = preflight(text, ctx);
  if (!lines) return { ok: false, issues: ctx.issues, ignoredEntities: ctx.ignored };
  parseEntities(lines, ctx);
  if (!ctx.issues.length) indexProperties(ctx);
  const model = ctx.issues.length ? null : reconstruct(ctx);
  if (!model || ctx.issues.length) return { ok: false, issues: ctx.issues, ignoredEntities: ctx.ignored };
  const issues = checkExchangeGeometry(model);
  if (issues.length) return { ok: false, issues, ignoredEntities: ctx.ignored };
  const guidByElementId: Record<string, string> = Object.create(null);
  for (const entity of Array.from(ctx.entities.values())) {
    const id = ctx.properties.get(entity.id)?.get('DevisiaId'); const guid = entity.args.length ? ctx.string(entity.args[0]) : null;
    if (typeof id === 'string' && guid) guidByElementId[id] = guid;
  }
  return {
    ok: true,
    model,
    ignoredEntities: ctx.ignored,
    manifest: {
      schema: IFC_SCHEMA,
      profile: IFC_PROFILE,
      units: 'metre',
      modelRevision: model.revision,
      entityCount: ctx.entities.size + ctx.ignored.length,
      guidByElementId: Object.freeze(guidByElementId),
    },
  };
}
