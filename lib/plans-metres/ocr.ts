import type { TakeoffInput, TakeoffTextRun } from './takeoff';
import ocrAssets from './ocr-assets.json';

// Static files copied at build time by scripts/plans/copy-ocr-assets.mjs (versioned, immutable).
export const OCR_ASSET_BASE = ocrAssets.basePath;

const MAX_OCR_PIXELS = 6_000_000;
const OCR_TARGET_PIXELS = 2_560_000;
const OCR_TIMEOUT_MS = 30_000;
const ROTATED_OCR_TIMEOUT_MS = 9_000;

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

export interface OcrCanvasOptions {
  /** The caller created this canvas only for OCR and will not render it again. */
  releaseSourceAfterCopy?: boolean;
}

type OcrRotation = 0 | 90 | -90;
interface RecognizedLine {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}
interface RecognitionData {
  blocks?: Array<{ paragraphs: Array<{ lines: RecognizedLine[] }> }> | null;
}

function normalizedBounds(line: RecognizedLine, canvas: HTMLCanvasElement, rotation: OcrRotation) {
  const { x0, y0, x1, y1 } = line.bbox;
  if (rotation === 0) return {
    x: x0 / canvas.width, y: y0 / canvas.height,
    width: (x1 - x0) / canvas.width, height: (y1 - y0) / canvas.height,
  };
  const originalWidth = canvas.height;
  const originalHeight = canvas.width;
  const raw = rotation === 90
    ? { x0: y0, x1: y1, y0: originalHeight - x1, y1: originalHeight - x0 }
    : { x0: originalWidth - y1, x1: originalWidth - y0, y0: x0, y1: x1 };
  return {
    x: raw.x0 / originalWidth, y: raw.y0 / originalHeight,
    width: (raw.x1 - raw.x0) / originalWidth, height: (raw.y1 - raw.y0) / originalHeight,
  };
}

function textRunsFromRecognition(data: RecognitionData, canvas: HTMLCanvasElement, rotation: OcrRotation) {
  return (data.blocks ?? []).flatMap((block) => block.paragraphs)
    .flatMap((paragraph) => paragraph.lines)
    .flatMap((line): OcrTextRun[] => {
      const text = line.text.trim().replace(/\s+/g, ' ');
      if (!text || line.confidence < 25) return [];
      return [{
        text: text.slice(0, 240),
        confidence: line.confidence / 100,
        bounds: normalizedBounds(line, canvas, rotation),
      }];
    });
}

function deduplicateOcrRuns(runs: OcrTextRun[]) {
  const unique = new Map<string, OcrTextRun>();
  for (const run of runs) {
    const key = `${run.text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()}|${run.bounds.x.toFixed(3)}|${run.bounds.y.toFixed(3)}`;
    const previous = unique.get(key);
    if (!previous || run.confidence > previous.confidence) unique.set(key, run);
  }
  return Array.from(unique.values()).toSorted((a, b) => b.confidence - a.confidence).slice(0, 120);
}

function planTextSignals(runs: OcrTextRun[]) {
  const texts = runs.map((run) => run.text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());
  const hasScale = texts.some((text) => /(?:echelle|ech|scale)\.?\s*[:=]?\s*1\s*[:/]\s*\d{1,5}/u.test(text));
  const hasRoom = texts.some((text) => /\b(?:sejour|salon|cuisine|chambre|bureau|atelier|garage|salle de bains|sdb|cellier|entree|degagement|wc)\b/u.test(text));
  const vocabulary = new Set(texts.flatMap((text) => text.match(/\b(?:plan|coupe|facade|toiture|niveau|rdc|hsp|surface|cote|altitude|mur|cloison|dalle|pente)\b/gu) ?? []));
  return { hasScale, hasRoom, vocabularyCount: vocabulary.size };
}

async function withSoftDeadline<T>(promise: Promise<T>, timeoutMs: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), timeoutMs); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function rotatedCanvas(source: HTMLCanvasElement, rotation: 90 | -90) {
  const canvas = document.createElement('canvas');
  canvas.width = source.height;
  canvas.height = source.width;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error("Le navigateur ne permet pas de préparer l’orientation du texte.");
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (rotation === 90) {
    context.translate(canvas.width, 0);
    context.rotate(Math.PI / 2);
  } else {
    context.translate(0, canvas.height);
    context.rotate(-Math.PI / 2);
  }
  context.drawImage(source, 0, 0);
  return canvas;
}

