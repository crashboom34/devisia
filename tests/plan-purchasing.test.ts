import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PlanPurchasingList } from '@/components/plans-metres/PlanPurchasingList';
import { buildPurchaseList } from '@/lib/plans-metres/purchasing';

const measurement = { id: 'floor', label: 'Sol · Séjour', quantity: 20, unit: 'm²' };

describe('plan purchasing calculations', () => {
  it('sépare travaux, besoin avec pertes, commande et conditionnements', () => {
    const [row] = buildPurchaseList([measurement], { floor: { wastePercent: 10, packSize: 5 } });
    expect(row).toMatchObject({
      workQuantity: 20,
      requiredPurchaseQuantity: 22,
      orderQuantity: 25,
      packSize: 5,
      packCount: 5,
      pricingStatus: 'missing_price',
      totalHtCents: null,
    });
  });

  it('calcule en centimes un prix par conditionnement avec provenance explicite', () => {
    const [row] = buildPurchaseList(
      [measurement],
      { floor: { wastePercent: 10, packSize: 5 } },
      { floor: {
        priceHtCents: 2_500,
        basis: 'pack',
        provenance: { kind: 'supplier_quote', label: 'Devis négoce', reference: 'DV-42' },
        vendor: { name: 'Négoce test', reference: 'Compte pro' },
      } },
    );
    expect(row).toMatchObject({
      pricingStatus: 'priced',
      unitPriceHtCents: 2_500,
      totalHtCents: 12_500,
      priceProvenance: { label: 'Devis négoce', reference: 'DV-42' },
      vendorProvenance: { name: 'Négoce test' },
    });
  });

  it('refuse un prix par conditionnement sans conditionnement calculé', () => {
    const [row] = buildPurchaseList(
      [measurement],
      { floor: { wastePercent: 0 } },
      { floor: { priceHtCents: 2_500, basis: 'pack', provenance: { kind: 'manual', label: 'Saisie artisan' } } },
    );
    expect(row.pricingStatus).toBe('incompatible_price_basis');
    expect(row.totalHtCents).toBeNull();
  });

  it.each([
    { priceHtCents: 12.5, basis: 'purchase_unit' as const, provenance: { kind: 'manual' as const, label: 'Saisie artisan' } },
    { priceHtCents: 1250, basis: 'purchase_unit' as const, provenance: { kind: 'manual' as const, label: ' ' } },
    { priceHtCents: 1250, basis: 'purchase_unit' as const, provenance: { kind: 'manual' as const, label: 'Saisie artisan' }, vendor: { name: ' ' } },
  ])('refuse un prix ambigu ou sa provenance incomplète', (price) => {
    const [row] = buildPurchaseList([measurement], { floor: { wastePercent: 0 } }, { floor: price });
    expect(row.pricingStatus).toBe('invalid_price');
    expect(row.unitPriceHtCents).toBeNull();
    expect(row.totalHtCents).toBeNull();
  });
});

describe('plan purchasing UI', () => {
  it('affiche explicitement les quantités séparées et les prix/fournisseurs manquants', () => {
    const html = renderToStaticMarkup(createElement(PlanPurchasingList, {
      measurements: [measurement],
      pricingInputs: { floor: { wastePercent: 10, packSize: 5 } },
    }));
    expect(html).toContain('Liste d’approvisionnement');
    expect(html).toContain('Travaux mesurés');
    expect(html).toContain('Besoin avec pertes');
    expect(html).toContain('À commander');
    expect(html).toContain('Prix manquant');
    expect(html).toContain('Source du prix');
    expect(html).toContain('Fournisseur');
    expect(html).toContain('Non renseigné');
  });
});
