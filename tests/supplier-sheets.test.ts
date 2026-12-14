import { describe, it, expect } from 'vitest';
import { makeSupplierPdf, readSupplierPdf, sheetCodes } from '../lib/suppliers/sheets';

describe('Lecture du sous-ensemble documentaire fournisseurs', () => {
  it('sépare les cinq pièces, les prix et les affirmations à reprendre sur le PDF', () => {
    const sheets = sheetCodes.map(code => readSupplierPdf(makeSupplierPdf(code)));
    expect(sheets.map(s => s.document.number)).toEqual(['NE-2601', 'SA-804', 'NE-F312', 'NE-A47', 'SA-809']);
    expect(sheets.map(s => s.document.htCents)).toEqual([14280, 13956, 9720, 4560, 10500]);
    expect(sheets.map(s => s.document.uncertain)).toEqual([false, true, false, false, false]);
    expect(sheets[1].document.unitCents).toBe(645);
    expect(sheets[1].origins.unitCents).toMatchObject({ page: 1, raw: '6.45' });
    expect(sheets[3].document.related).toBe('NE-F312');
    for (const { document, origins } of sheets) {
      expect(Object.keys(origins).sort()).toEqual(Object.keys(document).sort());
      for (const source of Object.values(origins)) {
        expect(source.page).toBe(1);
        expect(source.raw).not.toBe('');
        expect(source.line).toBeGreaterThan(0);
      }
    }
  });

  it('refuse toute altération, même hors des champs lus', () => {
    const sheet = makeSupplierPdf('A');
    for (const index of [0, 23, Math.floor(sheet.length / 2), sheet.length - 2]) {
      const bad = sheet.slice();
      bad[index] ^= 1;
      expect(() => readSupplierPdf(bad)).toThrow();
    }
    for (const data of [new Uint8Array(0), new Uint8Array(8193), sheet.subarray(0, -1)]) {
      expect(() => readSupplierPdf(data)).toThrow();
    }
    expect(() => makeSupplierPdf('other' as 'A')).toThrow();
  });
});
