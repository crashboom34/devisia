import { describe, expect, it } from 'vitest';
import { buildClientEstimateExport } from '../lib/client-estimate-export';
import { matchTce, uncoveredTceQuoteItems } from '../lib/tce/rapprochement';
import type { TceQuote, TceStudy } from '../lib/tce/types';

const study: TceStudy = {
  lines: [
    { code: 'GO-01', unit: 'm²', net: 69.12, installed: 69.12, withWaste: 72.576, packs: 3, purchased: 75, hours: 2.88, materialCents: 11520, labourCents: 12096, totalCents: 23616 },
    { code: 'DB-01', unit: 'm²', net: 14.3432, installed: 14.3432, withWaste: 15.490656, packs: 6, purchased: 18, hours: 7.1716, materialCents: 14940, labourCents: 30121, totalCents: 45061 },
    { code: 'PE-01', unit: 'm²', net: 80.4232, installed: 80.4232, withWaste: 84.44436, packs: 4, purchased: 100, hours: 16.08464, materialCents: 25000, labourCents: 64339, totalCents: 89339 },
    { code: 'EL-01', unit: 'u', net: 21, installed: 21, withWaste: 21, packs: 3, purchased: 30, hours: 5.25, materialCents: 14400, labourCents: 24150, totalCents: 38550 },
  ],
  materialCents: 65860,
  labourCents: 130706,
  totalCents: 196566,
  hours: 31.38624,
};

const quote: TceQuote = {
  id: 'quote-accepted-v3',
  number: 'DEV-2026-0042',
  status: 'accepted',
  fingerprint: 'quote-v3',
  items: [
    { id: 'item-go', code: 'GO-01', label: 'Film sous dalle', unit: 'm²', quantity: 69.12, unitPriceCents: 900 },
    { id: 'item-db', code: 'DB-01', label: 'Doublage sud', unit: 'm²', quantity: 14, unitPriceCents: 7200 },
    { id: 'item-pe', code: 'PE-01', label: 'Peinture quatre façades', unit: 'ml', quantity: 80.4232, unitPriceCents: 3100 },
    { id: 'item-el', code: 'EL-01', label: 'Appareillages', unit: 'u', quantity: 21, unitPriceCents: 6800, option: true },
  ],
};

describe('read-only TCE quote matching', () => {
  it('reports exact, quantity, unit and option statuses with installed-minus-quote deltas', () => {
    expect(matchTce(study, quote, 'quote-v3')).toEqual([
      { code: 'GO-01', status: 'matched', item: quote.items[0], delta: 0 },
      { code: 'DB-01', status: 'quantity', item: quote.items[1], delta: 0.3432 },
      { code: 'PE-01', status: 'unit', item: quote.items[2], delta: null },
      { code: 'EL-01', status: 'option', item: quote.items[3], delta: 0 },
    ]);
  });

  it('marks absent and ambiguous posts without choosing for the artisan', () => {
    const missing = { ...quote, items: quote.items.filter((item) => item.code !== 'GO-01') };
    expect(matchTce(study, missing, 'quote-v3')[0]).toEqual({ code: 'GO-01', status: 'missing', item: null, delta: null });

    const duplicate = { ...quote, items: [...quote.items, { ...quote.items[0], id: 'item-go-revision-2' }] };
    expect(matchTce(study, duplicate, 'quote-v3')[0]).toEqual({ code: 'GO-01', status: 'ambiguous', item: null, delta: null });
  });

  it.each([
    ['fingerprint drift', { ...quote, fingerprint: 'quote-v4' }],
    ['unfrozen situation', { ...quote, status: 'sent' }],
  ])('marks every comparison stale on %s', (_label, staleQuote) => {
    expect(matchTce(study, staleQuote, 'quote-v3')).toEqual(study.lines.map((line) => ({ code: line.code, status: 'stale', item: null, delta: null })));
  });

  it('allows a draft only when its exact fingerprint is the frozen reference', () => {
    expect(matchTce(study, { ...quote, status: 'draft' }, 'quote-v3')[0]?.status).toBe('matched');
    expect(matchTce(study, { ...quote, status: 'draft', fingerprint: 'edited' }, 'quote-v3')[0]?.status).toBe('stale');
  });

  it.each([
    ['missing price', { ...quote.items[0], unitPriceCents: 0 }],
    ['fractional cents', { ...quote.items[0], unitPriceCents: 900.5 }],
    ['invalid quantity', { ...quote.items[0], quantity: Number.NaN }],
  ])('refuses incomplete or invalid quote items: %s', (_label, invalidItem) => {
    const invalidQuote = { ...quote, items: quote.items.map((item, index) => index === 0 ? invalidItem : item) };
    expect(() => matchTce(study, invalidQuote, 'quote-v3')).toThrow();
  });

  it('returns quote posts not covered by the study and never mutates frozen inputs', () => {
    const extra = { id: 'item-extra', code: 'PL-99', label: 'Plomberie', unit: 'u', quantity: 1, unitPriceCents: 10000 };
    const quoteWithExtra: TceQuote = { ...quote, items: [...quote.items, extra] };
    const before = JSON.stringify({ study, quote: quoteWithExtra });
    Object.freeze(study.lines);
    Object.freeze(study);
    Object.freeze(quoteWithExtra.items);
    Object.freeze(quoteWithExtra);

    expect(uncoveredTceQuoteItems(study, quoteWithExtra)).toEqual([extra]);
    expect(matchTce(study, quoteWithExtra, 'quote-v3')).toHaveLength(4);
    expect(JSON.stringify({ study, quote: quoteWithExtra })).toBe(before);
  });
});

describe('historical client export boundary', () => {
  it('keeps internal TCE costs out of a stored accepted quote export', () => {
    const exported = buildClientEstimateExport({
      companyName: 'Entreprise témoin', companyAddress: '1 rue du Test', companyLegalDetails: 'Société de démonstration',
      estimateNumber: quote.number, estimateDate: '2026-12-14', validityDays: 30,
      clientName: 'Client fictif', clientAddress: '2 rue du Test', projectAddress: '3 rue du Test',
      totalHt: 622.2, totalTva: 124.44, totalTtc: 746.64, preserveStoredAmounts: true,
      categories: [{
        name: 'Gros œuvre', description: 'Quantités historiques figées', subtotal_ht: 622.2, subtotal_tva: 124.44, subtotal_ttc: 746.64,
        items: [{
          poste: 'Film sous dalle', description: 'Poste client', quantity: 69.12, unit: 'm²', unit_price_ht: 9,
          amount_ht: 622.2, tva_percent: 20, tva_amount: 124.44, amount_ttc: 746.64,
          materials_cost: 115.2, labor_cost: 120.96, cost_price: 236.16,
        }],
      }],
    });
    const payload = JSON.stringify(exported);

    expect(payload).not.toMatch(/materials_cost|labor_cost|cost_price|materialCents|labourCents|hours/);
    expect(exported.categories[0]?.items[0]).toMatchObject({ poste: 'Film sous dalle', amountHt: 622.2 });
  });
});
