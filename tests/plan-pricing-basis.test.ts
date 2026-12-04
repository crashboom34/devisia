import { readFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PlanPricingBasis } from '@/components/plans-metres/PlanPricingBasis';
import {
  buildPricingBasisDraft,
  calculatePricingBasis,
  preparePricingInputsForQuoteProposal,
  setPricingBasisInput,
} from '@/lib/plans-metres/pricing-basis';
import { analyzePlanTakeoff, extractPdfTakeoffInput } from '@/lib/plans-metres/takeoff';

describe('plan pricing basis calculations', () => {
  it.each([
    { name: 'pertes explicites à zéro', quantity: 10, input: { wastePercent: 0 }, purchase: 10, packs: null, hours: null },
    { name: 'pertes sans conditionnement', quantity: 10, input: { wastePercent: 10 }, purchase: 11, packs: null, hours: null },
    { name: 'pertes et conditionnement', quantity: 10, input: { wastePercent: 10, packSize: 2.5 }, purchase: 12.5, packs: 5, hours: null },
    { name: 'rendement indépendant', quantity: 10, input: { unitsPerHour: 2.5 }, purchase: null, packs: null, hours: 4 },
    { name: 'arrondi déterministe à six décimales', quantity: 1, input: { wastePercent: 33.333333, unitsPerHour: 3 }, purchase: 1.333333, packs: null, hours: 0.333333 },
  ])('$name', ({ quantity, input, purchase, packs, hours }) => {
    expect(calculatePricingBasis(quantity, input)).toMatchObject({
      purchaseQuantity: purchase,
      packCount: packs,
      laborHours: hours,
    });
  });

  it('ne calcule pas l’achat quand le conditionnement est seul', () => {
    const result = calculatePricingBasis(10, { packSize: 2.5 });
    expect(result.purchaseQuantity).toBeNull();
    expect(result.packCount).toBeNull();
    expect(result.issues).toContainEqual(expect.objectContaining({ code: 'waste_required', field: 'wastePercent' }));
  });

  it.each([
    ['wastePercent', { wastePercent: -0.000001 }],
    ['wastePercent', { wastePercent: 100.000001 }],
    ['packSize', { wastePercent: 0, packSize: 0 }],
    ['packSize', { wastePercent: 0, packSize: 1_000_000.000001 }],
    ['unitsPerHour', { unitsPerHour: 0 }],
    ['unitsPerHour', { unitsPerHour: 1.0000001 }],
  ] as const)('refuse la borne ou la précision invalide de %s', (field, input) => {
    expect(calculatePricingBasis(10, input).issues).toContainEqual(expect.objectContaining({ field, severity: 'error' }));
  });

  it('construit un brouillon versionné limité aux métrés sélectionnés et sans résultats calculés', () => {
    const all = {
      floor: { wastePercent: 5, packSize: 2.5 },
      wall: { wastePercent: 10, unitsPerHour: 4 },
    };
    const draft = buildPricingBasisDraft(['floor'], all);
    expect(draft).toEqual({
      schemaVersion: 1,
      selectedMeasurementIds: ['floor'],
      pricingInputs: { floor: { wastePercent: 5, packSize: 2.5 } },
    });
    expect(preparePricingInputsForQuoteProposal(draft)).toEqual({ floor: { wastePercent: 5, packSize: 2.5 } });
    expect(JSON.stringify(draft)).not.toMatch(/purchaseQuantity|laborHours|price/i);
  });

  it('supprime proprement les champs vides sans remplacer une absence par zéro', () => {
    const withWaste = setPricingBasisInput({}, 'floor', 'wastePercent', 0);
    expect(withWaste).toEqual({ floor: { wastePercent: 0 } });
    expect(setPricingBasisInput(withWaste, 'floor', 'wastePercent', undefined)).toEqual({});
  });
});

describe('plan pricing basis UI', () => {
  it('rend une base sans prix, les entrées artisan et les résultats calculés', () => {
    const html = renderToStaticMarkup(createElement(PlanPricingBasis, {
      measurements: [{ id: 'floor', label: 'Sol · Séjour', quantity: 20, unit: 'm²' }],
      pricingInputs: { floor: { wastePercent: 10, packSize: 5, unitsPerHour: 4 } },
      onPricingInputsChange: () => undefined,
    }));
    expect(html).toContain('Base de préchiffrage');
    expect(html).toContain('Sans prix');
    expect(html).toContain('22 m²');
    expect(html).toContain('5 h');
    expect(html).toContain('Pertes (%)');
  });
});

describe('independent manual calibration comparison', () => {
  it('retrouve deux pièces et une longueur pointées manuellement avant préchiffrage', async () => {
    const bytes = new Uint8Array(await readFile(new URL('../public/plans-takeoff-corpus/maison-plain-pied.pdf', import.meta.url)));
    const analysis = await analyzePlanTakeoff(await extractPdfTakeoffInput(bytes, {
      documentId: 'manual-comparison', versionId: 'manual-comparison-v1', page: 1,
    }));
    const manualReference = [
      { label: 'Sol · Séjour', quantity: 20, unit: 'm²', wastePercent: 10, packSize: 5, purchase: 25 },
      { label: 'Sol · Cuisine', quantity: 12, unit: 'm²', wastePercent: 5, packSize: 2.5, purchase: 15 },
      { label: 'Périmètre intérieur · Séjour', quantity: 18, unit: 'm', wastePercent: 0, packSize: 3, purchase: 18 },
    ];
    for (const reference of manualReference) {
      const measurement = analysis.measurements.find((item) => item.label === reference.label);
      expect(measurement).toMatchObject({ quantity: reference.quantity, unit: reference.unit });
      expect(calculatePricingBasis(measurement!.quantity, reference).purchaseQuantity).toBe(reference.purchase);
    }
  }, 15_000);
});
