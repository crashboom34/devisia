import { describe, expect, it } from 'vitest';
import type { EstimateCategory, EstimateItem } from '../lib/pricing/engine';
import { lineCost, quoteMarginSummary } from '../lib/quote-margin';

function line(poste: string, amount_ht: number, costs: Partial<EstimateItem> = {}): EstimateItem {
  return {
    poste, description: '', quantity: 1, unit: 'u', unit_price_ht: amount_ht, amount_ht,
    tva_percent: 10, tva_amount: amount_ht * 0.1, amount_ttc: amount_ht * 1.1, ...costs,
  };
}

function category(name: string, items: EstimateItem[]): EstimateCategory {
  return { name, description: '', items, subtotal_ht: 0, subtotal_tva: 0, subtotal_ttc: 0 };
}

describe('coût connu d’une ligne', () => {
  it.each([
    ['prix de revient explicite', { cost_price: 120, materials_cost: 1, labor_cost: 1 }, 120],
    ['matériaux et main-d’œuvre', { materials_cost: 80.1, labor_cost: 39.2 }, 119.3],
    ['main-d’œuvre nulle mais connue', { materials_cost: 50, labor_cost: 0 }, 50],
    ['main-d’œuvre absente', { materials_cost: 50 }, null],
    ['aucun coût', {}, null],
    ['coût négatif', { cost_price: -5 }, null],
    ['coût non fini', { materials_cost: Number.NaN, labor_cost: 3 }, null],
  ])('%s', (_label, costs, expected) => {
    expect(lineCost(costs)).toBe(expected);
  });
});

describe('marge prévisionnelle d’un devis', () => {
  it('calcule marge, taux de marque et taux de marge quand tout est chiffré', () => {
    const summary = quoteMarginSummary({ categories: [
      category('Plomberie', [line('Receveur', 760, { materials_cost: 501, labor_cost: 180 })]),
      category('Carrelage', [line('Faïence', 725, { cost_price: 575 })]),
    ] });
    expect(summary).toMatchObject({
      status: 'complete', grossSalesHt: 1485, discountHt: 0, netSalesHt: 1485, knownCost: 1256,
      costedLines: 2, billableLines: 2, missing: [], uncoveredHt: 0, margin: 229,
    });
    expect(summary.markRate).toBeCloseTo(229 / 1485, 12);
    expect(summary.marginRate).toBeCloseTo(229 / 1256, 12);
  });

  it('applique la remise aux ventes sans réduire les coûts', () => {
    // Remise de 110 € TTC sur 1 100 € TTC à 10 % : 100 € HT.
    const summary = quoteMarginSummary({
      categories: [category('Lot', [line('Ouvrage', 1000, { cost_price: 700 })])],
      total_ht: 1000, total_ttc: 1100, discount_amount: 110,
    });
    expect(summary).toMatchObject({ discountHt: 100, netSalesHt: 900, knownCost: 700, margin: 200 });
    expect(summary.markRate).toBeCloseTo(200 / 900, 12);
  });

  it('répartit la remise selon le ratio HT/TTC réel en TVA mixte', () => {
    const summary = quoteMarginSummary({
      categories: [category('Lot', [line('A', 1000, { cost_price: 500 }), line('B', 1000, { cost_price: 500 })])],
      total_ht: 2000, total_ttc: 2300, discount_amount: 230,
    });
    expect(summary.discountHt).toBe(200);
    expect(summary.margin).toBe(800);
  });

  it('ne publie aucune marge quand une ligne n’a pas de coût', () => {
    const summary = quoteMarginSummary({ categories: [
      category('Démolition', [line('Dépose', 300, { cost_price: 100 })]),
      category('Électricité', [line('Prises', 0), line('Tableau', 450)]),
    ] });
    expect(summary).toMatchObject({
      status: 'incomplete', margin: null, markRate: null, marginRate: null,
      knownCost: 100, costedLines: 1, billableLines: 2, uncoveredHt: 450,
    });
    expect(summary.missing).toEqual([{ categoryIndex: 1, itemIndex: 1, categoryName: 'Électricité', poste: 'Tableau', amountHt: 450 }]);
  });

  it('compte une ligne gratuite mais chiffrée dans les coûts', () => {
    const summary = quoteMarginSummary({ categories: [category('Lot', [line('Geste commercial', 0, { cost_price: 40 }), line('Pose', 200, { cost_price: 100 })])] });
    expect(summary).toMatchObject({ status: 'complete', knownCost: 140, margin: 60, billableLines: 2 });
  });

  it('signale une marge négative sans la masquer', () => {
    const summary = quoteMarginSummary({ categories: [category('Lot', [line('Pose', 500, { cost_price: 620 })])] });
    expect(summary.margin).toBe(-120);
    expect(summary.markRate).toBeCloseTo(-0.24, 12);
  });

  it('reste vide sans ligne facturable', () => {
    expect(quoteMarginSummary({ categories: [] })).toMatchObject({ status: 'empty', margin: null, billableLines: 0 });
    expect(quoteMarginSummary({ categories: [category('Lot', [line('Vide', 0)])] }).status).toBe('empty');
  });

  it('ne divise pas par zéro', () => {
    const summary = quoteMarginSummary({
      categories: [category('Lot', [line('Offert', 100, { cost_price: 0 })])],
      total_ht: 100, total_ttc: 110, discount_amount: 110,
    });
    expect(summary).toMatchObject({ netSalesHt: 0, margin: 0, markRate: null, marginRate: null });
  });

  it('borne une remise supérieure au total', () => {
    const summary = quoteMarginSummary({
      categories: [category('Lot', [line('Pose', 100, { cost_price: 50 })])],
      total_ht: 100, total_ttc: 110, discount_amount: 999,
    });
    expect(summary.discountHt).toBe(100);
    expect(summary.netSalesHt).toBe(0);
  });
});
