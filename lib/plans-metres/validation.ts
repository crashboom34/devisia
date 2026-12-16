import {
  MEASUREMENT_KINDS,
  MEASUREMENT_METHODS,
  PLAN_CLASSIFICATIONS,
  PLAN_MEDIA_TYPES,
  type MeasurementSource,
  type PlanMediaType,
  type PlansCommand,
  type SaveMeasurementInput,
} from './types';
import { calculateQuantity, type PageCalibration } from './geometry';

const MAX_FILE_NAME_LENGTH = 180;
const MAX_LABEL_LENGTH = 240;
const MAX_ASSUMPTIONS = 20;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function sanitizePlanFileName(value: string): string {
  return value.normalize('NFKC').replace(/[\u0000-\u001f\u007f/\\]+/g, '_').trim().slice(0, MAX_FILE_NAME_LENGTH);
}

export function parsePlansCommand(value: unknown, maxFileBytes: number): PlansCommand {
  if (!isRecord(value) || typeof value.action !== 'string') throw new Error('Commande invalide.');
  if (value.action === 'createDocument') {
    const fileName = typeof value.fileName === 'string' ? sanitizePlanFileName(value.fileName) : '';
    if (!fileName) throw new Error('Nom de fichier requis.');
    if (!PLAN_MEDIA_TYPES.includes(value.mediaType as PlanMediaType)) throw new Error('Type de fichier refusé.');
    if (!Number.isInteger(value.sizeBytes) || Number(value.sizeBytes) <= 0 || Number(value.sizeBytes) > maxFileBytes) throw new Error('Taille de fichier refusée.');
    if (!PLAN_CLASSIFICATIONS.includes(value.classification as never)) throw new Error('Classement documentaire invalide.');
    if (value.documentId !== undefined && !isUuid(value.documentId)) throw new Error('Document invalide.');
    return { action: value.action, fileName, mediaType: value.mediaType as PlanMediaType, sizeBytes: Number(value.sizeBytes), classification: value.classification as never, documentId: value.documentId as string | undefined };
  }
  if (value.action === 'finalizeUpload') {
    if (!isUuid(value.versionId)) throw new Error('Version invalide.');
    return { action: value.action, versionId: value.versionId };
  }
  if (value.action === 'prepareExpiredScanRecovery') {
    if (!isUuid(value.documentId) || !isUuid(value.expiredVersionId) || !isUuid(value.requestId)) {
      throw new Error('Demande de reprise invalide.');
    }
    return {
      action: value.action,
      documentId: value.documentId,
      expiredVersionId: value.expiredVersionId,
      requestId: value.requestId,
    };
  }
  if (value.action === 'saveMeasurement') return parseMeasurement(value);
  if (value.action === 'validateMeasurement') {
    if (!isUuid(value.measurementId) || typeof value.accepted !== 'boolean') throw new Error('Validation invalide.');
    return { action: value.action, measurementId: value.measurementId, accepted: value.accepted };
  }
  if (value.action === 'createQuoteProposal') {
    if (!Array.isArray(value.measurementIds) || value.measurementIds.length < 1 || value.measurementIds.length > 200 || !value.measurementIds.every(isUuid)) throw new Error('Sélection de métrés invalide.');
    if (new Set(value.measurementIds).size !== value.measurementIds.length) throw new Error('Métrés dupliqués.');
    if (!isUuid(value.operationKey)) throw new Error('Clé de reprise invalide.');
    const pricingInputs = parsePricingInputs(value.pricingInputs, new Set(value.measurementIds));
    return { action: value.action, measurementIds: value.measurementIds, operationKey: value.operationKey, pricingInputs };
  }
  if (value.action === 'applyQuoteProposal') {
    if (!isUuid(value.proposalId) || !isUuid(value.operationKey)) throw new Error('Proposition invalide.');
    return { action: value.action, proposalId: value.proposalId, operationKey: value.operationKey };
  }
  if (value.action === 'deleteDocument') {
    if (!isUuid(value.documentId)) throw new Error('Document invalide.');
    return { action: value.action, documentId: value.documentId };
  }
  throw new Error('Commande inconnue.');
}

