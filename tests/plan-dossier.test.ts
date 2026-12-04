import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { dossierPageKey, reconcilePlanDossier, type DossierDocument, type DossierPage } from '@/lib/plans-metres/dossier';
import { analyzePlanTakeoff, openPdfTakeoff } from '@/lib/plans-metres/takeoff';
import { isSimpleContour } from '@/lib/plans-metres/takeoff-contour';

describe('plans professionnels', () => {
  it('mesure les contours en L, U et obliques et refuse les pièges topologiques', async () => {
    const bytes = await readFile(new URL('../public/plans-takeoff-corpus/maison-irreguliere-tce.pdf', import.meta.url));
    const document: DossierDocument = {
      id: 'maison', versionId: 'v1', name: 'Maison témoin', version: 1,
      file: new File([new Uint8Array(bytes)], 'maison.pdf', { type: 'application/pdf' }),
      sizeBytes: bytes.length, pageCount: 4,
    };
    const pdf = await openPdfTakeoff(bytes);
    const pages: DossierPage[] = [];
    try {
      for (let page = 1; page <= pdf.pageCount; page += 1) {
        const input = await pdf.read({ documentId: document.id, versionId: document.versionId, page });
        pages.push({
          key: dossierPageKey(document.versionId, page), document, page,
          pageSize: input.pageSize, needsOcr: false, analysis: await analyzePlanTakeoff(input),
        });
      }
    } finally {
      await pdf.close();
    }

    expect(pages[0].analysis.measurements.filter(({ label }) => label.startsWith('Sol ·')).map(({ quantity }) => quantity)).toEqual([16, 24]);
    expect(pages[0].analysis.measurements.find(({ label }) => label === 'Périmètre intérieur · Atelier')).toMatchObject({ quantity: 28 });
    expect(pages[1].analysis.measurements.find(({ label }) => label === 'Sol · Bureau')).toMatchObject({ quantity: 18 });
    expect(pages[1].analysis.measurements.find(({ label }) => label === 'Volume intérieur · Bureau')).toMatchObject({ quantity: 42.3, heightMeters: 2.35 });
    expect(pages[3].analysis.measurements).toEqual([]);
    expect(pages[3].analysis.missingData.map(({ code }) => code)).toContain('ambiguous_contour:cellier');
    const review = reconcilePlanDossier(pages);
    expect(Array.from(review.blockedPages)).toEqual(['v1:1', 'v1:3']);
    expect(review.issues[0].facts?.map(({ value }) => value)).toEqual([12, 12.5]);
    const duplicateRevision = { ...pages[0], key: 'v2:1', document: { ...document, versionId: 'v2' } };
    expect(reconcilePlanDossier([pages[0], duplicateRevision]).blockedPages.size).toBe(2);
  });

  it('refuse un segment retracé, des arêtes qui se touchent et les points hors page', () => {
    const contour = (...pairs: Array<[number, number]>) => pairs.map(([x, y]) => ({ x, y }));
    expect(isSimpleContour(contour([0, 0], [1, 0], [.5, 0], [.5, 1], [0, 1]))).toBe(false);
    expect(isSimpleContour(contour([0, 0], [1, 0], [1, 1], [.5, 0], [0, 1]))).toBe(false);
    expect(isSimpleContour(contour([0, 0], [1.01, 0], [0, 1]))).toBe(false);
  });
});
