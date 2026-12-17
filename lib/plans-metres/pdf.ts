import { releasePdfPage, renderWithProgress } from './pdf-render';

export interface PdfPagePreview {
  pageCount: number;
  renderPage: (pageNumber: number, canvas: HTMLCanvasElement) => Promise<string[]>;
  destroy: () => Promise<void>;
}

const MAX_PAGES = 40;
const MAX_CANVAS_PIXELS = 16_000_000;
const PDF_TIMEOUT_MS = 15_000;

async function withTimeout<T>(promise: Promise<T>, onTimeout: () => void, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          onTimeout();
          reject(new Error(message));
        }, PDF_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function openPdfPreview(bytes: ArrayBuffer): Promise<PdfPagePreview> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString();

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    disableAutoFetch: true,
    disableStream: true,
    disableRange: true,
    useWorkerFetch: false,
  });
  const document = await withTimeout(
    loadingTask.promise,
    () => { void loadingTask.destroy(); },
    'La lecture du PDF a dépassé la durée autorisée.',
  );
  if (document.numPages > MAX_PAGES) {
    await loadingTask.destroy();
    throw new Error(`Ce PDF dépasse la limite de ${MAX_PAGES} pages.`);
  }

  return {
    pageCount: document.numPages,
    async renderPage(pageNumber, canvas) {
      if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > document.numPages) {
        throw new Error('Page PDF invalide.');
      }
      const page = await document.getPage(pageNumber);
      try {
      const sourceViewport = page.getViewport({ scale: 1 });
      const boundedScale = Math.min(
        1.6,
        Math.sqrt(MAX_CANVAS_PIXELS / (sourceViewport.width * sourceViewport.height)),
      );
      const viewport = page.getViewport({ scale: boundedScale });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error("Le navigateur ne permet pas d'afficher ce PDF.");
      const renderTask = page.render({ canvas, canvasContext: context, viewport });
      await renderWithProgress(renderTask);
      const text = await page.getTextContent({ disableNormalization: false });
      return text.items
        .flatMap((item) => ('str' in item ? [item.str.trim()] : []))
        .filter(Boolean)
        .slice(0, 32)
        .map((excerpt) => excerpt.slice(0, 160));
      } finally {
        releasePdfPage(page);
      }
    },
    async destroy() {
      await loadingTask.destroy();
    },
  };
}
