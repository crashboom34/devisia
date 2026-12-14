import { centsToEuros, eurosToCents } from '@/lib/money';
import type { TceLine, TceCode } from './types';

export interface LineFields {
  code: TceCode;
  manual: boolean;
  manualQuantity: string;
  manualReason: string;
  waste: string;
  wasteReason: string;
  packSize: string;
  packPrice: string;
  unitsPerHour: string;
  hourlyRate: string;
}

export function validDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      value < '2000-01-01' || value > '2100-12-31') return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function parseDecimal(value: string, precision: number) {
  const m = /^(\d{1,7})(?:[,.](\d+))?$/.exec(value.trim());
  if (!m || (m[2]?.length ?? 0) > precision) return null;
  return Number(m[1] + '.' + (m[2] ?? '0'));
}

export function asInput(n: number) { return String(n).replace('.', ','); }

export function editLine(line: TceLine): LineFields {
  return {
    code: line.code, manual: line.manualQuantity !== null,
    manualQuantity: line.manualQuantity === null ? '' : asInput(line.manualQuantity),
    manualReason: line.manualReason, waste: asInput(line.wastePercent), wasteReason: line.wasteReason,
    packSize: asInput(line.packSize), packPrice: asInput(centsToEuros(line.packCostCents)),
    unitsPerHour: asInput(line.unitsPerHour), hourlyRate: asInput(centsToEuros(line.hourlyCostCents)),
  };
}

export function lineValue(fields: LineFields): TceLine | null {
  const manual = fields.manual || fields.code === 'EL-01';
  const manualQuantity = manual ? parseDecimal(fields.manualQuantity, 4) : null;
  const wastePercent = parseDecimal(fields.waste, 2);
  const packSize = parseDecimal(fields.packSize, 4);
  const packPrice = parseDecimal(fields.packPrice, 2);
  const unitsPerHour = parseDecimal(fields.unitsPerHour, 4);
  const hourlyRate = parseDecimal(fields.hourlyRate, 2);
  if ((manual && manualQuantity === null) || wastePercent === null || packSize === null ||
      packPrice === null || unitsPerHour === null || hourlyRate === null) return null;
  return {
    code: fields.code, manualQuantity, manualReason: manual ? fields.manualReason.trim() : '',
    wastePercent, wasteReason: wastePercent ? fields.wasteReason.trim() : '', packSize,
    packCostCents: eurosToCents(packPrice), unitsPerHour, hourlyCostCents: eurosToCents(hourlyRate),
  };
}
