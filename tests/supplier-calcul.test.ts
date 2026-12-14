import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  analysePurchases,
  compareOffers,
  detailFor,
  type ApprovedSupplierDocument,
  type OfferComparison,
  type PurchaseAnalysisResult,
  type SupplierDetailResult,
  type SupplierDocument,
  type SupplierIssue,
} from '../lib/suppliers/calcul';

const documents = {
  A: { code: 'A', supplier: 'Nord Elec', kind: 'offer', number: 'NE-2601', date: '2026-12-01', currency: 'EUR', reference: 'NE10', product: 'EL-01', unit: 'box', pack: 10, count: 3, unitCents: 4800, discountBps: 500, freightCents: 600, taxBps: 2000, htCents: 14280, vatCents: 2856, ttcCents: 17136, related: null, uncertain: false },
  B: { code: 'B', supplier: 'Sud Appareillage', kind: 'offer', number: 'SA-804', date: '2026-12-02', currency: 'EUR', reference: 'SA-U', product: 'EL-01', unit: 'each', pack: 1, count: 21, unitCents: 645, discountBps: 250, freightCents: 750, taxBps: 2000, htCents: 13956, vatCents: 2791, ttcCents: 16747, related: null, uncertain: true },
  F: { code: 'F', supplier: 'Nord Elec', kind: 'invoice', number: 'NE-F312', date: '2026-12-08', currency: 'EUR', reference: 'NE10', product: 'EL-01', unit: 'box', pack: 10, count: 2, unitCents: 4800, discountBps: 500, freightCents: 600, taxBps: 2000, htCents: 9720, vatCents: 1944, ttcCents: 11664, related: 'NE-2601', uncertain: false },
  C: { code: 'C', supplier: 'Nord Elec', kind: 'credit', number: 'NE-A47', date: '2026-12-11', currency: 'EUR', reference: 'NE10', product: 'EL-01', unit: 'box', pack: 10, count: 1, unitCents: 4800, discountBps: 500, freightCents: 0, taxBps: 2000, htCents: 4560, vatCents: 912, ttcCents: 5472, related: 'NE-F312', uncertain: false },
  X: { code: 'X', supplier: 'Sud Appareillage', kind: 'offer', number: 'SA-809', date: '2026-12-03', currency: 'EUR', reference: 'SA-IP55', product: 'EL-55', unit: 'each', pack: 1, count: 21, unitCents: 500, discountBps: 0, freightCents: 0, taxBps: 2000, htCents: 10500, vatCents: 2100, ttcCents: 12600, related: null, uncertain: false },
} as const satisfies Record<string, SupplierDocument>;

const hashes = {
  A: 'a'.repeat(64), B: 'b'.repeat(64), F: 'f'.repeat(64), C: 'c'.repeat(64), X: 'e'.repeat(64),
} as const;

function approved(document: SupplierDocument, received: number, sha256 = hashes[document.code]): ApprovedSupplierDocument {
  return { document, received, sha256 };
}

function valueOf<T>(result: { ok: true; value: T } | { ok: false; issues: readonly SupplierIssue[] }): T {
  if (!result.ok) throw new Error(result.issues.map((entry) => entry.reason).join('; '));
  return result.value;
}

describe('supplier document detail', () => {
  it('exposes independent cent calculations including half-cent rounding', () => {
    expect(valueOf(detailFor(documents.A))).toEqual({
      code: 'A', saleUnits: 3, coveredUnits: 30, grossCents: 14400, discountCents: 720,
      discountedCents: 13680, freightCents: 600, htCents: 14280, vatCents: 2856, ttcCents: 17136,
    });
    expect(valueOf(detailFor(documents.B))).toEqual({
      code: 'B', saleUnits: 21, coveredUnits: 21, grossCents: 13545, discountCents: 339,
      discountedCents: 13206, freightCents: 750, htCents: 13956, vatCents: 2791, ttcCents: 16747,
    });
  });

  it.each([
    ['HT altered', { ...documents.A, htCents: 14279 }],
    ['VAT altered', { ...documents.A, vatCents: 2855 }],
    ['TTC altered', { ...documents.A, ttcCents: 17135 }],
    ['negative amount', { ...documents.A, freightCents: -1 }],
    ['fractional cents', { ...documents.A, unitCents: 4800.5 }],
    ['invalid date', { ...documents.A, date: '2026-02-30' }],
    ['each with pack', { ...documents.B, pack: 2 }],
    ['control character', { ...documents.A, supplier: 'Nord\nElec' }],
    ['wrong kind for code', { ...documents.F, kind: 'offer' as const, related: null }],
  ])('refuses malformed documents: %s', (_label, document) => {
    expect(detailFor(document as SupplierDocument)).toMatchObject({ ok: false });
  });
});

