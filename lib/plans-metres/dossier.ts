import {
  analyzePlanTakeoff, openPdfTakeoff,
  type TakeoffAnalysis, type TakeoffFact, type TakeoffMeasurement, type TakeoffPageSize,
} from './takeoff';

import { classifySheet, extractSpecifications, spatialKey, type SheetIdentity } from './sheet-review';
import {
  reconcileHybridReview,
  recordedHybridReview,
  type HybridFactProposal,
  type HybridRecordedReview,
} from './hybrid-review';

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
  fingerprint?: string;
  identity?: SheetIdentity;
  specifications?: ReturnType<typeof extractSpecifications>;
  hybridReview?: HybridRecordedReview;
}

export interface DossierIssue {
  message: string;
  pages: DossierPage[];
  facts?: TakeoffFact[];
  affectedMeasurementIds?: string[];
}

export interface DossierHeightSuggestion {
  id: string;
  room: string;
  level: string;
  heightMeters: number;
  projectedVolumeM3: number;
  areaSource: { page: DossierPage; measurement: TakeoffMeasurement };
  heightSources: Array<{ page: DossierPage; fact: TakeoffFact }>;
  affectedMeasurementIds: string[];
}

export interface DossierReconciliation {
  issues: DossierIssue[];
  blockedPages: Set<string>;
  blockedMeasurementIds: Set<string>;
  heightSuggestions: DossierHeightSuggestion[];
  hybridProposals: HybridFactProposal[];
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
  if (document.file.size) {
    if (document.file.size !== document.sizeBytes) throw new Error('Taille de version incohérente.');
    return new Uint8Array(await document.file.arrayBuffer());
  }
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
  options: {localOcr?: boolean; onFailure?: (versionId: string) => void} = {},
): Promise<DossierPage[]> {
  const deadline = AbortSignal.timeout(180_000);
  const task = new AbortController();
  const cancel = () => task.abort();
  signal.throwIfAborted();
  signal.addEventListener('abort', cancel, {once: true});
  deadline.addEventListener('abort', cancel, {once: true});
  try {
    return await readSelected(documents, cache, task.signal, onProgress, onSkip, options);
  } finally {
    signal.removeEventListener('abort', cancel);
    deadline.removeEventListener('abort', cancel);
  }
}

async function readSelected(
  documents: DossierDocument[], cache: Map<string, DossierPage>, signal: AbortSignal,
  onProgress: (progress: { done: number; total: number; name: string }) => void, onSkip: (message: string) => void,
  options: {localOcr?: boolean; onFailure?: (versionId: string) => void},
): Promise<DossierPage[]> {
  let total = documents.reduce((sum, document) => sum + document.pageCount, 0);
  if (documents.some(d => !Number.isSafeInteger(d.pageCount) || d.pageCount < 1 || !Number.isSafeInteger(d.sizeBytes) || d.sizeBytes < 1)
    || total > MAX_DOSSIER_PAGES || documents.reduce((sum, document) => sum + document.sizeBytes, 0) > MAX_DOSSIER_BYTES) {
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
          try {
            let result = cache.get(key);
            if (!result || result.fingerprint !== hash || (result.needsOcr && options.localOcr)) {
              const input = await pdf.read({ documentId: document.id, versionId: document.versionId, page });
              if (input.textRuns.length < 2 && options.localOcr) {
                const canvas = window.document.createElement('canvas');
                try {
                  await pdf.render(page, canvas);
                  signal.throwIfAborted();
                  const { recognizePlanCanvas, mergeOcrTextRuns } = await import('./ocr');
                  const ocr = await recognizePlanCanvas(canvas, undefined, input.vectorPaths?.length);
                  signal.throwIfAborted();
                  input.textRuns = mergeOcrTextRuns(input, ocr.textRuns).textRuns;
                } catch {
                  signal.throwIfAborted();
                  options.onFailure?.(document.versionId);
                  onSkip(document.name + ' · page ' + page + ' · OCR incomplet, tracés conservés.');
                } finally {
                  canvas.width = canvas.height = 0;
                }
              }
              result = {
                key, document, page, fingerprint: hash, specifications: extractSpecifications(input.textRuns), pageSize: input.pageSize,
                needsOcr: input.textRuns.length < 2,
                analysis: await analyzePlanTakeoff(input),
              };
              signal.throwIfAborted();
              if (cache.size >= MAX_DOSSIER_PAGES) cache.delete(cache.keys().next().value!);
              cache.set(key, result);
            }
            pages.push({ ...result, document, hybridReview: result.hybridReview ?? recordedHybridReview(hash) });
          } catch (error) {
            signal.throwIfAborted();
            options.onFailure?.(document.versionId);
            onSkip(`${document.name} · page ${page} · ${error instanceof Error ? error.message : 'Lecture interrompue.'}`);
          }
          done += 1;
          onProgress({ done, total, name: document.name });
          // Give PDF.js and the OCR worker a collection point before the next page.
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
      } finally {
        await pdf.close();
      }
    } catch (error) {
      signal.throwIfAborted();
      options.onFailure?.(document.versionId);
      onSkip(`${document.name} · ${error instanceof Error ? error.message : 'Lecture interrompue.'}`);
    }
  }
  onProgress({ done, total, name: '' });
  return pages;
}

