import { describe, expect, it } from 'vitest';
import { buildClientEstimateExport } from '../lib/client-estimate-export';

describe('client estimate export', () => {
  it.each([50, 150, 500])('conserve un intitulé de %i caractères et sa description multiligne', (length) => {
    const poste = `Poste ${'x'.repeat(length - 6)}`;
    const description = `Préparation complète du support.\n${'Description technique détaillée. '.repeat(12)}`;
    const exported = buildClientEstimateExport({
      totalHt: 100,
      totalTva: 20,
      totalTtc: 120,
      categories: [{
        name: 'Lot de contrôle',
        description: '',
        subtotal_ht: 100,
        subtotal_tva: 20,
        subtotal_ttc: 120,
        items: [{
          poste,
          description,
          quantity: 1,
          unit: 'u',
          unit_price_ht: 100,
          amount_ht: 100,
          tva_percent: 20,
          tva_amount: 20,
          amount_ttc: 120,
        }],
      }],
    });

    expect(exported.categories[0].items[0]).toMatchObject({ poste, description });
    expect(exported.categories[0].items[0].poste).toHaveLength(length);
    expect(exported.categories[0].items[0].description).toContain('\n');
  });

  it('conserve les données commerciales et supprime tous les coûts internes', () => {
    const exported = buildClientEstimateExport({
      estimateNumber: 'DEV-2026-001',
      projectTitle: 'Terrasse Dupont',
      clientName: 'Client QA',
      estimateDate: '2026-09-29',
      validityDays: 30,
      paymentTerms: '30 % à la commande',
      executionDelay: '4 semaines',
      depositRequired: 30,
      specialConditions: 'Sous réserve du support',
      optionsNotIncluded: 'Pergola à chiffrer séparément',
      totalHt: 1_000,
      totalTva: 200,
      totalTtc: 1_200,
      discountAmount: 0,
      categories: [{
        name: 'Terrasse',
        description: 'Travaux extérieurs',
        subtotal_ht: 1_000,
        subtotal_tva: 200,
        subtotal_ttc: 1_200,
        items: [{
          poste: 'Pose travertin', description: 'Fourniture et pose', quantity: 10, unit: 'm²',
          unit_price_ht: 100, amount_ht: 1_000, tva_percent: 20, tva_amount: 200, amount_ttc: 1_200,
          materials_cost: 320, labor_cost: 250, cost_price: 570, sell_price: 1_000,
        }],
      }],
    });

    expect(exported.categories[0].items[0]).toEqual({
      poste: 'Pose travertin', description: 'Fourniture et pose', quantity: 10, unit: 'm²',
      unitPriceHt: 100, amountHt: 1_000, vatPercent: 20, vatAmount: 200, amountTtc: 1_200,
    });
    expect(JSON.stringify(exported)).not.toMatch(/materials_cost|labor_cost|cost_price|sell_price/i);
    expect(exported.vatBreakdown).toEqual([{ rate: 20, baseHt: 1_000, vatAmount: 200 }]);
    expect(exported.optionsNotIncluded).toBe('Pergola à chiffrer séparément');
    expect(exported.missingInformation).toEqual([
      'Identité de l’entreprise',
      'Adresse de l’entreprise',
      'Informations légales de l’entreprise',
      'Adresse du client',
      'Adresse du chantier',
    ]);
  });

  it('ventile plusieurs taux de TVA sans recalculer les montants commerciaux', () => {
    const exported = buildClientEstimateExport({
      companyName: 'Entreprise QA', companyAddress: '1 rue du Test', companyLegalDetails: 'RNE QA',
      estimateNumber: 'DEV-QA', projectTitle: 'Rénovation synthétique', projectAddress: 'Adresse QA',
      estimateDate: '2026-12-03', validityDays: 30,
      clientName: 'Client QA', clientAddress: 'Adresse client QA', totalHt: 200, totalTva: 30, totalTtc: 230,
      categories: [{
        name: 'Lot', description: '', subtotal_ht: 200, subtotal_tva: 30, subtotal_ttc: 230,
        items: [
          { poste: 'A', description: '', quantity: 1, unit: 'u', unit_price_ht: 100, amount_ht: 100, tva_percent: 10, tva_amount: 10, amount_ttc: 110 },
          { poste: 'B', description: '', quantity: 1, unit: 'u', unit_price_ht: 100, amount_ht: 100, tva_percent: 20, tva_amount: 20, amount_ttc: 120 },
        ],
      }],
    });

    expect(exported.vatBreakdown).toEqual([
      { rate: 10, baseHt: 100, vatAmount: 10 },
      { rate: 20, baseHt: 100, vatAmount: 20 },
    ]);
    expect(exported.missingInformation).toEqual([]);
  });

  it('signale une date et une durée de validité absentes avant envoi', () => {
    const exported = buildClientEstimateExport({
      companyName: 'Entreprise QA', companyAddress: '1 rue du Test', companyLegalDetails: 'RNE QA',
      estimateNumber: 'DEV-QA', projectTitle: 'Rénovation synthétique', projectAddress: 'Adresse QA',
      clientName: 'Client QA', clientAddress: 'Adresse client QA', totalHt: 100, totalTva: 20, totalTtc: 120,
      categories: [{
        name: 'Lot', description: '', subtotal_ht: 100, subtotal_tva: 20, subtotal_ttc: 120,
        items: [{ poste: 'A', description: '', quantity: 1, unit: 'u', unit_price_ht: 100, amount_ht: 100, tva_percent: 20, tva_amount: 20, amount_ttc: 120 }],
      }],
    });

    expect(exported.missingInformation).toContain('Date du devis');
    expect(exported.missingInformation).toContain('Durée de validité');
    expect(new Set(exported.missingInformation).size).toBe(exported.missingInformation.length);
  });

  it('normalise les sous-totaux historiques depuis les lignes et ne produit aucun NaN', () => {
    const exported = buildClientEstimateExport({
      companyName: 'Entreprise QA', companyAddress: '1 rue du Test', companyLegalDetails: 'RNE QA',
      estimateNumber: 'DEV-QA', projectTitle: 'Rénovation synthétique', projectAddress: 'Adresse QA',
      clientName: 'Client QA', clientAddress: 'Adresse client QA', totalHt: 150, totalTva: 15, totalTtc: 165,
      categories: [{
        name: 'Lot historique', description: '',
        subtotal_ht: Number.NaN, subtotal_tva: Number.NaN, subtotal_ttc: Number.NaN,
        items: [{ poste: 'A', description: '', quantity: 3, unit: 'u', unit_price_ht: 50, amount_ht: 0, tva_percent: 10, tva_amount: 0, amount_ttc: 0 }],
      }],
    });

    expect(exported.categories[0]).toMatchObject({ subtotalHt: 150, subtotalTva: 15, subtotalTtc: 165 });
    expect(exported.totalsConsistent).toBe(true);
    expect(JSON.stringify(exported)).not.toMatch(/NaN|undefined/);
  });

  it('signale un écart de total sans inventer un montant', () => {
    const exported = buildClientEstimateExport({
      totalHt: 151, totalTva: 15, totalTtc: 166,
      categories: [{
        name: 'Lot', description: '', subtotal_ht: 150, subtotal_tva: 15, subtotal_ttc: 165,
        items: [{ poste: 'A', description: '', quantity: 3, unit: 'u', unit_price_ht: 50, amount_ht: 150, tva_percent: 10, tva_amount: 15, amount_ttc: 165 }],
      }],
    });

    expect(exported.totalHt).toBe(151);
    expect(exported.totalsConsistent).toBe(false);
    expect(exported.missingInformation).toContain('Totaux du devis à vérifier');
  });

  it('conserve les montants de ligne persistés d’un devis accepté historique', () => {
    const exported = buildClientEstimateExport({
      totalHt: 90, totalTva: 9, totalTtc: 99, preserveStoredAmounts: true,
      categories: [{
        name: 'Lot accepté', description: '', subtotal_ht: Number.NaN, subtotal_tva: Number.NaN, subtotal_ttc: Number.NaN,
        items: [{ poste: 'Prix contractuel', description: '', quantity: 2, unit: 'u', unit_price_ht: 50, amount_ht: 90, tva_percent: 10, tva_amount: 9, amount_ttc: 99 }],
      }],
    });

    expect(exported.categories[0]).toMatchObject({ subtotalHt: 90, subtotalTva: 9, subtotalTtc: 99 });
    expect(exported.categories[0].items[0].amountHt).toBe(90);
    expect(exported.totalsConsistent).toBe(true);
  });
});
