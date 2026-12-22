import { describe, expect, it } from 'vitest';
import { costCoverageNotice, internalCostsVisible, reliableMarginCents, type CostCoverage } from '../lib/internal-costs';

const complete: CostCoverage = { status: 'complete', lines: 3, known_lines: 3, partial_lines: 0, unknown_lines: 0, zero_cost_lines: 0, uncovered_sale_ht_cents: 0 };

describe('internalCostsVisible', () => {
  it('follows the server, and only administrators before the migration', () => {
    expect(internalCostsVisible({ internal_costs_visible: false }, true)).toBe(false);
    expect(internalCostsVisible({ internal_costs_visible: true }, false)).toBe(true);
    expect(internalCostsVisible({}, false)).toBe(false);
    expect(internalCostsVisible({}, true)).toBe(true);
  });
});

describe('job cost coverage', () => {
  it('gives a planned margin only when every line has a cost', () => {
    expect(reliableMarginCents(4_000, complete)).toBe(4_000);
    expect(reliableMarginCents(4_000, { ...complete, status: 'partial' })).toBeNull();
    expect(reliableMarginCents(4_000, { ...complete, status: 'unknown' })).toBeNull();
    expect(reliableMarginCents(4_000, undefined)).toBeNull();
  });

  it('explains what is missing', () => {
    expect(costCoverageNotice(complete)).toBeNull();
    expect(costCoverageNotice({ ...complete, status: 'partial', partial_lines: 1, unknown_lines: 1 })).toContain('2 postes vendus sur 3');
    expect(costCoverageNotice({ ...complete, status: 'unknown' })).toContain('Aucun coût interne');
    expect(costCoverageNotice({ ...complete, zero_cost_lines: 1 })).toContain('1 poste vendu a un coût interne égal à 0 €');
    expect(costCoverageNotice(null)).toContain('inconnue');
  });
});