const normalize = (value: string | number) => String(value).normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');

const rounded = (value: number) => Number(value.toFixed(3));

function roomFromAreaMeasurement(measurement: TakeoffMeasurement) {
  if (measurement.kind !== 'area' || measurement.unit !== 'm²' || measurement.status !== 'proposed') return undefined;
  return measurement.label.match(/^Sol\s*·\s*(.+)$/u)?.[1]?.trim();
}

function roomFromHeightFact(fact: TakeoffFact) {
  if ((fact.type !== 'height' && fact.type !== 'dimension') || fact.unit !== 'm'
    || typeof fact.value !== 'number' || fact.status !== 'proposed' || fact.value <= 0 || fact.value > 20) return undefined;
  const label = normalize(fact.label).replace(/\s*·\s*/gu, ' ');
  return label.match(/^(?:hsp|hauteur)(?: de)?\s+(.+)$/u)?.[1]
    ?? label.match(/^(.+?)\s+(?:hsp|hauteur)$/u)?.[1];
}

function measuresDependingOnHeight(page: DossierPage, room: string) {
  const expected = ['volume interieur · ', 'surface verticale interieure · '].map((prefix) => prefix + normalize(room));
  return page.analysis.measurements.filter((measurement) => expected.includes(normalize(measurement.label)));
}

export function uniquePageFact(page: DossierPage, type: TakeoffFact['type']) {
  const values = Array.from(new Set(page.analysis.facts.filter((fact) => fact.type === type).map((fact) => normalize(fact.value))));
  return values.length === 1 ? values[0] : undefined;
}

