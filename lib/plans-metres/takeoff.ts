import { releasePdfPage, renderWithProgress } from './pdf-render';
import { calculateArea, calculateLength, clampPoint } from './geometry';
import { createProgressiveContourSelector, isSimpleContour, pointInContour } from './takeoff-contour';
import { associateDimensionToContour, type SpatialContour } from './spatial-association';
import type { NormalizedPoint } from './types';

export type TakeoffMethod = 'explicit_dimension' | 'vector_geometry' | 'derived' | 'manual_required';
export type TakeoffStatus = 'proposed' | 'blocked';

export interface TakeoffBounds { x: number; y: number; width: number; height: number }
export interface TakeoffTextRun { text: string; bounds: TakeoffBounds; confidence?: number }
export interface TakeoffVectorPath { bounds: TakeoffBounds; closed: boolean; vertices: NormalizedPoint[] }
export interface TakeoffPageSize { width: number; height: number; unit: 'pt' | 'px' }

export interface TakeoffInput {
  documentId: string;
  versionId: string;
  page: number;
  pageSize: TakeoffPageSize;
  textRuns: TakeoffTextRun[];
  vectorPaths?: TakeoffVectorPath[];
  unsupportedPaths?: number;
  partialPaths?: number;
  filteredPaths?: number;
  duplicatePaths?: number;
}

export interface TakeoffSource {
  documentId: string;
  documentVersionId: string;
  page: number;
  normalizedPoints: Array<{ x: number; y: number }>;
  bounds?: TakeoffBounds;
  scale?: { denominator: number; metersPerPoint: number; validated: false };
  excerpt?: string;
}

export interface TakeoffFact {
  id: string;
  type: 'document_type' | 'plan_number' | 'revision' | 'level' | 'unit' | 'scale' | 'room' | 'height' | 'opening' | 'dimension' | 'altitude' | 'angle' | 'surface' | 'element' | 'material' | 'project_surface';
  label: string;
  value: string | number;
  unit?: string;
  confidence: number;
  status: TakeoffStatus;
  source: TakeoffSource;
  hypotheses: string[];
}

export interface TakeoffMeasurement {
  id: string;
  lot: string;
  label: string;
  kind: 'length' | 'area' | 'count' | 'volume';
  quantity: number;
  exactQuantity?: number;
  heightMeters?: number;
  unit: 'm' | 'm²' | 'm³' | 'u';
  method: TakeoffMethod;
  confidence: number;
  status: TakeoffStatus;
  source: TakeoffSource;
  assumptions: string[];
  gross?: number;
  deductions?: number;
  net?: number;
}

export interface TakeoffMissingData { code: string; message: string; requiredFor: string[] }
export interface TakeoffContradiction { factIds: string[]; message: string; affectedMeasurementIds?: string[] }
export interface TakeoffAnalysis {
  facts: TakeoffFact[];
  measurements: TakeoffMeasurement[];
  missingData: TakeoffMissingData[];
  contradictions: TakeoffContradiction[];
}

type ScaleReading = { denominator: number; metersPerPoint: number; run: TakeoffTextRun };
type AffineMatrix = [number, number, number, number, number, number];
const roomNames = /^(séjour|salon|cuisine|chambre(?:\s+\d+)?|bureau|atelier|garage|salle de bains|sdb|cellier|entrée|entree|dégagement|degagement|wc)$/iu;
const round = (value: number, precision = 3) => Number(value.toFixed(precision));
const normalizeLabel = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const center = (bounds: TakeoffBounds) => ({ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 });
const contains = (outer: TakeoffBounds, inner: TakeoffBounds) => {
  const point = center(inner);
  return point.x >= outer.x && point.x <= outer.x + outer.width && point.y >= outer.y && point.y <= outer.y + outer.height;
};
const points = (bounds: TakeoffBounds) => [
  { x: bounds.x, y: bounds.y },
  { x: bounds.x + bounds.width, y: bounds.y },
  { x: bounds.x + bounds.width, y: bounds.y + bounds.height },
  { x: bounds.x, y: bounds.y + bounds.height },
];
const safeId = (...parts: Array<string | number>) => parts.join('-').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function source(input: TakeoffInput, bounds: TakeoffBounds, excerpt?: string, scale?: ScaleReading): TakeoffSource {
  return {
    documentId: input.documentId,
    documentVersionId: input.versionId,
    page: input.page,
    normalizedPoints: points(bounds),
    bounds,
    scale: scale ? { denominator: scale.denominator, metersPerPoint: scale.metersPerPoint, validated: false } : undefined,
    excerpt,
  };
}

function findScales(runs: TakeoffTextRun[]): ScaleReading[] {
  return runs.flatMap((run) => {
    const readings: ScaleReading[] = [];
    const pattern = /(?:échelle|echelle|éch|ech|scale)\.?\s*(?:du\s+dessin\s*)?[:=]?\s*1\s*[:/]\s*(\d{1,5})\s*°?/giu;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(run.text)) !== null) {
      const denominator = Number(match[1]);
      if (denominator >= 5 && denominator <= 5000) readings.push({
        denominator, metersPerPoint: denominator * 0.0254 / 72, run,
      });
    }
    return readings;
  });
}

function hasInvalidScale(runs: TakeoffTextRun[]) {
  const pattern = /(?:échelle|echelle|éch|ech|scale)\.?\s*(?:du\s+dessin\s*)?[:=]?\s*1\s*[:/]\s*(\d{1,5})/giu;
  return runs.some((run) => Array.from(run.text.matchAll(pattern)).some((match) => {
    const denominator = Number(match[1]);
    return denominator < 5 || denominator > 5000;
  }));
}

