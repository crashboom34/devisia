import { describe, expect, it, vi } from 'vitest';
import { readPlanDossier, type DossierPage } from '@/lib/plans-metres/dossier';

const read = vi.hoisted(() => vi.fn());
const close = vi.hoisted(() => vi.fn());
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({ GlobalWorkerOptions: {} }));
vi.mock('@/lib/plans-metres/takeoff', () => ({
  openPdfTakeoff: async () => ({ pageCount: 3, read, close }),
  analyzePlanTakeoff: () => ({ facts: [], measurements: [], contradictions: [], missingData: [] }),
}));

describe('lecture progressive', () => {
  it('conserve les autres pages, reprend la page en erreur et invalide le cache si les octets changent', async () => {
    const file = (text: string) => new File([text], 'Témoin.pdf', {type: 'application/pdf'});
    const doc = { id: 'a', versionId: 'v1', version: 1, name: 'A', file: file('abc'), sizeBytes: 3, pageCount: 3 };
    const cache = new Map<string, DossierPage>();
    let fail = true;
    const skip = vi.fn();
    const progress = vi.fn();
    const run = () => readPlanDossier([doc, {...doc, id: 'b', versionId: 'v2', name: 'B'}],
      cache, new AbortController().signal, progress, skip);
    read.mockImplementation(({ page }) => {
      if (page === 2 && fail) throw new Error('Dessin illisible');
      return {pageSize:{width:100, height:100, unit:'pt'},textRuns:[]};
    });
    expect((await run()).map(p => p.page)).toEqual([1, 3]);
    expect(skip).toHaveBeenCalledWith(expect.stringContaining('page 2'));
    expect(skip).toHaveBeenCalledWith(expect.stringContaining('SHA-256'));
    expect(progress).toHaveBeenLastCalledWith({done:6,total:6,name:''});
    fail = false;
    expect((await run()).map(p => p.page)).toEqual([1,2,3]);
    expect(read).toHaveBeenCalledTimes(4);
    doc.file = file('def');
    await run();
    expect(read).toHaveBeenCalledTimes(7);
    expect(close).toHaveBeenCalledTimes(3);
  });
});