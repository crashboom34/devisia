import type { DossierDocument, DossierPage } from './dossier';
import type { TakeoffAnalysis, TakeoffPageSize } from './takeoff';

export type DossierPersistenceConsent = 'synthetic-fixture' | 'owner-private-opt-in';

interface DossierPersistenceBase {
  scope: string;
}

export type DossierPersistence =
  | (DossierPersistenceBase & {
    consent: 'synthetic-fixture';
    allowedVersionIds: readonly string[];
  })
  | (DossierPersistenceBase & {
    consent: 'owner-private-opt-in';
  });

export interface PersistentDossierPageRecord {
  id: string;
  scopeEngine: string;
  pageKey: string;
  versionId: string;
  page: number;
  pageSize: TakeoffPageSize;
  analysis: TakeoffAnalysis;
  needsOcr: boolean;
  fingerprint?: string;
  specifications?: DossierPage['specifications'];
  savedAt: number;
  expiresAt: number;
}

const DATABASE_NAME = 'devizia-plan-dossier-v133';
const STORE_NAME = 'completed-pages';
const ENGINE_VERSION = 'v139-1';
const MAX_SCOPE_PAGES = 80;
const MAX_TOTAL_PAGES = 240;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const SAFE_SCOPE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{7,159}$/;

export function dossierPersistenceScope(persistence?: DossierPersistence) {
  if (!persistence || !SAFE_SCOPE.test(persistence.scope)) return undefined;
  if (persistence.consent !== 'synthetic-fixture' && persistence.consent !== 'owner-private-opt-in') return undefined;
  if (persistence.consent === 'synthetic-fixture'
    && (!persistence.allowedVersionIds.length || persistence.allowedVersionIds.length > MAX_SCOPE_PAGES)) return undefined;
  return `${ENGINE_VERSION}:${persistence.consent}:${persistence.scope}`;
}

function versionAllowed(persistence: DossierPersistence, versionId: string) {
  return persistence.consent === 'owner-private-opt-in' || persistence.allowedVersionIds.includes(versionId);
}

export function createPersistentDossierPageRecord(
  scopeEngine: string,
  page: DossierPage,
  now = Date.now(),
): PersistentDossierPageRecord {
  return {
    id: `${scopeEngine}:${page.key}`,
    scopeEngine,
    pageKey: page.key,
    versionId: page.document.versionId,
    page: page.page,
    pageSize: page.pageSize,
    analysis: page.analysis,
    needsOcr: page.needsOcr,
    fingerprint: page.fingerprint,
    specifications: page.specifications,
    savedAt: now,
    expiresAt: now + MAX_AGE_MS,
  };
}

function requestResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Cache local indisponible.'));
  });
}

function transactionDone(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Cache local interrompu.'));
    transaction.onerror = () => reject(transaction.error ?? new Error('Cache local indisponible.'));
  });
}

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('La reprise privée n’est pas disponible dans ce navigateur.'));
      return;
    }
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Cache local indisponible.'));
    request.onblocked = () => reject(new Error('Fermez les autres onglets pour activer la reprise privée.'));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore, transaction: IDBTransaction) => Promise<T>,
) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, mode);
    const result = await work(transaction.objectStore(STORE_NAME), transaction);
    await transactionDone(transaction);
    return result;
  } finally {
    database.close();
  }
}

export async function loadPersistentDossierPages(
  persistence: DossierPersistence | undefined,
  documents: DossierDocument[],
) {
  const scopeEngine = dossierPersistenceScope(persistence);
  if (!scopeEngine || !persistence) return new Map<string, DossierPage>();
  const currentDocuments = new Map(documents.filter((document) => versionAllowed(persistence, document.versionId))
    .map((document) => [document.versionId, document]));
  const now = Date.now();
  return withStore('readwrite', async (store) => {
    const records = await requestResult(store.getAll()) as PersistentDossierPageRecord[];
    const pages = new Map<string, DossierPage>();
    for (const record of records) {
      if (record.expiresAt <= now) {
        store.delete(record.id);
        continue;
      }
      if (record.scopeEngine !== scopeEngine) continue;
      const document = currentDocuments.get(record.versionId);
      if (!document || record.page < 1 || record.page > document.pageCount) {
        store.delete(record.id);
        continue;
      }
      pages.set(record.pageKey, {
        key: record.pageKey,
        document,
        page: record.page,
        pageSize: record.pageSize,
        analysis: record.analysis,
        needsOcr: record.needsOcr,
        fingerprint: record.fingerprint,
        specifications: record.specifications,
      });
    }
    return pages;
  });
}

export async function savePersistentDossierPages(
  persistence: DossierPersistence | undefined,
  pages: DossierPage[],
) {
  const scopeEngine = dossierPersistenceScope(persistence);
  if (!scopeEngine || !persistence) return false;
  const completed = pages.filter((page) => versionAllowed(persistence, page.document.versionId)).slice(-MAX_SCOPE_PAGES);
  const now = Date.now();
  await withStore('readwrite', async (store) => {
    for (const page of completed) store.put(createPersistentDossierPageRecord(scopeEngine, page, now));
    const records = await requestResult(store.getAll()) as PersistentDossierPageRecord[];
    const keepIds = new Set(completed.map((page) => `${scopeEngine}:${page.key}`));
    for (const record of records) {
      if (record.expiresAt <= now || (record.scopeEngine === scopeEngine && !keepIds.has(record.id))) store.delete(record.id);
    }
    const current = records.filter((record) => record.expiresAt > now
      && (record.scopeEngine !== scopeEngine || keepIds.has(record.id)))
      .sort((left, right) => right.savedAt - left.savedAt);
    for (const record of current.slice(MAX_TOTAL_PAGES)) store.delete(record.id);
  });
  return true;
}

export async function clearPersistentDossierPages(persistence: DossierPersistence | undefined) {
  const scopeEngine = dossierPersistenceScope(persistence);
  if (!scopeEngine) return false;
  await withStore('readwrite', async (store) => {
    const records = await requestResult(store.getAll()) as PersistentDossierPageRecord[];
    records.filter((record) => record.scopeEngine === scopeEngine).forEach((record) => store.delete(record.id));
  });
  return true;
}