function resolveScale(bounds: TakeoffBounds, scales: ScaleReading[]) {
  const origin = center(bounds);
  const nearestByDenominator = new Map<number, { scale: ScaleReading; distance: number }>();
  for (const scale of scales) {
    const target = center(scale.run.bounds);
    const distance = Math.hypot(target.x - origin.x, target.y - origin.y);
    const previous = nearestByDenominator.get(scale.denominator);
    if (!previous || distance < previous.distance) nearestByDenominator.set(scale.denominator, { scale, distance });
  }
  const ordered = Array.from(nearestByDenominator.values()).toSorted((a, b) => a.distance - b.distance);
  if (ordered.length > 1 && Math.abs(ordered[1].distance - ordered[0].distance) <= .04) {
    return { ambiguous: true as const };
  }
  return { ambiguous: false as const, scale: ordered[0]?.scale };
}

function explicitMetadata(input: TakeoffInput, analysis: TakeoffAnalysis) {
  const patterns: Array<[TakeoffFact['type'], RegExp, string]> = [
    ['plan_number', /(?:plan|document)\s*(?:n[°o]|num(?:éro)?)\s*[:=]?\s*([A-Z0-9._/-]+)/iu, 'Numéro du plan'],
    ['revision', /(?:révision|revision|indice)\s*[:=]?\s*([A-Z0-9._/-]+)/iu, 'Révision'],
    ['level', /(?:^|[|;])\s*(?:niveau|étage|etage)\s*[:=]?\s*([^|;]{1,40})/iu, 'Niveau'],
    ['unit', /(?:unité|unite)\s*[:=]?\s*(mm|cm|m)\b/iu, 'Unité du plan'],
  ];
  for (const run of input.textRuns) {
    for (const [type, pattern, label] of patterns) {
      const match = run.text.match(pattern);
      if (!match) continue;
      analysis.facts.push({
        id: safeId(type, input.versionId, input.page, match[1], run.bounds.x, run.bounds.y), type, label, value: match[1].trim(),
        confidence: 1, status: 'proposed', source: source(input, run.bounds, run.text), hypotheses: [],
      });
    }
    const documentType = run.text.match(/(?:^\s*TYPE\s*:\s*|^\s*)(plan de niveau|plan de masse|plan de structure|plan de toiture|plan électrique|plan de plomberie|coupe|façade|facade|fondations?|CCTP)\b/iu)?.[1];
    if (documentType) analysis.facts.push({
      id: safeId('document', input.versionId, input.page, documentType, run.bounds.x, run.bounds.y), type: 'document_type', label: 'Type de document',
      value: documentType, confidence: 1, status: 'proposed', source: source(input, run.bounds, run.text), hypotheses: [],
    });
    const material = run.text.match(/^(?:matériau(?:x)?|materiau(?:x)?)(?:\s+[^:;|]{1,60})?\s*:\s*([^|;]{1,80})/iu);
    if (material) analysis.facts.push({
      id: safeId('material', input.versionId, input.page, material[1], run.bounds.x, run.bounds.y),
      type: 'material', label: 'Matériau mentionné', value: material[1].trim(), confidence: 1,
      status: 'proposed', source: source(input, run.bounds, run.text), hypotheses: [],
    });
    const elementPattern = /(?:^|[\s|;,:])((?:murs?\s+(?:porteurs?|périphériques?))|refends?|cloisons?|cloisonnements?|dalles?|planchers?|toitures?|terrasses?|escaliers?|poteaux?|poutres?|gaines?(?:\s+techniques?)?|ouvrages?\s+techniques?)(?=$|[\s|;,:])/giu;
    let element: RegExpExecArray | null;
    while ((element = elementPattern.exec(run.text)) !== null) analysis.facts.push({
      id: safeId('element', input.versionId, input.page, element[1], element.index, run.bounds.x, run.bounds.y),
      type: 'element', label: 'Élément explicitement annoté', value: element[1], confidence: 1, status: 'proposed',
      source: source(input, run.bounds, run.text),
      hypotheses: ['Mention littérale du plan. Aucune fonction structurelle, longueur ou quantité n’est inférée.'],
    });
  }
}