export function reconcilePlanDossier(pages: DossierPage[]): DossierReconciliation {
  const issues: DossierIssue[] = [];
  const blockedPages = new Set<string>();
  const blockedMeasurementIds = new Set<string>();
  const heightSuggestions: DossierHeightSuggestion[] = [];
  const hybridProposals: HybridFactProposal[] = [];
  const repeatedWorks = new Map<string, Array<{page: DossierPage; measurement: TakeoffMeasurement}>>();
  const sheets = new Map<string, DossierPage[]>();
  const dimensions = new Map<string, Array<{ page: DossierPage; fact: TakeoffFact }>>();

  const identifiedSpatialKey = (page: DossierPage) => {
    const identity = classifySheet(page);
    return identity.building && identity.level ? spatialKey(page) : undefined;
  };

  for (const page of pages) {
    const level = uniquePageFact(page, 'level') ?? classifySheet(page).level;
    const type = uniquePageFact(page, 'document_type');
    const sheet = uniquePageFact(page, 'plan_number');
    if (sheet && type) {
      const key = JSON.stringify([sheet, type, ...spatialKey(page)]);
      sheets.set(key, [...(sheets.get(key) ?? []), page]);
    }
    for (const measurement of page.analysis.measurements) {
      if (measurement.status !== 'proposed') continue;
      const key = JSON.stringify([...spatialKey(page), normalize(measurement.lot), normalize(measurement.label), measurement.unit]);
      const rows = repeatedWorks.get(key) ?? [];
      rows.push({page, measurement});
      repeatedWorks.set(key, rows);
    }
    if (!level) continue;
    for (const fact of page.analysis.facts) {
      if (fact.type !== 'dimension' || fact.unit !== 'm' || typeof fact.value !== 'number'
        || fact.label.includes(' · ') || roomFromHeightFact(fact)) continue;
      const key = JSON.stringify([...spatialKey(page), normalize(fact.label)]);
      dimensions.set(key, [...(dimensions.get(key) ?? []), { page, fact }]);
    }
  }

  const block = (issue: DossierIssue) => {
    issues.push(issue);
    issue.pages.forEach(({ key }) => blockedPages.add(key));
  };
  for (const page of pages) {
    if (page.hybridReview) hybridProposals.push(...reconcileHybridReview(page, page.hybridReview));
    for (const contradiction of page.analysis.contradictions) {
      const facts = contradiction.factIds.map((id) => page.analysis.facts.find((fact) => fact.id === id))
        .filter((fact): fact is TakeoffFact => fact !== undefined);
      const issue = {
        message: contradiction.message,
        pages: [page],
        facts: facts.length ? facts : undefined,
        affectedMeasurementIds: contradiction.affectedMeasurementIds,
      };
      if (contradiction.affectedMeasurementIds === undefined) block(issue);
      else {
        issues.push(issue);
        contradiction.affectedMeasurementIds.forEach((id) => blockedMeasurementIds.add(id));
      }
    }
  }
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

  for (const rows of Array.from(repeatedWorks.values())) {
    if (new Set(rows.map(({ page }) => page.key)).size < 2) continue;
    const ids = rows.map(({ measurement }) => measurement.id);
    ids.forEach(id => blockedMeasurementIds.add(id));
    const different = new Set(rows.map(({ measurement }) => rounded(measurement.quantity))).size > 1;
    issues.push({
      message: rows[0].measurement.label + (different ? ' · quantités incompatibles. Contrôlez les sources.' : ' · doublon possible. Ne retenez qu’une source pour le même ouvrage.'),
      pages: Array.from(new Set(rows.map(({ page }) => page))),
      affectedMeasurementIds: ids,
    });
  }

  const areas = new Map<string, Array<{ page: DossierPage; measurement: TakeoffMeasurement; room: string; level: string }>>();
  const heights = new Map<string, Array<{ page: DossierPage; fact: TakeoffFact; room: string; level: string }>>();
  for (const page of pages) {
    if (blockedPages.has(page.key)) continue;
    const level = uniquePageFact(page, 'level') ?? classifySheet(page).level;
    const scope = identifiedSpatialKey(page);
    if (!level || !scope) continue;
    for (const measurement of page.analysis.measurements) {
      const room = roomFromAreaMeasurement(measurement);
      if (!room || blockedMeasurementIds.has(measurement.id)) continue;
      const key = JSON.stringify([...scope, normalize(room)]);
      areas.set(key, [...(areas.get(key) ?? []), { page, measurement, room, level }]);
    }
    for (const fact of page.analysis.facts) {
      const room = roomFromHeightFact(fact);
      if (!room) continue;
      const key = JSON.stringify([...scope, normalize(room)]);
      heights.set(key, [...(heights.get(key) ?? []), { page, fact, room, level }]);
    }
  }

  for (const [key, areaRows] of Array.from(areas)) {
    if (areaRows.length !== 1) continue;
    const area = areaRows[0];
    const revision = uniquePageFact(area.page, 'revision');
    const heightRows = (heights.get(key) ?? []).filter(({ page }) => {
      const sourceRevision = uniquePageFact(page, 'revision');
      return !revision || !sourceRevision || revision === sourceRevision;
    });
    if (!heightRows.some(({ page }) => page.key !== area.page.key)) continue;
    const sortedSources = heightRows.toSorted((left, right) => left.page.key.localeCompare(right.page.key)
      || left.fact.id.localeCompare(right.fact.id));
    const heightValues = sortedSources.map(({ fact }) => Number(fact.value));
    if (Math.max(...heightValues) - Math.min(...heightValues) > .001) {
      const affected = measuresDependingOnHeight(area.page, area.room).map(({ id }) => id);
      affected.forEach((id) => blockedMeasurementIds.add(id));
      issues.push({
        message: `Hauteurs incompatibles pour « ${area.room} » au niveau ${area.level}. La surface reste consultable, mais son volume est bloqué.`,
        pages: Array.from(new Set([area.page, ...sortedSources.map(({ page }) => page)])),
        facts: sortedSources.map(({ fact }) => fact),
        affectedMeasurementIds: affected,
      });
      continue;
    }
    if (measuresDependingOnHeight(area.page, area.room).some(({ kind }) => kind === 'volume')) continue;
    const heightMeters = rounded(heightValues[0]);
    heightSuggestions.push({
      id: `height:${area.measurement.id}:${sortedSources.map(({ fact }) => fact.id).join(':')}`,
      room: area.room,
      level: area.level,
      heightMeters,
      projectedVolumeM3: rounded(area.measurement.quantity * heightMeters),
      areaSource: { page: area.page, measurement: area.measurement },
      heightSources: sortedSources.map(({ page, fact }) => ({ page, fact })),
      affectedMeasurementIds: [area.measurement.id],
    });
  }
  return { issues, blockedPages, blockedMeasurementIds, heightSuggestions, hybridProposals };
}
