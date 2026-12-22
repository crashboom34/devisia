import { describe, expect, it } from 'vitest';
import { changeLineCost, costBasisOf, scaleLineCosts } from '../supabase/functions/_shared/quote-line-costs';
import { applyQuoteOperations, type CommandCategory } from '../supabase/functions/_shared/quote-command';
import { assemblyToLine, type QuoteAssembly } from '../lib/quote-assemblies';
import { recalculateManualEstimate } from '../lib/manual-estimate';
import { quoteMarginSummary } from '../lib/quote-margin';
import { recalculateEstimateTotals, type EstimateCategory, type EstimateItem } from '../lib/pricing/engine';

const assembly: QuoteAssembly = {
  id: 'a', name: 'Peinture murs', description: '', unit: 'm²', unit_price_ht: 32, tva_percent: 10,
  material_cost: 8, labor_minutes: 20, hourly_cost: 36, price_source: null, price_observed_on: null, version: 1, archived: false,
} as QuoteAssembly;

const quote = (...items: EstimateItem[]): EstimateCategory[] => recalculateEstimateTotals([
  { name: 'Lot', description: '', items, subtotal_ht: 0, subtotal_tva: 0, subtotal_ttc: 0 },
]).categories;

const summary = (categories: EstimateCategory[]) => quoteMarginSummary(recalculateManualEstimate({ categories }, categories));

const importedLine = (): EstimateItem => ({
  cost_line_key: 'new-1', poste: 'Cloison', description: '', quantity: 10, unit: 'm²', unit_price_ht: 50,
  amount_ht: 500, tva_percent: 20, tva_amount: 100, amount_ttc: 600,
});

describe('an unknown cost component stays unknown', () => {
  it('does not claim a margin when only materials are entered on an imported line', () => {
    const line = changeLineCost(importedLine(), 'materials_cost', 200);
    expect(line.materials_cost).toBe(200);
    expect(line.labor_cost).toBeUndefined();
    expect(line.cost_price ?? null).toBeNull();
    expect(summary(quote(line)).status).toBe('incomplete');
    expect(summary(quote(line)).margin).toBeNull();
  });

  it('accepts an explicit zero as a known cost', () => {
    const line = changeLineCost(changeLineCost(importedLine(), 'materials_cost', 200), 'labor_cost', 0);
    expect(line.cost_price).toBe(200);
    expect(summary(quote(line))).toMatchObject({ status: 'complete', margin: 300 });
  });

  it('returns to unknown when a component is cleared', () => {
    const known = changeLineCost(changeLineCost(importedLine(), 'materials_cost', 200), 'labor_cost', 100);
    const cleared = changeLineCost(known, 'labor_cost', undefined);
    expect('labor_cost' in cleared).toBe(false);
    expect(summary(quote(cleared)).status).toBe('incomplete');
  });
});

describe('internal costs follow the quantity', () => {
  it('keeps the margin rate of a library line when its quantity grows', () => {
    const line = assemblyToLine(assembly, 10);
    const basis = costBasisOf(line)!;
    const grown = { ...line, quantity: 100, ...scaleLineCosts(basis, 100) };
    expect(grown).toMatchObject({ materials_cost: 800, labor_cost: 1200, cost_price: 2000 });
    expect(summary(quote(grown)).markRate).toBeCloseTo(summary(quote(line)).markRate!, 10);
  });

  it('does not drift or lose costs through intermediate keystrokes', () => {
    const line = { ...assemblyToLine(assembly, 3), materials_cost: 10.01, labor_cost: 20.02, cost_price: 30.03 };
    const basis = costBasisOf(line)!;
    for (const quantity of [0, 1, 0.3, 33]) scaleLineCosts(basis, quantity);
    expect(scaleLineCosts(basis, 3)).toEqual({ materials_cost: 10.01, labor_cost: 20.02, cost_price: 30.03 });
  });

  it('scales only what is known, and an explicit total cost alone', () => {
    expect(scaleLineCosts(costBasisOf({ ...importedLine(), materials_cost: 200 })!, 20)).toEqual({ materials_cost: 400 });
    expect(scaleLineCosts(costBasisOf({ ...importedLine(), cost_price: 300 })!, 5)).toEqual({ cost_price: 150 });
  });

  it('has no basis without a cost or a usable quantity', () => {
    expect(costBasisOf(importedLine())).toBeNull();
    expect(costBasisOf({ ...importedLine(), quantity: 0, materials_cost: 5 })).toBeNull();
  });

  it('applies the same rule to an AI quantity change and still asks for a review', () => {
    const source = quote(assemblyToLine(assembly, 10, 'new-1'));
    const applied = applyQuoteOperations(source as CommandCategory[], 0,
      [{ type: 'update_line', line: 'L1.1', changes: { quantity: 100 }, reason: '' }], { newKey: () => 'new-x' });
    expect(applied.categories[0].items[0]).toMatchObject({ quantity: 100, materials_cost: 800, labor_cost: 1200, cost_price: 2000 });
    expect(applied.changes[0].internalCostsToReview).toBe(true);
    expect(source[0].items[0].materials_cost).toBe(80);
  });
});
