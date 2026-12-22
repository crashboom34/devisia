// Observed behaviour of VAT and discounts, from the lines to the client document. These tests
// describe what exists and quantify the gap explained in docs/metier/TVA-REMISES-DIAGNOSTIC-V26.md.
// The day the presentation is corrected, the two tests marked « écart » must change on purpose.
import { describe, expect, it } from 'vitest';
import { buildClientEstimateExport } from '../lib/client-estimate-export';
import { recalculateManualEstimate } from '../lib/manual-estimate';
import type { EstimateCategory } from '../lib/pricing/engine';

const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const line = (quantity: number, price: number, vat: number) => ({
  poste: 'Poste', description: '', quantity, unit: 'u', unit_price_ht: price, tva_percent: vat, amount_ht: 0, tva_amount: 0, amount_ttc: 0,
});
const lot = (...items: ReturnType<typeof line>[]): EstimateCategory[] =>
  [{ name: 'Lot', description: '', items, subtotal_ht: 0, subtotal_tva: 0, subtotal_ttc: 0 }];

function document(categories: EstimateCategory[], discount: { discount_percent?: number; discount_amount?: number } = {}) {
  const quote = recalculateManualEstimate({ categories, ...discount }, categories);
  const printed = buildClientEstimateExport({
    categories: quote.categories, totalHt: quote.total_ht, totalTva: quote.total_tva, totalTtc: quote.total_ttc, discountAmount: quote.discount_amount,
  });
  return { quote, printed, payable: cents(printed.totalTtc - (printed.discountAmount ?? 0)) };
}
/** Bases and VAT due once the discount is spread over the rates in proportion of their TTC. */
function afterDiscount({ printed }: ReturnType<typeof document>) {
  const ratio = 1 - (printed.discountAmount ?? 0) / printed.totalTtc;
  const rates = printed.vatBreakdown.map(({ rate, baseHt }) => ({ rate, baseHt: cents(baseHt * ratio), vat: cents(cents(baseHt * ratio) * rate / 100) }));
  const base = cents(rates.reduce((sum, entry) => sum + entry.baseHt, 0));
  const vat = cents(rates.reduce((sum, entry) => sum + entry.vat, 0));
  return { rates, base, vat, ttc: cents(base + vat) };
}

describe('TVA et remises : comportement constaté', () => {
  it('sans remise, plusieurs taux : bases, TVA et TTC concordent', () => {
    const { printed, payable } = document(lot(line(10, 100, 10), line(2, 250, 20), line(3, 40, 5.5)));
    expect(printed.vatBreakdown).toEqual([
      { rate: 5.5, baseHt: 120, vatAmount: 6.6 }, { rate: 10, baseHt: 1000, vatAmount: 100 }, { rate: 20, baseHt: 500, vatAmount: 100 },
    ]);
    expect([printed.totalHt, printed.totalTva, payable, printed.totalsConsistent]).toEqual([1620, 206.6, 1826.6, true]);
  });

  it('remise en pourcentage : le TTC à payer est exact', () => {
    const quote = document(lot(line(1, 3594.8, 10), line(1, 448, 20)), { discount_percent: 10 });
    expect(quote.payable).toBe(4042.69);
    expect(afterDiscount(quote)).toEqual({
      rates: [{ rate: 10, baseHt: 3235.32, vat: 323.53 }, { rate: 20, baseHt: 403.2, vat: 80.64 }], base: 3638.52, vat: 404.17, ttc: 4042.69,
    });
  });

  it('écart : la TVA et les bases imprimées restent celles d’avant remise', () => {
    const quote = document(lot(line(1, 3594.8, 10), line(1, 448, 20)), { discount_percent: 10 });
    expect(quote.printed.totalTva).toBe(449.08);
    expect(cents(quote.printed.totalTva - afterDiscount(quote).vat)).toBe(44.91);
  });

  it('écart : une remise fixe en euros est un montant TTC, sans base ni taux', () => {
    const quote = document(lot(line(1, 1000, 10), line(1, 1000, 20)), { discount_amount: 230 });
    expect(quote.payable).toBe(2070);
    expect(quote.printed.totalTva).toBe(300);
    // The convention changes the VAT due: pro rata of both rates, or only the 20 % work.
    expect(afterDiscount(quote).vat).toBe(270);
    expect(cents(300 - (230 - cents(230 / 1.2)))).toBe(261.67);
  });

  it('arrondi : la TVA est arrondie ligne par ligne, pas sur la base du taux', () => {
    const { printed } = document(lot(...Array.from({ length: 10 }, () => line(1, 10.02, 20))));
    expect(printed.vatBreakdown).toEqual([{ rate: 20, baseHt: 100.2, vatAmount: 20 }]);
    expect(cents(100.2 * 0.2)).toBe(20.04);
  });
});