function parsePricingInputs(value: unknown, selectedMeasurementIds: Set<string>) {
  if (value === undefined) return undefined;
  if (!isRecord(value) || Object.keys(value).length > 200) throw new Error('Paramètres de préchiffrage invalides.');
  const parsed: Record<string, { wastePercent?: number; packSize?: number; unitsPerHour?: number }> = {};
  for (const [measurementId, input] of Object.entries(value)) {
    if (!isUuid(measurementId) || !selectedMeasurementIds.has(measurementId) || !isRecord(input)) throw new Error('Paramètres de préchiffrage invalides.');
    const allowed = new Set(['wastePercent', 'packSize', 'unitsPerHour']);
    if (Object.keys(input).some((key) => !allowed.has(key))) throw new Error('Paramètres de préchiffrage invalides.');
    const wastePercent = input.wastePercent;
    const packSize = input.packSize;
    const unitsPerHour = input.unitsPerHour;
    if (wastePercent !== undefined && (typeof wastePercent !== 'number' || !Number.isFinite(wastePercent) || wastePercent < 0 || wastePercent > 100 || !hasAtMostSixDecimals(wastePercent))) throw new Error('Taux de perte invalide.');
    if (packSize !== undefined && (typeof packSize !== 'number' || !Number.isFinite(packSize) || packSize <= 0 || packSize > 1_000_000 || !hasAtMostSixDecimals(packSize))) throw new Error('Conditionnement invalide.');
    if (unitsPerHour !== undefined && (typeof unitsPerHour !== 'number' || !Number.isFinite(unitsPerHour) || unitsPerHour <= 0 || unitsPerHour > 1_000_000 || !hasAtMostSixDecimals(unitsPerHour))) throw new Error('Cadence invalide.');
    parsed[measurementId] = { wastePercent, packSize, unitsPerHour };
  }
  return parsed;
}

function hasAtMostSixDecimals(value: number) {
  const [coefficient, exponentText] = value.toString().toLowerCase().split('e');
  const fractionLength = coefficient.split('.')[1]?.length ?? 0;
  return Math.max(0, fractionLength - Number(exponentText ?? 0)) <= 6;
}

function parseMeasurement(value: Record<string, unknown>): SaveMeasurementInput {
  if (value.measurementId !== undefined && !isUuid(value.measurementId)) throw new Error('Métré invalide.');
  if (!isUuid(value.documentVersionId)) throw new Error('Version source invalide.');
  if (!Number.isInteger(value.pageNumber) || Number(value.pageNumber) < 1) throw new Error('Page invalide.');
  if (!MEASUREMENT_KINDS.includes(value.kind as never) || !MEASUREMENT_METHODS.includes(value.method as never)) throw new Error('Méthode de métré invalide.');
  if (typeof value.label !== 'string' || value.label.trim().length < 1 || value.label.trim().length > MAX_LABEL_LENGTH) throw new Error('Libellé invalide.');
  if (typeof value.quantity !== 'number' || !Number.isFinite(value.quantity) || value.quantity <= 0 || value.quantity > 1_000_000_000) throw new Error('Quantité invalide.');
  if (typeof value.unit !== 'string' || !/^[\p{L}0-9²³%./ -]{1,24}$/u.test(value.unit)) throw new Error('Unité invalide.');
  if (!isMeasurementSource(value.source)) throw new Error('Source géométrique invalide.');
  if (!Array.isArray(value.assumptions) || value.assumptions.length > MAX_ASSUMPTIONS || !value.assumptions.every(item => typeof item === 'string' && item.length <= 500)) throw new Error('Hypothèses invalides.');
  return {
    action: 'saveMeasurement', measurementId: value.measurementId as string | undefined,
    documentVersionId: value.documentVersionId, pageNumber: Number(value.pageNumber),
    kind: value.kind as never, label: value.label.trim(), quantity: value.quantity, unit: value.unit.trim(),
    method: value.method as never, source: value.source, assumptions: value.assumptions,
  };
}

