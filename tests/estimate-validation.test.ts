import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  PRELIMINARY_ESTIMATE_RESPONSE_FORMAT,
  QUOTE_ESTIMATE_RESPONSE_FORMAT,
  knownInternalCosts,
  shouldRetryWithoutStructuredOutput,
  validatePreliminary,
} from '@/supabase/functions/_shared/estimate-validation';

function validEstimate() {
  return {
    categories: [{
      name: 'Plomberie',
      description: 'Réseaux et équipements',
      items: [{
        poste: 'Douche à l’italienne',
        description: 'Fourniture et pose',
        quantity: 1,
        unit: 'forfait',
        unit_price_ht: 2500,
        materials_cost: 1200,
        labor_cost: 700,
      }],
    }],
    assumptions: ['Support prêt à carreler'],
  };
}

describe('validatePreliminary', () => {
  it('recalculates finite totals and preserves internal costs', () => {
    const result = validatePreliminary(validEstimate());

    expect(result.totalHT).toBe(2500);
    expect(result.categories[0].items[0]).toMatchObject({
      amount_ht: 2500,
      materials_cost: 1200,
      labor_cost: 700,
    });
    expect(Number.isFinite(result.totalHT)).toBe(true);
    expect(JSON.stringify(result)).not.toContain('NaN');
    expect(JSON.stringify(result)).not.toContain('Infinity');
  });

  it.each([
    ['poste', { poste: '' }],
    ['quantity', { quantity: 0 }],
    ['quantity', { quantity: Number.POSITIVE_INFINITY }],
    ['unit_price_ht', { unit_price_ht: Number.NaN }],
    ['unit_price_ht', { unit_price_ht: '2500' }],
  ])('rejects an invalid %s field', (field, override) => {
    const estimate = validEstimate();
    Object.assign(estimate.categories[0].items[0], override);

    expect(() => validatePreliminary(estimate)).toThrow(`champ ${field}`);
  });

  it('keeps an unknown internal cost unknown, never 0', () => {
    const estimate = validEstimate();
    Object.assign(estimate.categories[0].items[0], { materials_cost: null, labor_cost: 700 });
    const [item] = validatePreliminary(estimate).categories[0].items;
    expect(item).not.toHaveProperty('materials_cost');
    expect(item.labor_cost).toBe(700);
    expect(knownInternalCosts({ materials_cost: null })).toEqual({});
    expect(knownInternalCosts({ materials_cost: 0, labor_cost: 12.345 })).toEqual({ materials_cost: 0, labor_cost: 12.35 });
    for (const invalid of [-1, Number.NaN, '12', 10_000_001]) {
      expect(() => knownInternalCosts({ labor_cost: invalid })).toThrow('Coût interne invalide');
    }
  });

  it('lets the model answer that a cost is unknown', () => {
    for (const format of [PRELIMINARY_ESTIMATE_RESPONSE_FORMAT, QUOTE_ESTIMATE_RESPONSE_FORMAT]) {
      const item = format.json_schema.schema.properties.categories.items.properties.items.items;
      expect(item.properties.materials_cost.type).toEqual(['number', 'null']);
      expect(item.properties.labor_cost.type).toEqual(['number', 'null']);
    }
    const prompts = readFileSync('supabase/functions/_shared/ai-prompts.ts', 'utf8');
    expect(prompts).not.toMatch(/utilise 0/);
    expect(prompts.match(/null si le coût est inconnu/g)).toHaveLength(2);
  });

  it('rejects empty lots instead of silently accepting them', () => {
    const estimate = validEstimate();
    estimate.categories[0].items = [];

    expect(() => validatePreliminary(estimate)).toThrow('champ items');
  });

  it('requires every generated item field in the structured-output schema', () => {
    const itemSchema = PRELIMINARY_ESTIMATE_RESPONSE_FORMAT.json_schema.schema
      .properties.categories.items.properties.items.items;

    expect(itemSchema.required).toEqual([
      'poste',
      'description',
      'quantity',
      'unit',
      'unit_price_ht',
      'materials_cost',
      'labor_cost',
    ]);
    expect(itemSchema.additionalProperties).toBe(false);
  });
});

describe('shouldRetryWithoutStructuredOutput', () => {
  it('downgrades only refined 400/404 responses', () => {
    expect(shouldRetryWithoutStructuredOutput(400, true)).toBe(true);
    expect(shouldRetryWithoutStructuredOutput(404, true)).toBe(true);
    expect(shouldRetryWithoutStructuredOutput(429, true)).toBe(false);
    expect(shouldRetryWithoutStructuredOutput(404, false)).toBe(false);
  });
});
