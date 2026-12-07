import { getDocument } from "npm:pdfjs-dist@6.5.438/legacy/build/pdf.mjs";
import jpeg from "npm:jpeg-js@0.4.4";
import { PNG } from "npm:pngjs@7.0.0";
import { Buffer } from "node:buffer";

const MAX_IMAGE_PIXELS = 40_000_000;
const MAX_DECODED_IMAGE_BYTES = 160_000_000;
const PDF_LEXICAL_CHUNK = 64 * 1024;
const PDF_TOKEN_OVERLAP = 16;
const PDF_ACTIVE_NAMES = /\/(JavaScript|JS|Launch|RichMedia|XFA|OpenAction)\b/i;
const PDF_ATTACHMENT_NAMES = /\/(EmbeddedFile|Filespec)\b/i;

export interface PlanFileInspection {
  valid: boolean;
  pageCount: number | null;
  width: number | null;
  height: number | null;
  reasonCode:
    | "INVALID_SIGNATURE"
    | "INVALID_STRUCTURE"
    | "ACTIVE_CONTENT"
    | "ATTACHMENTS"
    | "PAGE_LIMIT"
    | "PIXEL_LIMIT"
    | "UNSUPPORTED_MEDIA"
    | null;
}

export async function inspectPlanFile(
  bytes: Uint8Array,
  mediaType: string,
  maxPages: number,
  maxFileBytes: number,
): Promise<PlanFileInspection> {
  if (bytes.byteLength < 4 || bytes.byteLength > maxFileBytes) {
    return rejected("INVALID_STRUCTURE");
  }
  if (mediaType === "application/pdf") return inspectPdf(bytes, maxPages);
  if (mediaType === "image/png") return inspectPng(bytes);
  if (mediaType === "image/jpeg") return inspectJpeg(bytes);
  return rejected("UNSUPPORTED_MEDIA");
}

async function inspectPdf(
  bytes: Uint8Array,
  maxPages: number,
): Promise<PlanFileInspection> {
  if (new TextDecoder("ascii").decode(bytes.slice(0, 5)) !== "%PDF-") {
    return rejected("INVALID_SIGNATURE");
  }
  const forbidden = findForbiddenPdfName(bytes);
  if (forbidden) return rejected(forbidden);
  const loadingTask = getDocument({
    data: new Uint8Array(bytes),
    disableAutoFetch: true,
    disableRange: true,
    disableStream: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const document = await loadingTask.promise;
    if (document.numPages < 1 || document.numPages > maxPages) {
      return rejected("PAGE_LIMIT", document.numPages);
    }
    const attachments = await document.getAttachments();
    if (attachments && Object.keys(attachments).length) {
      return rejected("ATTACHMENTS", document.numPages);
    }
    const javaScript = await document.getJSActions();
    if (javaScript && Object.keys(javaScript).length) {
      return rejected("ACTIVE_CONTENT", document.numPages);
    }
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      if (
        !Number.isFinite(viewport.width) || !Number.isFinite(viewport.height) ||
        viewport.width <= 0 || viewport.height <= 0 ||
        viewport.width * viewport.height > MAX_IMAGE_PIXELS
      ) {
        return rejected("PIXEL_LIMIT", document.numPages);
      }
      page.cleanup();
    }
    return {
      valid: true,
      pageCount: document.numPages,
      width: null,
      height: null,
      reasonCode: null,
    };
  } catch {
    return rejected("INVALID_STRUCTURE");
  } finally {
    await loadingTask.destroy();
  }
}

function findForbiddenPdfName(bytes: Uint8Array) {
  const decoder = new TextDecoder("latin1");
  let hasAttachment = false;
  for (let offset = 0; offset < bytes.length; offset += PDF_LEXICAL_CHUNK) {
    // Include a full name and its following boundary even at a chunk edge.
    const text = decoder.decode(
      bytes.subarray(offset, offset + PDF_LEXICAL_CHUNK + PDF_TOKEN_OVERLAP),
    );
    const active = PDF_ACTIVE_NAMES.exec(text);
    if (active && active.index < PDF_LEXICAL_CHUNK) return "ACTIVE_CONTENT";
    if (!hasAttachment) {
      const attachment = PDF_ATTACHMENT_NAMES.exec(text);
      hasAttachment = Boolean(
        attachment && attachment.index < PDF_LEXICAL_CHUNK,
      );
    }
  }
  return hasAttachment ? "ATTACHMENTS" : null;
}

function inspectPng(bytes: Uint8Array): PlanFileInspection {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (
    bytes.length < 33 ||
    !signature.every((value, index) => bytes[index] === value) ||
    new TextDecoder("ascii").decode(bytes.slice(12, 16)) !== "IHDR"
  ) return rejected("INVALID_SIGNATURE");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (!validImageDimensions(width, height)) return rejected("PIXEL_LIMIT");
  try {
    const decoded = PNG.sync.read(
      Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      { skipRescale: true },
    );
    if (
      decoded.width !== width || decoded.height !== height ||
      decoded.data.byteLength > MAX_DECODED_IMAGE_BYTES
    ) return rejected("INVALID_STRUCTURE");
    return { valid: true, pageCount: 1, width, height, reasonCode: null };
  } catch {
    return rejected("INVALID_STRUCTURE");
  }
}

function inspectJpeg(bytes: Uint8Array): PlanFileInspection {
  if (
    bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff ||
    bytes.at(-1) !== 0xd9
  ) return rejected("INVALID_SIGNATURE");
  try {
    const decoded = jpeg.decode(bytes, {
      useTArray: true,
      formatAsRGBA: false,
      maxResolutionInMP: 40,
      maxMemoryUsageInMB: 192,
    });
    if (
      !validImageDimensions(decoded.width, decoded.height) ||
      decoded.data.byteLength > MAX_DECODED_IMAGE_BYTES
    ) return rejected("PIXEL_LIMIT");
    return {
      valid: true,
      pageCount: 1,
      width: decoded.width,
      height: decoded.height,
      reasonCode: null,
    };
  } catch {
    return rejected("INVALID_STRUCTURE");
  }
}

function validImageDimensions(width: number, height: number): boolean {
  return Number.isSafeInteger(width) && Number.isSafeInteger(height) &&
    width > 0 && height > 0 && width * height <= MAX_IMAGE_PIXELS;
}

function rejected(
  reasonCode: Exclude<PlanFileInspection["reasonCode"], null>,
  pageCount: number | null = null,
): PlanFileInspection {
  return { valid: false, pageCount, width: null, height: null, reasonCode };
}
