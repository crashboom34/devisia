import { centsToEuros, eurosToCents } from '@/lib/money';
import { calculateLineAmounts } from '@/lib/pricing/engine';
import { parseDecimal } from '@/lib/tce/editor';
import { breakdown, validParameters, type Parameters } from './calcul';

/** This allowlist is the entire customer projection. Never spread a private line into a quote. */
export function lineForCustomer(p: Parameters, quantity: number) {
  if (!validParameters(p) || !Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
    throw new RangeError('Ligne de vente invalide');
  }
  const pricing = { quantity, unit_price_ht: centsToEuros(p.saleCents), tva_percent: 20 };
  return { poste: 'Interrupteur encastré posé', unit: 'u', ...pricing, ...calculateLineAmounts(pricing) };
}

export function preview(previous: Parameters, next: Parameters, quantity: number) {
  const baseline = breakdown(previous, quantity);
  const proposed = breakdown(next, quantity);
  const sale = lineForCustomer(next, quantity);
  const before = lineForCustomer(previous, quantity);
  return {
    unit: breakdown(next, 1), baseline, proposed, sale, before,
    costDelta: proposed.costCents - baseline.costCents,
    saleDelta: eurosToCents(sale.amount_ht) - eurosToCents(before.amount_ht),
    minutesDelta: proposed.minutes - baseline.minutes,
    grossCents: eurosToCents(sale.amount_ht) - proposed.costCents,
  };
}

const inputMoney = (c: number) => centsToEuros(c).toFixed(2).replace('.', ',');
export function toFields(p: Parameters) {
  return { mechanism: inputMoney(p.mechanismCents), minutes: String(p.minutes), rate: inputMoney(p.hourlyCents),
    sale: inputMoney(p.saleCents), priceDate: p.priceDate, source: p.source };
}
export type Fields = ReturnType<typeof toFields>;

export function readFields(fields: Fields): Parameters | null {
  const mechanism = parseDecimal(fields.mechanism, 2), rate = parseDecimal(fields.rate, 2);
  const sale = parseDecimal(fields.sale, 2), minutes = parseDecimal(fields.minutes, 0);
  if (mechanism === null || rate === null || minutes === null || sale === null) return null;
  const p = { mechanismCents: eurosToCents(mechanism), minutes, hourlyCents: eurosToCents(rate),
    saleCents: eurosToCents(sale), source: fields.source.trim(), priceDate: fields.priceDate };
  return validParameters(p) ? p : null;
}