function explicitDimensions(input: TakeoffInput, analysis: TakeoffAnalysis) {
  const grouped = new Map<string, Array<{ id: string; value: number; run: TakeoffTextRun }>>();
  const slopes: Array<{ fact: TakeoffFact; scope?: string }> = [];
  for (let runIndex = 0; runIndex < input.textRuns.length; runIndex += 1) {
    const run = input.textRuns[runIndex];
    if (run.confidence !== undefined && /^\s*[+-]?\d+(?:[.,]\d+)?\s*(?:mm|cm|m)\s*$/iu.test(run.text)) {
      if (!analysis.missingData.some((missing) => missing.code === 'unqualified_ocr_dimension')) analysis.missingData.push({
        code: 'unqualified_ocr_dimension',
        message: 'Une longueur OCR isolée sans libellé ni ligne de cote a été ignorée.',
        requiredFor: ['qualification manuelle de la cote'],
      });
      continue;
    }
    const workArea = run.text.match(/^surface totale des travaux\s*:\s*(\d+(?:[.,]\d+)?)\s*m(?:²|2)\s*$/iu);
    if (workArea) {
      analysis.facts.push({
        id: safeId('project-surface', input.versionId, input.page, run.bounds.x, run.bounds.y),
        type: 'project_surface', label: 'Surface totale des travaux', value: Number(workArea[1].replace(',', '.')),
        unit: 'm²', confidence: 1, status: 'proposed', source: source(input, run.bounds, run.text), hypotheses: [],
      });
      continue;
    }
    // A terminal NGF qualifies a level. Ambiguous groups must not fall through
    // to the rectangle or length parser, even when they contain metres.
    if (/\bNGF\s*$/iu.test(run.text)) {
      const level = run.text.match(/^\s*(?:([^:;|]{2,60})\s*:\s*)?([+-]?\d{1,5}(?:[.,]\d{1,6})?)\s*(?:m\s*)?NGF\s*$/iu);
      if (level && !/^\d+$/u.test(level[1]?.trim() ?? '')) {
        const value = Number(level[2].replace(',', '.'));
        analysis.facts.push({
          id: safeId('altitude', input.versionId, input.page, 'ngf', value, run.bounds.x, run.bounds.y),
          type: 'altitude', label: level[1]?.trim() || 'Altitude NGF', value, unit: 'm',
          confidence: run.confidence ?? 1, status: 'proposed', source: source(input, run.bounds, run.text),
          hypotheses: ['Cote altimétrique NGF à vérifier. Aucune longueur déduite.'],
        });
      }
      continue;
    }
    const pair = run.text.match(/(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*m\b/iu);
    if (pair) for (const [axis, raw] of [['largeur', pair[1]], ['profondeur', pair[2]]] as const) {
      analysis.facts.push({
        id: safeId('dimension', input.versionId, input.page, axis, raw, run.bounds.x, run.bounds.y),
        type: 'dimension', label: `${axis} · ${run.text.split('|')[0].trim()}`, value: Number(raw.replace(',', '.')),
        unit: 'm', confidence: 1, status: 'proposed', source: source(input, run.bounds, run.text), hypotheses: [],
      });
    }
    const slope = run.text.match(/^\s*pente(?:\s+(?:du|de la|de l['’])\s+([^:;]+?))?\s*[:=]?\s*([+-]?\d+(?:[.,]\d+)?)\s*%\s*$/iu);
    if (slope) {
      const scope = slope[1]?.trim();
      const value = Number(slope[2].replace(',', '.'));
      const fact: TakeoffFact = {
        id: safeId('slope', input.versionId, input.page, scope ?? 'unspecified', value, run.bounds.x, run.bounds.y),
        type: 'angle', label: scope ? `Pente · ${scope}` : 'Pente', value, unit: '%',
        confidence: run.confidence ?? 1, status: 'proposed', source: source(input, run.bounds, run.text),
        hypotheses: ['Pente explicitement inscrite en pourcentage. Elle n’est utilisée ni comme longueur, ni comme surface.'],
      };
      analysis.facts.push(fact);
      slopes.push({ fact, scope });
      continue;
    }
    const angle = run.text.match(/^\s*([^:;]{2,60})\s*:\s*([+-]?\d+(?:[.,]\d+)?)\s*(?:°|deg(?:ré)?s?)\s*$/iu);
    if (angle) {
      const value = Number(angle[2].replace(',', '.'));
      analysis.facts.push({
        id: safeId('angle', input.versionId, input.page, angle[1], value, run.bounds.x, run.bounds.y),
        type: 'angle', label: angle[1].trim(), value, unit: '°', confidence: 1, status: 'proposed',
        source: source(input, run.bounds, run.text), hypotheses: ['Valeur angulaire explicite. Elle n’est pas utilisée comme une longueur.'],
      });
      continue;
    }
    const area = run.text.match(/^\s*([^:;]{2,60})\s*:\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m)(?:²|2)\s*$/iu);
    if (area) {
      const unit = area[3].toLowerCase();
      const factor = unit === 'mm' ? .000001 : unit === 'cm' ? .0001 : 1;
      const value = Number(area[2].replace(',', '.')) * factor;
      analysis.facts.push({
        id: safeId('surface', input.versionId, input.page, area[1], value, run.bounds.x, run.bounds.y),
        type: 'surface', label: area[1].trim(), value: round(value, 6), unit: 'm²', confidence: 1, status: 'proposed',
        source: source(input, run.bounds, run.text), hypotheses: ['Surface explicitement inscrite et convertie en mètres carrés.'],
      });
      continue;
    }
    const match = run.text.match(/^\s*([^:;]{2,60})\s*:\s*([+-]?\d+(?:[.,]\d+)?)\s*(mm|cm|m)\b(?![²³])/iu);
    if (!match || /échelle|echelle|\bech\.?\b/iu.test(match[1])) continue;
    const factor = match[3].toLowerCase() === 'mm' ? .001 : match[3].toLowerCase() === 'cm' ? .01 : 1;
    const value = Number(match[2].replace(',', '.')) * factor;
    const key = match[1].trim().toLocaleLowerCase('fr');
    const type: TakeoffFact['type'] = /altitude|altim(?:étrie|etrie)?|\bngf\b|niveau\s+(?:fini|terrain)|\b(?:tn|tf)\b/iu.test(match[1])
      ? 'altitude' : 'dimension';
    const id = safeId(type, input.versionId, input.page, key, value, run.bounds.x, run.bounds.y);
    analysis.facts.push({
      id, type, label: match[1].trim(), value: round(value, 6), unit: 'm', confidence: 1,
      status: 'proposed', source: source(input, run.bounds, run.text),
      hypotheses: type === 'altitude' ? ['Cote altimétrique explicite. Elle n’est pas utilisée comme une longueur.'] : [],
    });
    if (type === 'dimension') grouped.set(key, [...(grouped.get(key) ?? []), { id, value, run }]);
  }
  grouped.forEach((rows, label) => {
    if (new Set(rows.map((row) => round(row.value, 6))).size < 2) return;
    analysis.contradictions.push({
      factIds: rows.map((row) => row.id),
      message: `Plusieurs cotes incompatibles sont inscrites pour « ${label} ».`,
    });
    for (const row of rows) {
      const fact = analysis.facts.find((candidate) => candidate.id === row.id);
      if (fact) fact.status = 'blocked';
    }
  });
  const blockSlopes = (rows: typeof slopes, label: string) => {
    if (rows.length < 2 || new Set(rows.map(({ fact }) => fact.value)).size < 2) return;
    rows.forEach(({ fact }) => {
      fact.status = 'blocked';
    });
    analysis.contradictions.push({
      factIds: rows.map(({ fact }) => fact.id),
      message: `Pentes incompatibles pour ${label} : ${rows.map(({ fact }) => `${fact.value} %`).join(' et ')}.`,
    });
  };
  const scoped = new Map<string, typeof slopes>();
  let previous: typeof slopes[number] | undefined;
  for (const row of slopes) {
    const scope = row.scope && normalizeLabel(row.scope);
    if (scope && /^meme\s+pan$/u.test(scope)) {
      if (previous) blockSlopes([previous, row], 'le même pan');
    } else if (scope) {
      const rows = scoped.get(scope);
      if (rows) rows.push(row);
      else scoped.set(scope, [row]);
    }
    previous = row;
  }
  scoped.forEach((rows, scope) => blockSlopes(rows, `le pan « ${scope} »`));
}

type OpeningGroup = { doors: number; windows: number; deduction: number; excerpt: string; run?: TakeoffTextRun };
function openingsForRoom(room: string, runs: TakeoffTextRun[]): OpeningGroup {
  const relevant = runs.filter((run) => {
    const target = run.text.match(/^\s*ouvertures\s+([^:;]+)\s*:/iu)?.[1];
    return target !== undefined && normalizeLabel(target) === normalizeLabel(room);
  });
  let doors = 0, windows = 0, deduction = 0;
  for (const run of relevant) {
    const expression = /(\d+)\s*(porte|fenêtre|fenetre)s?\s*(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*m/giu;
    let match: RegExpExecArray | null;
    while ((match = expression.exec(run.text)) !== null) {
      const count = Number(match[1]);
      if (match[2].toLocaleLowerCase('fr').startsWith('porte')) doors += count;
      else windows += count;
      deduction += count * Number(match[3].replace(',', '.')) * Number(match[4].replace(',', '.'));
    }
  }
  return { doors, windows, deduction, excerpt: relevant.map((run) => run.text).join(' | '), run: relevant[0] };
}

function heightForRoom(roomRun: TakeoffTextRun, runs: TakeoffTextRun[]): {
  reading?: { run: TakeoffTextRun; value: number };
  ambiguous: boolean;
} {
  const withHeight = runs.flatMap((run) => {
    const after = run.text.match(/(?:HSP|hauteur)\s+(?:de\s+)?([^:=|;]{2,40})\s*[:=]\s*(\d+(?:[.,]\d+)?)\s*m\b/iu);
    const before = run.text.match(/^\s*([^:=|;]{2,40})\s+(?:HSP|hauteur)\s*[:=]\s*(\d+(?:[.,]\d+)?)\s*m\b/iu);
    const global = run.text.match(/(?:HSP|hauteur)\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*m\b/iu);
    const value = after?.[2] ?? before?.[2] ?? global?.[1];
    if (!value) return [];
    const target = after?.[1] ?? before?.[1];
    return [{ run, value: Number(value.replace(',', '.')), target: target ? normalizeLabel(target) : undefined }];
  });
  const attached = withHeight.filter((item) => item.target === normalizeLabel(roomRun.text));
  if (attached.length === 1) return { reading: attached[0], ambiguous: false };
  if (attached.length > 1) return { ambiguous: true };
  const global = withHeight.filter((item) => !item.target);
  if (global.length === 1) return { reading: global[0], ambiguous: false };
  return { ambiguous: global.length > 1 };
}

function addRoomMeasurements(input: TakeoffInput, analysis: TakeoffAnalysis, roomRun: TakeoffTextRun, path: TakeoffVectorPath, scale: ScaleReading) {
  const room = roomRun.text.trim();
  const width = path.bounds.width * input.pageSize.width * scale.metersPerPoint;
  const depth = path.bounds.height * input.pageSize.height * scale.metersPerPoint;
  if (width < 1 || depth < 1 || width > 40 || depth > 40) return;
  const vertices = path.vertices;
  const closed = [...vertices, vertices[0]];
  const roomSource = { ...source(input, path.bounds, roomRun.text, scale), normalizedPoints: vertices };
  const calibration = {
    page: input.page,
    points: [{ x: 0, y: 0 }, { x: 1 / input.pageSize.width, y: 0 }] as [NormalizedPoint, NormalizedPoint],
    knownDistance: scale.metersPerPoint, unit: 'm' as const, pageSize: input.pageSize,
  };
  const area = calculateArea(vertices, calibration);
  const perimeter = calculateLength(closed, calibration);
  const rectangle = vertices.length === 4 && vertices.every((point, index) => {
    const next = vertices[(index + 1) % vertices.length];
    return Math.abs(point.x - next.x) < 1e-8 || Math.abs(point.y - next.y) < 1e-8;
  });
  const contourDescription = rectangle ? 'Contour vectoriel rectangulaire.' : 'Contour vectoriel polygonal fermé.';
  const baseId = safeId(input.versionId, input.page, room);
  analysis.facts.push({
    id: `${baseId}-room`, type: 'room', label: 'Pièce', value: room, confidence: .98,
    status: 'proposed', source: roomSource, hypotheses: [contourDescription],
  });
  for (const [suffix, label, kind, quantity, unit, lot] of [
    ['floor', `Sol · ${room}`, 'area', area, 'm²', 'Revêtements de sol'],
    ['ceiling', `Plafond · ${room}`, 'area', area, 'm²', 'Plafonds'],
    ['perimeter', `Périmètre intérieur · ${room}`, 'length', perimeter, 'm', 'Cloisons et doublages'],
  ] as const) analysis.measurements.push({
    id: `${baseId}-${suffix}`, lot, label, kind, quantity: round(quantity), exactQuantity: quantity, unit, method: 'vector_geometry', confidence: .95,
    status: 'proposed', source: kind === 'length' ? { ...roomSource, normalizedPoints: closed } : roomSource,
    assumptions: ['Échelle lue sur le plan, à confirmer par le professionnel.', contourDescription],
    gross: round(quantity), deductions: 0, net: round(quantity),
  });
  const openings = openingsForRoom(room, input.textRuns);
  if (openings.doors + openings.windows) {
    const openingRun = openings.run ?? roomRun;
    const openingSource = source(input, openingRun.bounds, openings.excerpt);
    analysis.facts.push({
      id: `${baseId}-openings`, type: 'opening', label: `Ouvertures · ${room}`,
      value: openings.doors + openings.windows, unit: 'u', confidence: 1, status: 'proposed',
      source: openingSource, hypotheses: [],
    });
    if (openings.doors) analysis.measurements.push({
      id: `${baseId}-doors`, lot: 'Menuiseries', label: `Portes · ${room}`, kind: 'count', quantity: openings.doors,
      unit: 'u', method: 'explicit_dimension', confidence: 1, status: 'proposed', source: openingSource, assumptions: [],
      gross: openings.doors, deductions: 0, net: openings.doors,
    });
    if (openings.windows) analysis.measurements.push({
      id: `${baseId}-windows`, lot: 'Menuiseries', label: `Fenêtres · ${room}`, kind: 'count', quantity: openings.windows,
      unit: 'u', method: 'explicit_dimension', confidence: 1, status: 'proposed', source: openingSource, assumptions: [],
      gross: openings.windows, deductions: 0, net: openings.windows,
    });
  }
  const heightResult = heightForRoom(roomRun, input.textRuns);
  const height = heightResult.reading;
  if (!height) {
    analysis.missingData.push({
      code: `${heightResult.ambiguous ? 'height_ambiguous' : 'height'}:${baseId}`,
      message: heightResult.ambiguous ? `Plusieurs hauteurs non rattachées sont présentes pour ${room}.` : `Hauteur absente pour ${room}.`,
      requiredFor: ['surface_murs', 'volume'],
    });
    return;
  }
  const heightSource = source(input, height.run.bounds, height.run.text);
  analysis.facts.push({
    id: `${baseId}-height`, type: 'height', label: `Hauteur · ${room}`, value: height.value, unit: 'm',
    confidence: 1, status: 'proposed', source: heightSource, hypotheses: [],
  });
  const wallGross = round(perimeter * height.value);
  const wallNet = round(wallGross - openings.deduction);
  if (wallNet < 0) analysis.contradictions.push({
    factIds: [`${baseId}-height`, `${baseId}-openings`],
    affectedMeasurementIds: [`${baseId}-walls`],
    message: `Les déductions d’ouvertures (${round(openings.deduction)} m²) dépassent la surface verticale brute (${wallGross} m²) de « ${room} » : le métré de paroi est refusé.`,
  });
  else analysis.measurements.push({
      id: `${baseId}-walls`, lot: 'Peinture et revêtements muraux', label: `Surface verticale intérieure · ${room}`,
      kind: 'area', quantity: wallNet, unit: 'm²', method: 'derived', confidence: openings.deduction ? .92 : .88,
      status: 'proposed', source: roomSource,
      assumptions: ['Une face de chaque limite de pièce.', 'Hauteur explicitement inscrite.', openings.deduction ? 'Ouvertures explicitement rattachées à la pièce.' : 'Aucune ouverture déduite.'],
      gross: wallGross, deductions: round(openings.deduction), net: wallNet,
    });
  analysis.measurements.push({
    id: `${baseId}-volume`, lot: 'Données géométriques', label: `Volume intérieur · ${room}`, kind: 'volume',
    quantity: round(area * height.value), exactQuantity: area * height.value, heightMeters: height.value,
    unit: 'm³', method: 'derived', confidence: .95, status: 'proposed', source: roomSource,
    assumptions: ['Surface vectorielle multipliée par la hauteur explicitement inscrite.'],
  });
}

function addSpatiallyLinkedDimensions(
  input: TakeoffInput,
  analysis: TakeoffAnalysis,
  rooms: Array<{ roomRun: TakeoffTextRun; contour: TakeoffVectorPath; scale: ScaleReading }>,
) {
  const scope = {
    documentId: input.documentId,
    documentVersionId: input.versionId,
    page: input.page,
  };
  const contours: SpatialContour[] = rooms.map(({ roomRun, contour, scale }) => ({
    id: safeId('room-contour', input.versionId, input.page, roomRun.text, contour.bounds.x, contour.bounds.y),
    vertices: contour.vertices,
    metersPerPoint: scale.metersPerPoint,
    scope,
  }));
  const roomByContour = new Map(contours.map((contour, index) => [contour.id, rooms[index]]));
  const readings = Array.from(input.textRuns.entries()).flatMap(([runIndex, run]) => {
    // OCR-only values remain rejected: without an explicit dimension line they
    // are too easy to confuse with altitudes, areas, slopes or annotations.
    if (run.confidence !== undefined) return [];
    // A leading sign is an altimetric signal. Never bind it to a length edge,
    // even if its absolute value happens to match the geometry.
    const reading = run.text.match(/^\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m)\s*$/iu);
    return reading ? [{ runIndex, run, reading }] : [];
  });
  if (readings.length > 64) {
    analysis.missingData.push({
      code: 'spatial_dimension_budget',
      message: 'Plus de 64 cotes isolées sont présentes sur la page. Le rapprochement spatial a été refusé.',
      requiredFor: ['réduction de la zone ou validation humaine des lignes de cote'],
    });
    return;
  }
  for (const { runIndex, run, reading } of readings) {
    const factor = reading[2].toLowerCase() === 'mm' ? .001 : reading[2].toLowerCase() === 'cm' ? .01 : 1;
    const valueMeters = Number(reading[1].replace(',', '.')) * factor;
    const association = associateDimensionToContour({
      id: safeId('spatial-dimension', input.versionId, input.page, runIndex),
      valueMeters,
      bounds: run.bounds,
      scope,
    }, contours, input.pageSize);
    if (association.status === 'ambiguous') {
      analysis.missingData.push({
        code: `ambiguous_dimension_link:${safeId(input.versionId, input.page, runIndex)}`,
        message: `La cote « ${run.text.trim()} » peut viser plusieurs bords. Aucun ouvrage n’a été choisi.`,
        requiredFor: ['validation humaine de la ligne de cote'],
      });
      continue;
    }
    if (association.status !== 'linked' || !association.contourId) continue;
    const room = roomByContour.get(association.contourId);
    if (!room) continue;
    analysis.facts.push({
      id: safeId('spatial-dimension', input.versionId, input.page, runIndex, valueMeters),
      type: 'dimension', label: `Cote liée au contour · ${room.roomRun.text.trim()}`,
      value: round(valueMeters, 6), unit: 'm', confidence: .9, status: 'blocked',
      source: source(input, run.bounds, run.text, room.scale),
      hypotheses: [
        `Lien géométrique proposé vers le contour de « ${room.roomRun.text.trim()} » (bord ${association.edgeIndex! + 1}).`,
        'Validation humaine requise avant toute utilisation dans un métré.',
      ],
    });
  }
}

export async function analyzePlanTakeoff(input: TakeoffInput): Promise<TakeoffAnalysis> {
  const analysis: TakeoffAnalysis = { facts: [], measurements: [], missingData: [], contradictions: [] };
  explicitMetadata(input, analysis);
  explicitDimensions(input, analysis);
  const scales = findScales(input.textRuns);
  for (const scale of scales) analysis.facts.push({
    id: safeId('scale', input.versionId, input.page, scale.denominator, scale.run.bounds.x, scale.run.bounds.y), type: 'scale', label: 'Échelle proposée',
    value: `1:${scale.denominator}`, confidence: scale.run.confidence ?? 1, status: 'proposed', source: source(input, scale.run.bounds, scale.run.text, scale),
    hypotheses: ['Échelle lue dans le cartouche ou la zone du dessin. Validation requise avant usage contractuel.'],
  });
  if (!scales.length) analysis.missingData.push({
    code: 'scale', message: 'Aucune échelle exploitable. Une calibration manuelle reste nécessaire.', requiredFor: ['longueur', 'surface', 'volume'],
  });
  if (hasInvalidScale(input.textRuns)) analysis.missingData.push({
    code: 'invalid_scale', message: 'Une échelle inscrite sort des limites vérifiables (1:5 à 1:5000).', requiredFor: ['longueur', 'surface', 'volume'],
  });
  if (!input.vectorPaths?.length) analysis.missingData.push({
    code: 'vector_geometry', message: 'Aucun contour vectoriel exploitable sur cette page.', requiredFor: ['surface automatique'],
  });
  if (input.unsupportedPaths) analysis.missingData.push({
    code: 'unsupported_contour',
    message: 'Des tracés courbes, complexes ou non mesurables nécessitent un contrôle manuel.',
    requiredFor: ['surface automatique'],
  });
  const roomRuns = input.textRuns.filter((candidate) => roomNames.test(candidate.text.trim()));
  const selector = createProgressiveContourSelector<TakeoffVectorPath>(roomRuns.map((run) => center(run.bounds)));
  for (const path of input.vectorPaths ?? []) selector.add(path);
  const selectedContours = selector.finish();
  const knownContours = selectedContours.paths;
  const partialPaths = (input.partialPaths ?? 0) + selectedContours.partialPaths;
  if (partialPaths) analysis.missingData.push({
    code: 'partial_contours',
    message: `${partialPaths} tracé(s) répétitif(s), minuscule(s) ou hors budget ont été écartés. Les résultats exploitables sont conservés.`,
    requiredFor: ['contrôle des contours écartés'],
  });
  const roomGroups = new Map<string, TakeoffTextRun[]>();
  const linkedRoomContours: Array<{ roomRun: TakeoffTextRun; contour: TakeoffVectorPath; scale: ScaleReading }> = [];
  for (const run of roomRuns) {
    const key = normalizeLabel(run.text);
    roomGroups.set(key, [...(roomGroups.get(key) ?? []), run]);
  }
  for (const roomRuns of Array.from(roomGroups.values())) {
    if (roomRuns.length > 1) {
      const room = roomRuns[0].text.trim();
      analysis.missingData.push({
        code: `ambiguous_room_label:${safeId(room)}`,
        message: `Le libellé « ${room} » apparaît plusieurs fois sur la page. Une association explicite est requise.`,
        requiredFor: ['surface automatique', 'longueur automatique', 'volume automatique'],
      });
      continue;
    }
    const roomRun = roomRuns[0];
    const enclosing = knownContours.filter((path) => path.bounds.width > .03 && path.bounds.height > .03
      && contains(path.bounds, roomRun.bounds) && pointInContour(center(roomRun.bounds), path.vertices));
    const contour = enclosing.length === 1 ? enclosing[0] : undefined;
    const hasNestedContour = contour && knownContours.some((other) => {
      const relativeArea = (other.bounds.width * other.bounds.height) / (contour.bounds.width * contour.bounds.height);
      return other !== contour && relativeArea >= .02 && other.bounds.width >= .01 && other.bounds.height >= .01
        && other.vertices.every((vertex) => pointInContour(vertex, contour.vertices));
    });
    if (enclosing.length > 1 || hasNestedContour) {
      analysis.missingData.push({
        code: `ambiguous_contour:${safeId(roomRun.text)}`,
        message: `Plusieurs contours ou une réservation possible pour « ${roomRun.text} ». Vérifiez la topologie sur le plan.`,
        requiredFor: ['surface automatique', 'longueur automatique', 'volume automatique'],
      });
      continue;
    }
    if (!contour || input.pageSize.unit !== 'pt') continue;
    const scaleResolution = resolveScale(contour.bounds, scales);
    if (scaleResolution.ambiguous) {
      analysis.missingData.push({
        code: `ambiguous_scale:${safeId(roomRun.text)}`,
        message: `Plusieurs échelles différentes sont aussi plausibles pour « ${roomRun.text} ». Une calibration de zone est requise.`,
        requiredFor: ['surface automatique', 'longueur automatique', 'volume automatique'],
      });
      continue;
    }
    if (!scaleResolution.scale) continue;
    linkedRoomContours.push({ roomRun, contour, scale: scaleResolution.scale });
    addRoomMeasurements(input, analysis, roomRun, contour, scaleResolution.scale);
  }
  addSpatiallyLinkedDimensions(input, analysis, linkedRoomContours);
  // A legible room label does not establish a boundary. Keep the source
  // navigable even when the geometry is insufficient for a takeoff.
  const measuredRooms = new Set(analysis.facts.filter(fact => fact.type === 'room')
    .map(fact => normalizeLabel(String(fact.value))));
  for (const [index, run] of Array.from(roomRuns.entries())) {
    if (run.confidence === undefined || measuredRooms.has(normalizeLabel(run.text))) continue;
    analysis.facts.push({
      id: safeId('room-hint', input.versionId, input.page, index), type: 'room',
      label: 'Repère OCR sans contour vérifié', value: run.text.trim(),
      confidence: run.confidence, source: source(input, run.bounds, run.text), status: 'blocked',
      hypotheses: ['Le libellé de la pièce reste à vérifier. Aucune quantité ne découle de ce repère.'],
    });
  }
  if (analysis.contradictions.length) {
    const pageBlocking = analysis.contradictions.some((contradiction) => contradiction.affectedMeasurementIds === undefined);
    const affected = new Set(analysis.contradictions.flatMap((contradiction) => contradiction.affectedMeasurementIds ?? []));
    analysis.measurements = analysis.measurements.map((measurement) =>
      pageBlocking || affected.has(measurement.id) ? { ...measurement, status: 'blocked' } : measurement);
  }
  return analysis;
}

const identityMatrix = (): AffineMatrix => [1, 0, 0, 1, 0, 0];
function multiplyMatrices(left: AffineMatrix, right: AffineMatrix): AffineMatrix {
  return [
    left[0] * right[0] + left[2] * right[1],
    left[1] * right[0] + left[3] * right[1],
    left[0] * right[2] + left[2] * right[3],
    left[1] * right[2] + left[3] * right[3],
    left[0] * right[4] + left[2] * right[5] + left[4],
    left[1] * right[4] + left[3] * right[5] + left[5],
  ];
}

function asMatrix(value: unknown): AffineMatrix | undefined {
  if (!Array.isArray(value) || value.length !== 6 || !value.every((item) => typeof item === 'number' && Number.isFinite(item))) return undefined;
  return value as AffineMatrix;
}

function applyMatrix(matrix: AffineMatrix, point: { x: number; y: number }) {
  return { x: matrix[0] * point.x + matrix[2] * point.y + matrix[4], y: matrix[1] * point.x + matrix[3] * point.y + matrix[5] };
}

function contourFromDrawCommands(
  data: unknown,
  graphicsMatrix: AffineMatrix,
  viewport: { width: number; height: number; convertToViewportPoint: (x: number, y: number) => number[] },
): TakeoffVectorPath | undefined {
  if (!data || typeof data !== 'object' || !('length' in data)) return undefined;
  const commands = data as ArrayLike<number>;
  if (commands.length < 10 || commands.length > 772 || commands[0] !== 0 || commands[commands.length - 1] !== 4
    || (commands.length - 1) % 3 !== 0) return undefined;
  const vertices: NormalizedPoint[] = [];
  for (let cursor = 0; cursor < commands.length - 1; cursor += 3) {
    if (cursor && commands[cursor] !== 1) return undefined;
    const transformed = applyMatrix(graphicsMatrix, { x: commands[cursor + 1], y: commands[cursor + 2] });
    const [x, y] = viewport.convertToViewportPoint(transformed.x, transformed.y);
    const normalized = { x: x / viewport.width, y: y / viewport.height };
    if (Object.values(normalized).some((value) => !Number.isFinite(value) || value < -1e-8 || value > 1 + 1e-8)) return undefined;
    vertices.push(clampPoint(normalized));
  }
  const last = vertices.at(-1)!;
  if (Math.hypot(vertices[0].x - last.x, vertices[0].y - last.y) < 1e-10) vertices.pop();
  if (!isSimpleContour(vertices)) return undefined;
  const xs = vertices.map((point) => point.x), ys = vertices.map((point) => point.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { bounds: { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }, closed: true, vertices };
}

function textRunBounds(
  item: { transform: number[]; width: number; height: number },
  viewport: { width: number; height: number; convertToViewportPoint: (x: number, y: number) => number[] },
): TakeoffBounds | undefined {
  const [a, b, c, d, e, f] = item.transform;
  const horizontalLength = Math.hypot(a, b);
  if (!horizontalLength || ![a, b, c, d, e, f, item.width, item.height].every(Number.isFinite)) return undefined;
  const horizontal = { x: a / horizontalLength * item.width, y: b / horizontalLength * item.width };
  const vertical = { x: c, y: d };
  const raw = [
    { x: e, y: f },
    { x: e + horizontal.x, y: f + horizontal.y },
    { x: e + vertical.x, y: f + vertical.y },
    { x: e + horizontal.x + vertical.x, y: f + horizontal.y + vertical.y },
  ];
  const converted = raw.map((point) => {
    const [x, y] = viewport.convertToViewportPoint(point.x, point.y);
    return { x, y };
  });
  const minX = Math.min(...converted.map((point) => point.x));
  const maxX = Math.max(...converted.map((point) => point.x));
  const minY = Math.min(...converted.map((point) => point.y));
  const maxY = Math.max(...converted.map((point) => point.y));
  return { x: minX / viewport.width, y: minY / viewport.height, width: Math.max(maxX - minX, .0001) / viewport.width, height: Math.max(maxY - minY, .0001) / viewport.height };
}

type PageIdentity = Pick<TakeoffInput, 'documentId' | 'versionId' | 'page'>;

export async function openPdfTakeoff(bytes: Uint8Array, signal?: AbortSignal) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  signal?.throwIfAborted();
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), useWorkerFetch: false, useSystemFonts: true });
  let closing: Promise<void> | undefined;
  function interrupt() {
    void close().catch(() => undefined);
  }
  function close() {
    signal?.removeEventListener('abort', interrupt);
    return closing ??= task.destroy();
  }
  async function bounded<T>(work: Promise<T>) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([work, new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          interrupt();
          reject(new Error('La lecture du PDF a dépassé 15 secondes.'));
        }, 15_000);
      })]);
    } finally {
      clearTimeout(timer);
    }
  }
  signal?.addEventListener('abort', interrupt, { once: true });
  try {
    const document = await bounded(task.promise);
    if (document.numPages > 40) throw new Error('Ce PDF dépasse la limite de 40 pages.');
    const assertPage = (pageNumber: number) => {
      if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > document.numPages) throw new Error('Page PDF invalide.');
    };
    const readPage = async (identity: PageIdentity): Promise<TakeoffInput> => {
      signal?.throwIfAborted();
      assertPage(identity.page);
      const page = await document.getPage(identity.page);
      try {
      const viewport = page.getViewport({ scale: 1 });
      const text = await page.getTextContent({ disableNormalization: false });
      if (text.items.length > 8000) throw new Error('Cette page contient trop d’objets texte pour le relevé automatique.');
      const textRuns: TakeoffTextRun[] = text.items.flatMap((item) => {
        if (!('str' in item) || !item.str.trim()) return [];
        const bounds = textRunBounds(item, viewport);
        return bounds ? [{ text: item.str.trim(), bounds }] : [];
      });
      const operators = await page.getOperatorList();
      if (operators.fnArray.length > 100_000) throw new Error('Cette page contient trop de tracés pour le relevé automatique.');
      const contourSelector = createProgressiveContourSelector<TakeoffVectorPath>(
        textRuns.filter((run) => roomNames.test(run.text.trim())).map((run) => center(run.bounds)),
      );
      let unsupportedPaths = 0;
      let graphicsMatrix = identityMatrix();
      let reliable = true;
      const stack: Array<{ matrix: AffineMatrix; reliable: boolean }> = [];
      const save = () => stack.push({ matrix: [...graphicsMatrix], reliable });
      const restore = () => {
        const state = stack.pop();
        if (!state) { reliable = false; return; }
        graphicsMatrix = state.matrix;
        reliable = state.reliable;
      };
      for (let index = 0; index < operators.fnArray.length; index += 1) {
        const operation = operators.fnArray[index];
        const args = operators.argsArray[index] ?? [];
        if (operation === pdfjs.OPS.save) { save(); continue; }
        if (operation === pdfjs.OPS.restore) { restore(); continue; }
        if (operation === pdfjs.OPS.transform) {
          const matrix = asMatrix(args);
          if (matrix) graphicsMatrix = multiplyMatrices(graphicsMatrix, matrix);
          else reliable = false;
          continue;
        }
        if (operation === pdfjs.OPS.paintFormXObjectBegin) {
          save();
          const matrix = asMatrix(args[0]);
          if (args[0] === null || args[0] === undefined) continue;
          if (matrix) graphicsMatrix = multiplyMatrices(graphicsMatrix, matrix);
          else reliable = false;
          continue;
        }
        if (operation === pdfjs.OPS.paintFormXObjectEnd) { restore(); continue; }
        if (operation === pdfjs.OPS.beginGroup) { save(); reliable = false; continue; }
        if (operation === pdfjs.OPS.endGroup) { restore(); continue; }
        if (operation !== pdfjs.OPS.constructPath || !reliable) continue;
        const pathData = Array.isArray(args[1]) && args[1].length === 1 ? args[1][0] : undefined;
        const contour = contourFromDrawCommands(pathData, graphicsMatrix, viewport);
        if (contour) contourSelector.add(contour);
        else if (!pathData || pathData.length > 6) unsupportedPaths += 1;
      }
      const contours = contourSelector.finish();
      return {
        ...identity,
        pageSize: { width: viewport.width, height: viewport.height, unit: 'pt' },
        textRuns,
        vectorPaths: contours.paths,
        unsupportedPaths,
        partialPaths: contours.partialPaths,
        filteredPaths: contours.filteredPaths,
        duplicatePaths: contours.duplicatePaths,
      };
      } finally {
        releasePdfPage(page);
      }
    };
    const renderPage = async (pageNumber: number, canvas: HTMLCanvasElement): Promise<TakeoffPageSize> => {
      signal?.throwIfAborted();
      assertPage(pageNumber);
      const page = await bounded(document.getPage(pageNumber));
      try {
      const initial = page.getViewport({ scale: 1 });
      const scale = Math.min(1.6, Math.sqrt(5_500_000 / (initial.width * initial.height)));
      const viewport = page.getViewport({ scale });
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error("Le navigateur ne permet pas de préparer cette page pour l’OCR.");
      const renderTask = page.render({ canvas, canvasContext: context, viewport });
      await renderWithProgress(renderTask);
      return { width: canvas.width, height: canvas.height, unit: 'px' };
      } finally {
        releasePdfPage(page);
      }
    };
    return {
      pageCount: document.numPages,
      close,
      read: (identity: PageIdentity) => bounded(readPage(identity)),
      render: (pageNumber: number, canvas: HTMLCanvasElement) => renderPage(pageNumber, canvas),
    };
  } catch (error) {
    await close();
    throw error;
  }
}

export async function extractPdfTakeoffInput(bytes: Uint8Array, identity: PageIdentity): Promise<TakeoffInput> {
  const document = await openPdfTakeoff(bytes);
  try {
    return await document.read(identity);
  } finally {
    await document.close();
  }
}
