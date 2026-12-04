import { analyzePlanTakeoff, openPdfTakeoff, type TakeoffAnalysis, type TakeoffFact, type TakeoffPageSize } from './takeoff';

export interface DossierDocument {
  id: string;
  versionId: string;
  version: number;
  name: string;
  file: File;
  sizeBytes: number;
  pageCount: number;
  previewUrl?: string;
}

export interface DossierPage {
  key: string;
  document: DossierDocument;
  page: number;
  pageSize: TakeoffPageSize;
  analysis: TakeoffAnalysis;
  needsOcr: boolean;
}

export interface DossierIssue {
  message: string;
  pages: DossierPage[];
  facts?: TakeoffFact[];
}

export const MAX_DOSSIER_PAGES = 80;
export const MAX_DOSSIER_BYTES = 100 * 1024 * 1024;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const dossierPageKey = (version: string, page: number) => `${version}:${page}`;

export function currentDossierVersions<T extends DossierDocument>(documents: T[]) {
  const latest = new Map<string, T>();
  for (const document of documents) {
    const current = latest.get(document.id);
    if (!current || current.version < document.version) latest.set(document.id, document);
  }
  return Array.from(latest.values());
}

async function documentBytes(document: DossierDocument, signal: AbortSignal) {
  if (!document.sizeBytes || document.sizeBytes > MAX_FILE_BYTES) throw new Error('Taille de PDF non admise.');
  if (document.file.size) return new Uint8Array(await document.file.arrayBuffer());
  if (!document.previewUrl) throw new Error('Aperçu indisponible. Rechargez le chantier.');
  const response = await fetch(document.previewUrl, { credentials: 'omit', cache: 'no-store', signal });
  if (!response.ok || !response.body) throw new Error('Aperçu indisponible. Rechargez le chantier.');
  const reader = response.body.getReader();
  const bytes = new Uint8Array(document.sizeBytes);
  let written = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (written + value.byteLength > bytes.length) throw new Error('La taille de l’aperçu a changé.');
      bytes.set(value, written);
      written += value.byteLength;
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
  if (written !== bytes.length) throw new Error('Aperçu incomplet.');
  return bytes;
}

export async function readPlanDossier(
  documents: DossierDocument[],
  cache: Map<string, DossierPage>,
  signal: AbortSignal,
  onProgress: (progress: { done: number; total: number; name: string }) => void,
  onSkip: (message: string) => void,
) {
  let total = documents.reduce((sum, document) => sum + document.pageCount, 0);
  if (total > MAX_DOSSIER_PAGES || documents.reduce((sum, document) => sum + document.sizeBytes, 0) > MAX_DOSSIER_BYTES) {
    throw new Error('Sélectionnez au plus 80 pages et 100 Mio de PDF par analyse.');
  }
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString();
  const hashes = new Map<string, string>();
  const pages: DossierPage[] = [];
  let done = 0;
  for (const document of documents) {
    signal.throwIfAborted();
    onProgress({ done, total, name: document.name });
    try {
      const bytes = await documentBytes(document, signal);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
      const duplicate = hashes.get(hash);
      if (duplicate) {
        onSkip(`${document.name} est identique à ${duplicate} (SHA-256).`);
        done += document.pageCount;
        continue;
      }
      const pdf = await openPdfTakeoff(bytes, signal);
      try {
        total += pdf.pageCount - document.pageCount;
        if (total > MAX_DOSSIER_PAGES) throw new Error('Le nombre réel de pages dépasse la limite de 80.');
        hashes.set(hash, document.name);
        for (let page = 1; page <= pdf.pageCount; page += 1) {
          signal.throwIfAborted();
          const key = dossierPageKey(document.versionId, page);
          let result = cache.get(key);
          if (!result) {
            const input = await pdf.read({ documentId: document.id, versionId: document.versionId, page });
            result = {
              key, document, page, pageSize: input.pageSize,
              needsOcr: input.textRuns.length < 2,
              analysis: await analyzePlanTakeoff(input),
            };
            signal.throwIfAborted();
            if (cache.size >= MAX_DOSSIER_PAGES) cache.delete(cache.keys().next().value!);
            cache.set(key, result);
          }
          pages.push(result);
          done += 1;
          onProgress({ done, total, name: document.name });
        }
      } finally {
        await pdf.close();
      }
    } catch (error) {
      signal.throwIfAborted();
      onSkip(`${document.name} · ${error instanceof Error ? error.message : 'Lecture interrompue.'}`);
    }
  }
  onProgress({ done, total, name: '' });
  return pages;
}

const normalize = (value: string | number) => String(value).normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');

export function uniquePageFact(page: DossierPage, type: TakeoffFact['type']) {
  const values = Array.from(new Set(page.analysis.facts.filter((fact) => fact.type === type).map((fact) => normalize(fact.value))));
  return values.length === 1 ? values[0] : undefined;
}

export function reconcilePlanDossier(pages: DossierPage[]) {
  const issues: DossierIssue[] = [];
  const blockedPages = new Set<string>();
  const sheets = new Map<string, DossierPage[]>();
  const dimensions = new Map<string, Array<{ page: DossierPage; fact: TakeoffFact }>>();

  for (const page of pages) {
    const level = uniquePageFact(page, 'level');
    const type = uniquePageFact(page, 'document_type');
    const sheet = uniquePageFact(page, 'plan_number');
    if (sheet && type) {
      const key = JSON.stringify([sheet, type, level]);
      sheets.set(key, [...(sheets.get(key) ?? []), page]);
    }
    if (!level) continue;
    for (const fact of page.analysis.facts) {
      if (fact.type !== 'dimension' || fact.unit !== 'm' || typeof fact.value !== 'number'
        || fact.label.includes(' · ')) continue;
      const key = JSON.stringify([level, normalize(fact.label)]);
      dimensions.set(key, [...(dimensions.get(key) ?? []), { page, fact }]);
    }
  }

  const block = (issue: DossierIssue) => {
    issues.push(issue);
    issue.pages.forEach(({ key }) => blockedPages.add(key));
  };
  for (const rows of Array.from(sheets.values())) {
    if (new Set(rows.map(({ document }) => document.versionId)).size < 2) continue;
    const revisions = new Set(rows.map((page) => uniquePageFact(page, 'revision')));
    block({
      message: revisions.size > 1
        ? 'Plusieurs révisions du même plan sont présentes. Sélectionnez la révision à retenir.'
        : 'Plusieurs fichiers portent la même référence de plan. Vérifiez le document à retenir.',
      pages: rows,
    });
  }
  for (const rows of Array.from(dimensions.values())) {
    const sourcePages = Array.from(new Set(rows.map(({ page }) => page)));
    if (sourcePages.length < 2) continue;
    const values = rows.map(({ fact }) => Number(fact.value));
    if (Math.max(...values) - Math.min(...values) <= .001) continue;
    block({
      message: `Cotes incompatibles pour « ${rows[0].fact.label} » sur le même niveau.`,
      pages: sourcePages,
      facts: rows.map(({ fact }) => fact),
    });
  }
  return { issues, blockedPages };
}
