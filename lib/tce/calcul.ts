import { calculatePricingBasis } from '../plans-metres/pricing-basis';
import { TCE_CODES } from './types';
import type { TceCost, TceIssue, TceLine, TceResult, TceSource, TceUnit } from './types';

const LINE_KEYS = [
  'code', 'manualQuantity', 'manualReason', 'wastePercent', 'wasteReason',
  'packSize', 'packCostCents', 'unitsPerHour', 'hourlyCostCents',
] as const;
const SOURCE_KEYS = [
  'code', 'unit', 'measurementIds', 'revision', 'fingerprint',
  'scaleVerified', 'gross', 'deductions',
] as const;
const QUANTITY_SCALE = 10_000;
const HOUR_SCALE = 1_000_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]) {
  const keys = Object.keys(value).sort();
  return keys.length === expected.length && keys.every((key, index) => key === [...expected].sort()[index]);
}

function decimalPlaces(value: number) {
  const [coefficient, exponentText] = value.toString().toLowerCase().split('e');
  const fractionLength = coefficient.split('.')[1]?.length ?? 0;
  const exponent = Number(exponentText ?? 0);
  return Math.max(0, fractionLength - exponent);
}

function boundedDecimal(value: unknown, minimum: number, maximum: number, precision: number): value is number {
  return typeof value === 'number'
    && Number.isFinite(value)
    && value >= minimum
    && value <= maximum
    && decimalPlaces(value) <= precision;
}

function boundedReason(value: unknown): value is string {
  return typeof value === 'string'
    && value === value.trim()
    && value.length >= 4
    && value.length <= 140
    && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(value);
}

function isTceCode(value: unknown): value is TceLine['code'] {
  return typeof value === 'string' && (TCE_CODES as readonly string[]).includes(value);
}

function expectedUnit(code: TceLine['code']): TceUnit {
  return code === 'EL-01' ? 'u' : 'm²';
}

export function validTceLine(value: unknown): value is TceLine {
  if (!isRecord(value) || !hasExactKeys(value, LINE_KEYS) || !isTceCode(value.code)) return false;
  const manual = value.manualQuantity;
  const manualValid = manual === null
    ? value.code !== 'EL-01' && value.manualReason === ''
    : boundedDecimal(manual, Number.MIN_VALUE, 100_000, 4)
      && (value.code !== 'EL-01' || Number.isInteger(manual))
      && boundedReason(value.manualReason);
  if (!manualValid) return false;
  if (!boundedDecimal(value.wastePercent, 0, 100, 2)) return false;
  if (value.wastePercent === 0 ? value.wasteReason !== '' : !boundedReason(value.wasteReason)) return false;
  if (!boundedDecimal(value.packSize, Number.MIN_VALUE, 10_000, 4)) return false;
  if (value.code === 'EL-01' && !Number.isInteger(value.packSize)) return false;
  if (!boundedDecimal(value.unitsPerHour, 0.1, 10_000, 4)) return false;
  const packCostCents = value.packCostCents;
  const hourlyCostCents = value.hourlyCostCents;
  return typeof packCostCents === 'number'
    && Number.isSafeInteger(packCostCents)
    && packCostCents >= 1
    && packCostCents <= 1_000_000
    && typeof hourlyCostCents === 'number'
    && Number.isSafeInteger(hourlyCostCents)
    && hourlyCostCents >= 1
    && hourlyCostCents <= 1_000_000;
}

function sourceStructureIssue(source: unknown): string | null {
  if (!isRecord(source) || !hasExactKeys(source, SOURCE_KEYS) || !isTceCode(source.code)) return 'Source TCE hors schéma.';
  if (source.code === 'EL-01') return 'Aucune source BIM ne doit être associée à EL-01.';
  if (source.unit !== expectedUnit(source.code)) return 'Unité de source incompatible.';
  if (!Array.isArray(source.measurementIds) || source.measurementIds.length === 0
    || source.measurementIds.some((id) => typeof id !== 'string' || id !== id.trim() || id.length === 0 || id.length > 200)) {
    return 'Identifiants de mesure invalides.';
  }
  if (new Set(source.measurementIds).size !== source.measurementIds.length) return 'Mesure dupliquée dans un même ouvrage.';
  if (typeof source.revision !== 'number' || !Number.isSafeInteger(source.revision) || source.revision < 0) return 'Révision de source invalide.';
  if (typeof source.fingerprint !== 'string' || source.fingerprint.length === 0 || source.fingerprint.length > 200) return 'Empreinte de source invalide.';
  if (typeof source.scaleVerified !== 'boolean') return 'État de l’échelle invalide.';
  if (!boundedDecimal(source.gross, Number.MIN_VALUE, 100_000, 4)
    || !boundedDecimal(source.deductions, 0, 100_000, 4)
    || source.deductions >= source.gross) return 'Quantités de source invalides.';
  return null;
}

function sourceNet(source: TceSource) {
  return (Math.round(source.gross * QUANTITY_SCALE) - Math.round(source.deductions * QUANTITY_SCALE)) / QUANTITY_SCALE;
}

function sourceUsable(source: TceSource, expected: { revision: number; fingerprint: string }) {
  return source.scaleVerified
    && source.revision === expected.revision
    && source.fingerprint === expected.fingerprint;
}

function issue(code: TceLine['code'] | null, reason: string): TceIssue {
  return { code, reason };
}

