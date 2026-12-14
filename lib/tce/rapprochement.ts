import { TCE_CODES } from './types';
import type { TceCost, TceMatch, TceQuote, TceQuoteItem, TceStudy } from './types';

const QUANTITY_SCALE = 10_000;
const HOUR_SCALE = 1_000_000;

function decimalPlaces(value: number) {
  const [coefficient, exponentText] = value.toString().toLowerCase().split('e');
  const fractionLength = coefficient.split('.')[1]?.length ?? 0;
  const exponent = Number(exponentText ?? 0);
  return Math.max(0, fractionLength - exponent);
}

function validQuoteItem(item: TceQuoteItem) {
  return typeof item.id === 'string' && item.id.length > 0
    && typeof item.code === 'string' && item.code.length > 0
    && typeof item.label === 'string' && item.label.trim().length > 0
    && typeof item.unit === 'string' && item.unit.length > 0
    && Number.isFinite(item.quantity) && item.quantity > 0 && item.quantity <= 100_000 && decimalPlaces(item.quantity) <= 4
    && Number.isSafeInteger(item.unitPriceCents) && item.unitPriceCents > 0
    && (item.option === undefined || typeof item.option === 'boolean');
}

function validateQuote(quote: TceQuote, expectedQuoteFingerprint: string) {
  if (typeof expectedQuoteFingerprint !== 'string' || expectedQuoteFingerprint.length === 0
    || typeof quote.id !== 'string' || quote.id.length === 0
    || typeof quote.number !== 'string' || quote.number.length === 0
    || typeof quote.status !== 'string' || quote.status.length === 0
    || typeof quote.fingerprint !== 'string' || quote.fingerprint.length === 0
    || !Array.isArray(quote.items) || quote.items.some((item) => !validQuoteItem(item))) {
    throw new RangeError('Devis figé incomplet ou invalide.');
  }
}

function validCost(line: TceCost) {
  const positiveQuantities = [line.net, line.installed, line.withWaste, line.packs, line.purchased];
  return (TCE_CODES as readonly string[]).includes(line.code)
    && line.unit === (line.code === 'EL-01' ? 'u' : 'm²')
    && positiveQuantities.every((value) => Number.isFinite(value) && value > 0)
    && Number.isFinite(line.hours) && line.hours >= 0
    && Number.isSafeInteger(line.packs)
    && Number.isSafeInteger(line.materialCents) && line.materialCents > 0
    && Number.isSafeInteger(line.labourCents) && line.labourCents >= 0
    && Number.isSafeInteger(line.totalCents) && line.totalCents > 0
    && line.totalCents === line.materialCents + line.labourCents;
}

function validateStudy(study: TceStudy) {
  if (!Array.isArray(study.lines) || study.lines.length !== TCE_CODES.length
    || study.lines.some((line) => !validCost(line))
    || new Set(study.lines.map((line) => line.code)).size !== TCE_CODES.length) {
    throw new RangeError('Étude TCE invalide.');
  }
  const material = study.lines.reduce((sum, line) => sum + line.materialCents, 0);
  const labour = study.lines.reduce((sum, line) => sum + line.labourCents, 0);
  const total = study.lines.reduce((sum, line) => sum + line.totalCents, 0);
  const hours = study.lines.reduce((sum, line) => sum + Math.round(line.hours * HOUR_SCALE), 0) / HOUR_SCALE;
  if (![study.materialCents, study.labourCents, study.totalCents].every(Number.isSafeInteger)
    || study.materialCents !== material || study.labourCents !== labour || study.totalCents !== total
    || study.hours !== hours) throw new RangeError('Agrégats TCE invalides.');
}

function staleMatches(study: TceStudy): TceMatch[] {
  return TCE_CODES.map((code) => ({ code, status: 'stale', item: null, delta: null }));
}

function quantityDelta(installed: number, quoted: number) {
  return (Math.round(installed * QUANTITY_SCALE) - Math.round(quoted * QUANTITY_SCALE)) / QUANTITY_SCALE;
}

export function matchTce(study: TceStudy, quote: TceQuote, expectedQuoteFingerprint: string): TceMatch[] {
  validateStudy(study);
  validateQuote(quote, expectedQuoteFingerprint);
  if (!['accepted', 'draft'].includes(quote.status) || quote.fingerprint !== expectedQuoteFingerprint) return staleMatches(study);

  const lineByCode = new Map(study.lines.map((line) => [line.code, line]));
  return TCE_CODES.map((code): TceMatch => {
    const line = lineByCode.get(code)!;
    const candidates = quote.items.filter((item) => item.code === code);
    if (candidates.length === 0) return { code, status: 'missing', item: null, delta: null };
    if (candidates.length > 1) return { code, status: 'ambiguous', item: null, delta: null };
    const item = candidates[0]!;
    if (item.unit !== line.unit) return { code, status: 'unit', item, delta: null };
    const delta = quantityDelta(line.installed, item.quantity);
    if (item.option === true) return { code, status: 'option', item, delta };
    return { code, status: delta === 0 ? 'matched' : 'quantity', item, delta };
  });
}

export function uncoveredTceQuoteItems(study: TceStudy, quote: TceQuote): TceQuoteItem[] {
  validateStudy(study);
  validateQuote(quote, quote.fingerprint);
  const coveredCodes = new Set(study.lines.map((line) => line.code));
  return quote.items.filter((item) => !coveredCodes.has(item.code as TceCost['code']));
}
