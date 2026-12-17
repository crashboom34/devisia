import { beforeEach, describe, expect, it, vi } from 'vitest';

const recognize = vi.fn();
const setParameters = vi.fn();
const terminate = vi.fn(async () => undefined);

vi.mock('tesseract.js', () => ({
  createWorker: vi.fn(async () => ({ recognize, setParameters, terminate })),
  OEM: { LSTM_ONLY: 1 },
  PSM: { SPARSE_TEXT: 'sparse-text' },
}));

describe('plan OCR preparation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recognize.mockResolvedValueOnce({
      data: {
        blocks: [{
          paragraphs: [{
            lines: Array.from({ length: 57 }, (_, index) => ({
              text: `bruit ${index}`, confidence: 62, bbox: { x0: 20, y0: 30 + index * 2, x1: 120, y1: 31 + index * 2 },
            })),
          }],
        }],
      },
    }).mockResolvedValueOnce({
      data: {
        blocks: [{
          paragraphs: [{
            lines: [{ text: '  Ech:1/200°  ', confidence: 92, bbox: { x0: 20, y0: 30, x1: 220, y1: 70 } }],
          }],
        }],
      },
    });
  });

  it('upscales a small page and enables sparse orientation detection for pivoted text', async () => {
    const drawImage = vi.fn();
    const rotate = vi.fn();
    const canvases: Array<{ width: number; height: number; getContext: ReturnType<typeof vi.fn> }> = [];
    vi.stubGlobal('document', { createElement: vi.fn(() => {
      const canvas = {
        width: 0,
        height: 0,
        getContext: vi.fn(() => ({
          fillStyle: '', fillRect: vi.fn(), drawImage, translate: vi.fn(), rotate,
        })),
      };
      canvases.push(canvas);
      return canvas;
    }) });
    const source = { width: 400, height: 600 } as HTMLCanvasElement;
    const { mergeOcrTextRuns, recognizePlanCanvas } = await import('../lib/plans-metres/ocr');

    const result = await recognizePlanCanvas(source);
    expect(drawImage).toHaveBeenCalledWith(
      source, 0, 0,
      expect.any(Number), expect.any(Number),
    );
    expect(drawImage.mock.calls[0][3]).toBeGreaterThan(source.width);
    expect(drawImage.mock.calls[0][4]).toBeGreaterThan(source.height);
    expect(setParameters).toHaveBeenCalledWith(expect.objectContaining({
      tessedit_pageseg_mode: 'sparse-text',
      user_defined_dpi: '300',
      textord_tabfind_vertical_text: '1',
    }));
    expect(recognize).toHaveBeenCalledTimes(2);
    expect(rotate).toHaveBeenCalledWith(-Math.PI / 2);
    expect(result.textRuns).toEqual(expect.arrayContaining([expect.objectContaining({
      text: 'Ech:1/200°', confidence: .92,
      bounds: expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }),
    })]));
    expect(terminate).toHaveBeenCalledOnce();
    expect(source).toMatchObject({ width: 400, height: 600 });
    expect(canvases).not.toHaveLength(0);
    expect(canvases.every((canvas) => canvas.width === 0 && canvas.height === 0)).toBe(true);

    const vectorPaths = [{
      bounds: { x: .1, y: .1, width: .4, height: .4 }, closed: true,
      vertices: [{ x: .1, y: .1 }, { x: .5, y: .1 }, { x: .5, y: .5 }, { x: .1, y: .5 }],
    }];
    const merged = mergeOcrTextRuns({
      documentId: 'pdf', versionId: 'pdf-v1', page: 1,
      pageSize: { width: 1000, height: 1000, unit: 'pt' }, textRuns: [], vectorPaths,
    }, result.textRuns);
    expect(merged.pageSize).toEqual({ width: 1000, height: 1000, unit: 'pt' });
    expect(merged.vectorPaths).toBe(vectorPaths);
    expect(merged.textRuns).toEqual(result.textRuns);
  });

  it('releases an owned crop before recognition and also on preparation failure', async () => {
    const source = { width: 320, height: 240 } as HTMLCanvasElement;
    const canvas = {
      width: 0, height: 0,
      getContext: vi.fn(() => ({
        fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn(), translate: vi.fn(), rotate: vi.fn(),
      })),
    };
    vi.stubGlobal('document', { createElement: vi.fn(() => canvas) });
    recognize.mockReset().mockImplementationOnce(async () => {
      expect(source).toMatchObject({ width: 0, height: 0 });
      return { data: { blocks: [] } };
    });
    const { recognizePlanCanvas } = await import('../lib/plans-metres/ocr');

    await recognizePlanCanvas(source, undefined, 0, { releaseSourceAfterCopy: true });
    expect(source).toMatchObject({ width: 0, height: 0 });

    const failing = { width: 200, height: 100 } as HTMLCanvasElement;
    vi.stubGlobal('document', { createElement: vi.fn(() => ({ width: 0, height: 0, getContext: () => null })) });
    await expect(recognizePlanCanvas(failing, undefined, 0, { releaseSourceAfterCopy: true })).rejects.toThrow(/navigateur/);
    expect(failing).toMatchObject({ width: 0, height: 0 });
  });
});