export function mergeOcrTextRuns<T extends TakeoffInput>(input: T, ocrRuns: TakeoffTextRun[]): T {
  const unique = new Map<string, TakeoffTextRun>();
  for (const run of [...input.textRuns, ...ocrRuns]) {
    const key = `${run.text.trim().toLocaleLowerCase('fr')}|${run.bounds.x.toFixed(4)}|${run.bounds.y.toFixed(4)}`;
    if (!unique.has(key)) unique.set(key, run);
  }
  return { ...input, textRuns: Array.from(unique.values()) };
}

export async function recognizePlanCanvas(
  source: HTMLCanvasElement,
  onProgress?: (progress: number) => void,
  contourCount = 0,
  options: OcrCanvasOptions = {},
): Promise<OcrResult> {
  if (!source.width || !source.height) throw new Error('La page doit être affichée avant la lecture OCR.');
  const sourcePixels = source.width * source.height;
  const scale = Math.min(
    2.5,
    Math.sqrt(MAX_OCR_PIXELS / sourcePixels),
    Math.max(1, Math.sqrt(OCR_TARGET_PIXELS / sourcePixels)),
  );
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const release = (temporary: HTMLCanvasElement) => {
    temporary.width = 0;
    temporary.height = 0;
  };
  let sourceReleased = false;
  const releaseOwnedSource = () => {
    if (!sourceReleased && options.releaseSourceAfterCopy) {
      sourceReleased = true;
      release(source);
    }
  };
  try {
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error("Le navigateur ne permet pas de préparer l'image pour l'OCR.");
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  releaseOwnedSource();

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
    return await runWithOcrDeadline(workerPromise, async (worker) => {
    await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
        preserve_interword_spaces: '1',
        user_defined_dpi: '300',
        textord_tabfind_vertical_text: '1',
      });
    // Large, portrait CAD sheets often contain a landscape drawing. Try the
    // rotated view first, then fall back to the original if landmarks are missing.
    const landscapeFirst = contourCount >= 240 && canvas.height > canvas.width * 1.1;
    const initial = landscapeFirst ? rotatedCanvas(canvas, -90) : canvas;
    let textRuns: OcrTextRun[];
    try {
      const result = await worker.recognize(initial, {}, { blocks: true, text: true });
      textRuns = textRunsFromRecognition(result.data as RecognitionData, initial, landscapeFirst ? -90 : 0);
    } finally {
      if (initial !== canvas) release(initial);
    }
    const initialSignals = planTextSignals(textRuns);
    const portraitWithoutPlanAnchors = canvas.height > canvas.width * 1.1
      && !initialSignals.hasScale && !initialSignals.hasRoom && initialSignals.vocabularyCount < 2;
    if (textRuns.length < 2 || portraitWithoutPlanAnchors) {
      const remaining: OcrRotation[] = landscapeFirst ? [0, 90] : [-90, 90];
      for (const rotation of remaining) {
        const rotated = rotation === 0 ? canvas : rotatedCanvas(canvas, rotation);
        try {
          const rotatedResult = await withSoftDeadline(
            worker.recognize(rotated, {}, { blocks: true, text: true }),
            Math.max(1, Math.min(ROTATED_OCR_TIMEOUT_MS, OCR_TIMEOUT_MS - (performance.now() - started) - 500)),
          );
          if (!rotatedResult) break;
          textRuns = deduplicateOcrRuns([
            ...textRuns,
            ...textRunsFromRecognition(rotatedResult.data as RecognitionData, rotated, rotation),
          ]);
        } finally {
          if (rotated !== canvas) release(rotated);
        }
        const signals = planTextSignals(textRuns);
        if (signals.hasScale || signals.hasRoom) break;
      }
    }
    textRuns = deduplicateOcrRuns(textRuns);
    return {
      textRuns,
      elapsedMs: Math.round(performance.now() - started),
      averageConfidence: textRuns.length
        ? textRuns.reduce((sum, run) => sum + run.confidence, 0) / textRuns.length
        : 0,
    };
    });
  } finally {
    releaseOwnedSource();
    release(canvas);
  }
}