function roundedProductCents(unitCostCents: number, hours: number) {
  const hoursMicros = BigInt(Math.round(hours * HOUR_SCALE));
  const cents = (BigInt(unitCostCents) * hoursMicros + BigInt(HOUR_SCALE / 2)) / BigInt(HOUR_SCALE);
  const result = Number(cents);
  if (!Number.isSafeInteger(result)) throw new RangeError('Montant de main-d’œuvre hors limites.');
  return result;
}

function safeSum(values: readonly number[], label: string) {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!Number.isSafeInteger(total)) throw new RangeError(`${label} hors limites.`);
  return total;
}

export function calculateTce(
  lines: readonly TceLine[],
  sources: readonly TceSource[],
  expected: { revision: number; fingerprint: string },
): TceResult {
  const issues: TceIssue[] = [];
  if (!Number.isSafeInteger(expected.revision) || expected.revision < 0
    || typeof expected.fingerprint !== 'string' || expected.fingerprint.length === 0 || expected.fingerprint.length > 200) {
    issues.push(issue(null, 'Référence BIM attendue invalide.'));
  }

  const lineByCode = new Map<TceLine['code'], TceLine>();
  for (const candidate of lines as readonly unknown[]) {
    if (!validTceLine(candidate)) {
      issues.push(issue(isRecord(candidate) && isTceCode(candidate.code) ? candidate.code : null, 'Ligne TCE hors schéma.'));
      continue;
    }
    if (lineByCode.has(candidate.code)) issues.push(issue(candidate.code, 'Ligne TCE dupliquée.'));
    else lineByCode.set(candidate.code, candidate);
  }
  for (const code of TCE_CODES) if (!lineByCode.has(code)) issues.push(issue(code, 'Ligne TCE absente.'));

  const sourceByCode = new Map<TceLine['code'], TceSource>();
  for (const candidate of sources as readonly unknown[]) {
    const structureIssue = sourceStructureIssue(candidate);
    const code = isRecord(candidate) && isTceCode(candidate.code) ? candidate.code : null;
    if (structureIssue) {
      issues.push(issue(code, structureIssue));
      continue;
    }
    const source = candidate as unknown as TceSource;
    if (sourceByCode.has(source.code)) issues.push(issue(source.code, 'Source TCE dupliquée.'));
    else sourceByCode.set(source.code, source);
  }

  for (const code of TCE_CODES) {
    const line = lineByCode.get(code);
    if (!line || code === 'EL-01' || line.manualQuantity !== null) continue;
    const source = sourceByCode.get(code);
    if (!source) {
      issues.push(issue(code, 'Source BIM absente et quantité manuelle non renseignée.'));
      continue;
    }
    if (!source.scaleVerified) issues.push(issue(code, 'Échelle BIM non validée.'));
    if (source.revision !== expected.revision) issues.push(issue(code, 'Révision BIM différente de la référence attendue.'));
    if (source.fingerprint !== expected.fingerprint) issues.push(issue(code, 'Empreinte BIM différente de la référence attendue.'));
  }
  if (issues.length > 0) return { ok: false, issues };

  try {
    const calculated = TCE_CODES.map((code): TceCost => {
      const line = lineByCode.get(code)!;
      const source = sourceByCode.get(code);
      const usableNet = source && sourceUsable(source, expected) ? sourceNet(source) : null;
      const installed = line.manualQuantity ?? usableNet;
      if (installed === null || installed <= 0) throw new RangeError(`Quantité installée absente pour ${code}.`);
      const net = usableNet ?? installed;
      const pricing = calculatePricingBasis(installed, {
        wastePercent: line.wastePercent,
        packSize: line.packSize,
        unitsPerHour: line.unitsPerHour,
      });
      if (pricing.issues.length || pricing.quantityWithWaste === null || pricing.packCount === null
        || pricing.purchaseQuantity === null || pricing.laborHours === null) {
        throw new RangeError(`Calcul de prix incomplet pour ${code}.`);
      }
      const materialCents = line.packCostCents * pricing.packCount;
      if (!Number.isSafeInteger(materialCents)) throw new RangeError(`Coût matière hors limites pour ${code}.`);
      const labourCents = roundedProductCents(line.hourlyCostCents, pricing.laborHours);
      const totalCents = safeSum([materialCents, labourCents], `Coût total de ${code}`);
      return {
        code,
        unit: expectedUnit(code),
        net,
        installed,
        withWaste: pricing.quantityWithWaste,
        packs: pricing.packCount,
        purchased: pricing.purchaseQuantity,
        hours: pricing.laborHours,
        materialCents,
        labourCents,
        totalCents,
      };
    });
    const hoursMicros = calculated.reduce((sum, line) => sum + Math.round(line.hours * HOUR_SCALE), 0);
    if (!Number.isSafeInteger(hoursMicros)) throw new RangeError('Total des heures hors limites.');
    return {
      ok: true,
      study: {
        lines: calculated,
        materialCents: safeSum(calculated.map((line) => line.materialCents), 'Total matière'),
        labourCents: safeSum(calculated.map((line) => line.labourCents), 'Total main-d’œuvre'),
        totalCents: safeSum(calculated.map((line) => line.totalCents), 'Total TCE'),
        hours: hoursMicros / HOUR_SCALE,
      },
    };
  } catch (error) {
    return { ok: false, issues: [issue(null, error instanceof Error ? error.message : 'Calcul TCE invalide.')] };
  }
}
