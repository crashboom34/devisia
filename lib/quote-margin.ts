import { roundCents, type EstimateCategory, type EstimateItem } from './pricing/engine';

/**
 * Forecast margin of a quote, computed live from its lines. Deterministic,
 * internal only: never part of a client document.
 *
 * - Sales are taken after the commercial discount. The discount is stored on
 *   the TTC total, so its HT share follows the quote's HT/TTC ratio.
 * - Costs are never reduced by the discount.
 * - A line whose internal cost is unknown makes the whole margin
 *   "non calculable": no partial figure is presented as the quote margin.
 */

export type MarginStatus = 'empty' | 'complete' | 'incomplete';

export interface MissingCostLine {
  categoryIndex: number;
  itemIndex: number;
  categoryName: string;
  poste: string;
  amountHt: number;
}

export interface QuoteMarginSummary {
  status: MarginStatus;
  grossSalesHt: number;
  discountHt: number;
  netSalesHt: number;
  /** Sum of known costs; the full cost only when status is complete. */
  knownCost: number;
  costedLines: number;
  billableLines: number;
  missing: MissingCostLine[];
  /** HT amount of the lines without cost. */
  uncoveredHt: number;
  margin: number | null;
  /** Taux de marque: margin / net sales HT. */
  markRate: number | null;
  /** Taux de marge: margin / cost. */
  marginRate: number | null;
}

export interface MarginInput {
  categories: EstimateCategory[];
  total_ht?: number | null;
  total_ttc?: number | null;
  discount_amount?: number | null;
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * Known internal cost of one line, or null when unknown. An explicit
 * cost_price wins; otherwise both material and labour totals are needed.
 */
export function lineCost(item: Pick<EstimateItem, 'cost_price' | 'materials_cost' | 'labor_cost'>): number | null {
  if (finite(item.cost_price) && item.cost_price >= 0) return item.cost_price;
  if (finite(item.materials_cost) && finite(item.labor_cost) && item.materials_cost >= 0 && item.labor_cost >= 0) {
    return roundCents(item.materials_cost + item.labor_cost);
  }
  return null;
}

export function quoteMarginSummary(estimate: MarginInput): QuoteMarginSummary {
  let grossSalesHt = 0;
  let knownCost = 0;
  let costedLines = 0;
  let billableLines = 0;
  const missing: MissingCostLine[] = [];

  estimate.categories.forEach((category, categoryIndex) => {
    category.items.forEach((item, itemIndex) => {
      const amountHt = finite(item.amount_ht) ? item.amount_ht : 0;
      grossSalesHt += amountHt;
      const cost = lineCost(item);
      if (amountHt === 0 && cost === null) return;
      billableLines += 1;
      if (cost === null) {
        missing.push({ categoryIndex, itemIndex, categoryName: category.name, poste: item.poste, amountHt });
      } else {
        knownCost += cost;
        costedLines += 1;
      }
    });
  });

  grossSalesHt = roundCents(grossSalesHt);
  knownCost = roundCents(knownCost);
  const totalHt = finite(estimate.total_ht) ? estimate.total_ht : grossSalesHt;
  const totalTtc = finite(estimate.total_ttc) ? estimate.total_ttc : 0;
  const discountTtc = finite(estimate.discount_amount) && estimate.discount_amount > 0 ? estimate.discount_amount : 0;
  const discountHt = totalTtc > 0 ? roundCents(Math.min(discountTtc, totalTtc) * totalHt / totalTtc) : 0;
  const netSalesHt = roundCents(Math.max(0, grossSalesHt - discountHt));
  const uncoveredHt = roundCents(missing.reduce((sum, line) => sum + line.amountHt, 0));

  const status: MarginStatus = billableLines === 0 ? 'empty' : missing.length ? 'incomplete' : 'complete';
  const margin = status === 'complete' ? roundCents(netSalesHt - knownCost) : null;
  return {
    status, grossSalesHt, discountHt, netSalesHt, knownCost, costedLines, billableLines, missing, uncoveredHt,
    margin,
    markRate: margin !== null && netSalesHt > 0 ? margin / netSalesHt : null,
    marginRate: margin !== null && knownCost > 0 ? margin / knownCost : null,
  };
}
