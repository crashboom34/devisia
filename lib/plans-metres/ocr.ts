import type { TakeoffTextRun } from './takeoff';
import ocrAssets from './ocr-assets.json';

// Static files copied at build time by scripts/plans/copy-ocr-assets.mjs (versioned, immutable).
export const OCR_ASSET_BASE = ocrAssets.basePath;

const MAX_OCR_PIXELS = 6_000_000;
const OCR_TIMEOUT_MS = 30_000;

interface TerminableWorker {
  terminate: () => Promise<unknown>;
}

export async function runWithOcrDeadline<TWorker extends TerminableWorker, TResult>(
  workerPromise: Promise<TWorker>,
  run: (worker: TWorker) => Promise<TResult>,
  timeoutMs = OCR_TIMEOUT_MS,
): Promise<TResult> {
  let timedOut = false;
  let worker: TWorker | undefined;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
      void worker?.terminate().catch(() => undefined);
      reject(new Error(`La lecture OCR a dépassé ${Math.round(timeoutMs / 1000)} secondes. Essayez une zone ou une image plus légère.`));
    }, timeoutMs);
  });
  void workerPromise.then(
    (lateWorker) => {
      if (timedOut) void lateWorker.terminate().catch(() => undefined);
    },
    () => undefined,
  );
  try {
    worker = await Promise.race([workerPromise, timeout]);
    return await Promise.race([run(worker), timeout]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    if (worker && !timedOut) await worker.terminate().catch(() => undefined);
  }
}

export interface OcrTextRun extends TakeoffTextRun {
  confidence: number;
}

export interface OcrResult {
  textRuns: OcrTextRun[];
  elapsedMs: number;
  averageConfidence: number;
}

export async function recognizePlanCanvas(
  source: HTMLCanvasElement,
  onProgress?: (progress: number) => void,
): Promise<OcrResult> {
  if (!source.width || !source.height) throw new Error('La page doit être affichée avant la lecture OCR.');
  const scale = Math.min(1, Math.sqrt(MAX_OCR_PIXELS / (source.width * source.height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error("Le navigateur ne permet pas de préparer l'image pour l'OCR.");
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);

  const { createWorker, OEM, PSM } = await import('tesseract.js');
  const started = performance.now();
  const workerPromise = createWorker('fra', OEM.LSTM_ONLY, {
        workerPath: `${OCR_ASSET_BASE}/worker.min.js`,
        corePath: `${OCR_ASSET_BASE}/core`,
        langPath: OCR_ASSET_BASE,
        gzip: true,
        workerBlobURL: false,
        logger: (event) => {
          if (event.status === 'recognizing text' && Number.isFinite(event.progress)) onProgress?.(event.progress);
        },
      });
  return runWithOcrDeadline(workerPromise, async (worker) => {
    await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
        preserve_interword_spaces: '1',
        user_defined_dpi: '180',
      });
    const result = await worker.recognize(canvas, {}, { blocks: true, text: true });
    const textRuns = (result.data.blocks ?? []).flatMap((block) => block.paragraphs)
      .flatMap((paragraph) => paragraph.lines)
      .flatMap((line): OcrTextRun[] => {
        const text = line.text.trim().replace(/\s+/g, ' ');
        if (!text || line.confidence < 25) return [];
        return [{
          text: text.slice(0, 240),
          confidence: line.confidence / 100,
          bounds: {
            x: line.bbox.x0 / canvas.width,
            y: line.bbox.y0 / canvas.height,
            width: (line.bbox.x1 - line.bbox.x0) / canvas.width,
            height: (line.bbox.y1 - line.bbox.y0) / canvas.height,
          },
        }];
      }).slice(0, 80);
    return {
      textRuns,
      elapsedMs: Math.round(performance.now() - started),
      averageConfidence: textRuns.length
        ? textRuns.reduce((sum, run) => sum + run.confidence, 0) / textRuns.length
        : 0,
    };
  });
}