function isMeasurementSource(value: unknown): value is MeasurementSource {
  if (!isRecord(value) || !Number.isInteger(value.page) || Number(value.page) < 1 || !Array.isArray(value.normalizedPoints) || value.normalizedPoints.length > 2000) return false;
  if (value.lot !== undefined && (typeof value.lot !== 'string' || !/^[\p{L}0-9 _'&./-]{1,80}$/u.test(value.lot.trim()))) return false;
  if (!isRecord(value.pageSize) || typeof value.pageSize.width !== 'number' || typeof value.pageSize.height !== 'number' ||
      !Number.isFinite(value.pageSize.width) || !Number.isFinite(value.pageSize.height) || value.pageSize.width <= 0 || value.pageSize.height <= 0 ||
      !['pt', 'px'].includes(String(value.pageSize.unit))) return false;
  if (!value.normalizedPoints.every(point => isRecord(point) && typeof point.x === 'number' && typeof point.y === 'number' && Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)) return false;
  if (value.scale !== undefined) {
    if (!isRecord(value.scale) || typeof value.scale.drawingUnits !== 'number' || typeof value.scale.realUnits !== 'number' || value.scale.drawingUnits <= 0 || value.scale.realUnits <= 0 || !['mm', 'cm', 'm'].includes(String(value.scale.unit))) return false;
    if (!Array.isArray(value.scale.referencePoints) || value.scale.referencePoints.length !== 2 || !value.scale.referencePoints.every(point => isRecord(point) && typeof point.x === 'number' && typeof point.y === 'number' && Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)) return false;
  }
  if (value.heightMeters !== undefined && (typeof value.heightMeters !== 'number' || !Number.isFinite(value.heightMeters) || value.heightMeters <= 0 || value.heightMeters > 100)) return false;
  if (value.knowledgeFactId !== undefined && !isUuid(value.knowledgeFactId)) return false;
  return value.explicitText === undefined || (typeof value.explicitText === 'string' && value.explicitText.length <= 500);
}

export function verifyGeometricQuantity(input: SaveMeasurementInput): number {
  if (input.method !== 'geometric') return input.quantity;
  const scale = input.source.scale;
  if (!scale) throw new Error('Calibration géométrique requise.');
  const pageSize = input.source.pageSize;
  const referenceLength = Math.hypot(
    (scale.referencePoints[1].x - scale.referencePoints[0].x) * pageSize.width,
    (scale.referencePoints[1].y - scale.referencePoints[0].y) * pageSize.height,
  );
  if (!closeEnough(referenceLength, scale.drawingUnits, 1e-6)) throw new Error('Calibration géométrique incohérente.');
  const factor = scale.unit === 'mm' ? 0.001 : scale.unit === 'cm' ? 0.01 : 1;
  const calibration: PageCalibration = {
    page: input.pageNumber,
    points: scale.referencePoints,
    knownDistance: scale.realUnits * factor,
    unit: 'm',
    pageSize: { width: pageSize.width, height: pageSize.height },
  };
  if ((input.kind === 'length' && input.unit !== 'm') || (input.kind === 'area' && input.unit !== 'm²') ||
      (input.kind === 'volume' && (input.unit !== 'm³' || !input.source.heightMeters)) || input.kind === 'count') {
    throw new Error('Unité géométrique invalide.');
  }
  const quantity = input.kind === 'volume'
    ? calculateQuantity('area', input.source.normalizedPoints, calibration) * input.source.heightMeters!
    : calculateQuantity(input.kind, input.source.normalizedPoints, calibration);
  if (!closeEnough(quantity, input.quantity, 1e-5)) throw new Error('La quantité ne correspond pas à la géométrie source.');
  return quantity;
}

function closeEnough(actual: number, claimed: number, tolerance: number): boolean {
  return Number.isFinite(actual) && Number.isFinite(claimed) && Math.abs(actual - claimed) <= Math.max(tolerance, Math.abs(actual) * tolerance);
}

export interface InspectedPlanFile {
  valid: boolean;
  pageCount: number | null;
  reason: string | null;
}

export function inspectPlanFile(bytes: Uint8Array, mediaType: PlanMediaType, maxPages: number): InspectedPlanFile {
  if (mediaType === 'image/png') {
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    return bytes.length >= 24 && png.every((value, index) => bytes[index] === value)
      ? { valid: true, pageCount: 1, reason: null } : { valid: false, pageCount: null, reason: 'Signature PNG invalide.' };
  }
  if (mediaType === 'image/jpeg') {
    return bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9
      ? { valid: true, pageCount: 1, reason: null } : { valid: false, pageCount: null, reason: 'Signature JPEG invalide.' };
  }
  if (bytes.length < 8 || new TextDecoder('ascii').decode(bytes.slice(0, 5)) !== '%PDF-') return { valid: false, pageCount: null, reason: 'Signature PDF invalide.' };
  const text = new TextDecoder('latin1').decode(bytes);
  if (/\/(JavaScript|JS|Launch|EmbeddedFile|RichMedia|XFA|OpenAction)\b/i.test(text)) return { valid: false, pageCount: null, reason: 'Contenu PDF actif ou incorporé refusé.' };
  const pageCount = Math.max(0, (text.match(/\/Type\s*\/Page\b/g) || []).length);
  if (pageCount < 1 || pageCount > maxPages) return { valid: false, pageCount, reason: `Nombre de pages refusé (maximum ${maxPages}).` };
  return { valid: true, pageCount, reason: null };
}
