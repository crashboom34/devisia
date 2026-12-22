/**
 * Lecture locale du texte d'un devis PDF, dans le navigateur.
 * Le fichier ne quitte pas l'appareil : seules les lignes relues sont envoyées.
 */
import { PdfImportError, type PdfTextItem } from './quote-pdf-import';

export const QUOTE_PDF_LIMITS = { bytes: 10 * 1024 * 1024, pages: 20, timeoutMs: 20_000, minCharacters: 20 } as const;

export interface ExtractedPdfText { items: PdfTextItem[]; pageCount: number; sha256: string }

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function looksLikePdf(bytes: ArrayBuffer): boolean {
  const head = new Uint8Array(bytes.slice(0, 1024));
  const text = Array.from(head, (byte) => String.fromCharCode(byte)).join('');
  return text.includes('%PDF-');
}

export async function readQuotePdf(file: File): Promise<ExtractedPdfText> {
  if (file.size > QUOTE_PDF_LIMITS.bytes) throw new PdfImportError('Ce PDF dépasse 10 Mo.');
  const bytes = await file.arrayBuffer();
  if (!looksLikePdf(bytes)) throw new PdfImportError('Choisissez un fichier PDF.');
  const sha256 = await sha256Hex(bytes);

  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    disableAutoFetch: true,
    disableStream: true,
    disableRange: true,
    useWorkerFetch: false,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const document = await Promise.race([
      loadingTask.promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new PdfImportError('La lecture du PDF a dépassé la durée autorisée.')), QUOTE_PDF_LIMITS.timeoutMs);
      }),
    ]);
    if (document.numPages > QUOTE_PDF_LIMITS.pages) throw new PdfImportError(`Ce PDF dépasse ${QUOTE_PDF_LIMITS.pages} pages.`);
    const items: PdfTextItem[] = [];
    let characters = 0;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      try {
        const content = await page.getTextContent({ disableNormalization: false });
        for (const item of content.items) {
          if (!('str' in item) || !item.str.trim()) continue;
          characters += item.str.replace(/\s/g, '').length;
          items.push({ page: pageNumber, x: item.transform[4], y: item.transform[5], width: item.width, text: item.str });
        }
      } finally {
        page.cleanup();
      }
    }
    if (characters < QUOTE_PDF_LIMITS.minCharacters) {
      throw new PdfImportError('Ce PDF ne contient pas de texte lisible. Les devis scannés ne sont pas encore pris en charge.');
    }
    return { items, pageCount: document.numPages, sha256 };
  } catch (caught) {
    if (caught instanceof PdfImportError) throw caught;
    if ((caught as { name?: string })?.name === 'PasswordException') throw new PdfImportError('Ce PDF est protégé par un mot de passe.');
    throw new PdfImportError('Ce PDF n’a pas pu être lu.');
  } finally {
    if (timer) clearTimeout(timer);
    void loadingTask.destroy();
  }
}