describe('offer comparison preview', () => {
  it('compares boxes and units at equal coverage without presenting a firm cost', () => {
    const result = compareOffers([documents.A, documents.B, documents.X], 21);
    const value = valueOf(result);

    expect(value.bestCode).toBe('B');
    expect(value.offers).toEqual([
      { code: 'B', supplier: 'Sud Appareillage', reference: 'SA-U', saleUnits: 21, covered: 21, surplus: 0, htCents: 13956, differenceCents: 0, uncertain: true, firm: false },
      { code: 'A', supplier: 'Nord Elec', reference: 'NE10', saleUnits: 3, covered: 30, surplus: 9, htCents: 14280, differenceCents: 324, uncertain: false, firm: false },
    ]);
    expect(value.excluded).toEqual([expect.objectContaining({ documentCode: 'X', code: 'incompatible_product' })]);
  });

  it('keeps invalid, unrelated, non-offer and under-covering pieces apart with explicit reasons', () => {
    const short = { ...documents.A, count: 2, htCents: 9720, vatCents: 1944, ttcCents: 11664 };
    const badTotal = { ...documents.B, htCents: 1 };
    const result = valueOf(compareOffers([short, badTotal, documents.F], 21));
    expect(result.offers).toEqual([]);
    expect(result.excluded.map((entry) => [entry.documentCode, entry.code])).toEqual([
      ['A', 'insufficient_coverage'], ['B', 'total_mismatch'], ['F', 'unsupported_kind'],
    ]);
  });

  it('is pure and validates the bounded need', () => {
    const offers = Object.freeze([Object.freeze({ ...documents.A }), Object.freeze({ ...documents.B })]);
    const before = JSON.stringify(offers);
    expect(compareOffers(offers, 21).ok).toBe(true);
    expect(JSON.stringify(offers)).toBe(before);
    for (const need of [0, -1, 1.5, Number.NaN, 1_000_001]) expect(compareOffers(offers, need).ok).toBe(false);
  });
});

describe('approved purchase analysis', () => {
  it('nets a partial invoice and its credit once, without adding offers or receipts as costs', () => {
    const entries = [
      approved(documents.A, 0), approved(documents.B, 0), approved(documents.F, 20),
      approved(documents.C, -10), approved(documents.X, 0),
    ];
    const value = valueOf(analysePurchases(entries, 21));

    expect(value).toMatchObject({
      need: 21, received: 10, missing: 11, surplus: 0,
      engagedHtCents: 5160, engagedVatCents: 1032, engagedTtcCents: 6192,
      included: ['A', 'B', 'F', 'C', 'X'], excluded: [],
    });
    expect(value.observations.map((entry) => entry.documentCode)).toEqual(['A', 'B', 'X', 'F']);
    expect(value.observations.find((entry) => entry.documentCode === 'C')).toBeUndefined();
  });

  it('accepts a validated invoice first, but refuses a credit approved before its invoice', () => {
    expect(valueOf(analysePurchases([approved(documents.F, 20)], 21))).toMatchObject({
      received: 20, missing: 1, engagedHtCents: 9720, included: ['F'], excluded: [],
    });
    const reversed = valueOf(analysePurchases([approved(documents.C, -10), approved(documents.F, 20)], 21));
    expect(reversed).toMatchObject({ received: 20, engagedHtCents: 9720, included: ['F'] });
    expect(reversed.excluded).toEqual([expect.objectContaining({ documentCode: 'C', code: 'missing_invoice' })]);
  });

  it('deduplicates hash and business identity without duplicating received units or committed cost', () => {
    const duplicateHash = approved(documents.B, 0, hashes.F);
    const duplicateIdentity = approved({ ...documents.F }, 20, '1'.repeat(64));
    const value = valueOf(analysePurchases([approved(documents.F, 20), duplicateHash, duplicateIdentity], 21));
    expect(value).toMatchObject({ received: 20, engagedHtCents: 9720, included: ['F'] });
    expect(value.excluded.map((entry) => entry.code)).toEqual(['duplicate_hash', 'duplicate_identity']);
  });

  it('requires exact signed receipts, valid provenance and bounded credits linked to an earlier invoice', () => {
    const oversizedCredit = {
      ...documents.C, count: 3, htCents: 13680, vatCents: 2736, ttcCents: 16416,
    } satisfies SupplierDocument;
    const wrongDate = { ...documents.C, date: '2026-12-07' } satisfies SupplierDocument;
    const cases: readonly [ApprovedSupplierDocument, string][] = [
      [approved(documents.F, 19), 'invalid_receipt'],
      [approved(documents.A, 1), 'invalid_receipt'],
      [approved(documents.F, 20, 'not-a-hash'), 'invalid_provenance'],
    ];
    for (const [entry, code] of cases) {
      expect(valueOf(analysePurchases([entry], 21)).excluded).toEqual([expect.objectContaining({ documentCode: entry.document.code, code })]);
    }
    expect(valueOf(analysePurchases([approved(documents.F, 20), approved(oversizedCredit, -30)], 21)).excluded)
      .toEqual([expect.objectContaining({ documentCode: 'C', code: 'credit_exceeds_invoice' })]);
    expect(valueOf(analysePurchases([approved(documents.F, 20), approved(wrongDate, -10)], 21)).excluded)
      .toEqual([expect.objectContaining({ documentCode: 'C', code: 'invalid_chronology' })]);
  });

  it('does not mutate the approval journal and rejects invalid needs', () => {
    const entries = Object.freeze([Object.freeze(approved(Object.freeze({ ...documents.F }), 20))]);
    const before = JSON.stringify(entries);
    expect(analysePurchases(entries, 21).ok).toBe(true);
    expect(JSON.stringify(entries)).toBe(before);
    expect(analysePurchases(entries, 0).ok).toBe(false);
  });

  it('bounds input collections before calculation', () => {
    expect(compareOffers(Array.from({ length: 1001 }, () => documents.A), 21).ok).toBe(false);
    expect(analysePurchases(Array.from({ length: 1001 }, () => approved(documents.A, 0)), 21).ok).toBe(false);
  });

  it('links a credit to the matching supplier when invoice numbers collide', () => {
    const otherInvoice = { ...documents.F, supplier: 'Autre Elec' } satisfies SupplierDocument;
    const nordCredit = { ...documents.C, related: documents.F.number } satisfies SupplierDocument;
    const value = valueOf(analysePurchases([
      approved(documents.F, 20, '1'.repeat(64)),
      approved(otherInvoice, 20, '2'.repeat(64)),
      approved(nordCredit, -10, '3'.repeat(64)),
    ], 21));
    expect(value).toMatchObject({ received: 30, surplus: 9, engagedHtCents: 14880, included: ['F', 'F', 'C'], excluded: [] });
  });
});

describe('public supplier calculation contract', () => {
  it('keeps the integration-facing discriminated results explicit', () => {
    expectTypeOf(detailFor).returns.toEqualTypeOf<SupplierDetailResult>();
    expectTypeOf<OfferComparison>().toHaveProperty('code');
    expectTypeOf<SupplierIssue>().toHaveProperty('documentCode');
    expectTypeOf(analysePurchases).returns.toEqualTypeOf<PurchaseAnalysisResult>();
  });
});
