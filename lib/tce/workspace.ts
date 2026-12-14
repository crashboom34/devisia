import type { BimWorkspace } from '@/lib/bim/workspace';
import { TCE_CODES, type TceLine, type TceSource, type TceQuote, type TceQuoteItem } from './types';
import { sourceSchedule } from './quantities';
import { calculateTce, validTceLine } from './calcul';
import { validDay } from './editor';

export interface TceBinding {
  code: string;
  sourceQuantity: number | null;
  sourceUnit: string;
  quantityOrigin: string;
  quoteItemId: string | null;
  quoteQuantity: number | null;
  quoteUnit: string | null;
}
export interface TceVersion {
  ruleVersion: string;
  bindings: TceBinding[];
  id: string;
  revision: number;
  priceDate: string;
  createdAt: string;
  bimRevision: number;
  sourceFingerprint: string;
  quoteFingerprint: string;
  lines: TceLine[];
}
export interface TceWorkspace {
  projectId: string;
  organizationId: string;
  revision: number;
  canSave: boolean;
  bimRevision: number;
  sourceFingerprint: string;
  sources: TceSource[];
  quote: TceQuote;
  history: TceVersion[];
  bim: BimWorkspace;
}

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const id = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const hash = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const text = (v: unknown, length: number): v is string => typeof v === 'string' && v.length <= length &&
  !!v.trim() && !Array.from(v).some(c => c.charCodeAt(0) < 32);
const version = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const permissions = ['tce_costing', 'plan_bim_reconstruction', 'plans_3d', 'plans_metres'];
const sameSet = (actual: unknown, expected: string[]) => Array.isArray(actual) && actual.length === expected.length &&
  expected.every(key => actual.includes(key));

export function lineSet(v: unknown): v is TceLine[] {
  return Array.isArray(v) && v.length === TCE_CODES.length &&
    v.every((line, i) => validTceLine(line) && line.code === TCE_CODES[i]);
}

function validQuoteItem(v: unknown): v is TceQuoteItem {
  return record(v) && text(v.id, 100) && text(v.code, 64) && text(v.label, 260) && text(v.unit, 30) &&
    typeof v.quantity === 'number' && Number.isFinite(v.quantity) && v.quantity > 0 && v.quantity <= 100000 &&
    Number(v.quantity.toFixed(4)) === v.quantity &&
    version(v.unitPriceCents) && v.unitPriceCents > 0 && v.unitPriceCents <= 1e9 && (v.option === undefined || typeof v.option === 'boolean');
}
function validQuote(v: unknown): v is TceQuote {
  return record(v) && id(v.id) && text(v.number, 100) && (v.status === 'accepted' || v.status === 'draft') &&
    hash(v.fingerprint) && Array.isArray(v.items) && v.items.length <= 500 && v.items.every(validQuoteItem) &&
    new Set(v.items.map(x => x.id)).size === v.items.length;
}

function binding(v: unknown, i: number): v is TceBinding {
  if (!record(v) || v.code !== TCE_CODES[i]) return false;
  const manual = v.code === 'EL-01';
  if (v.quantityOrigin !== (manual ? 'manual' : 'bim') || v.sourceUnit !== (manual ? 'u' : 'm²') ||
      (manual ? v.sourceQuantity !== null : typeof v.sourceQuantity !== 'number' ||
        !Number.isFinite(v.sourceQuantity) || v.sourceQuantity <= 0 || v.sourceQuantity > 100000)) return false;
  if (v.quoteItemId === null) return v.quoteQuantity === null && v.quoteUnit === null;
  return id(v.quoteItemId) && typeof v.quoteQuantity === 'number' && Number.isFinite(v.quoteQuantity) &&
    v.quoteQuantity > 0 && v.quoteQuantity <= 100000 && text(v.quoteUnit, 30);
}

function saved(row: unknown): row is TceVersion {
  return record(row) && row.ruleVersion === 'tce-rive-03-v1' && Array.isArray(row.bindings) &&
    row.bindings.length === TCE_CODES.length && row.bindings.every(binding) && id(row.id) && version(row.revision) && row.revision > 0 && validDay(row.priceDate) &&
    text(row.createdAt, 64) && Number.isFinite(Date.parse(row.createdAt)) && version(row.bimRevision) &&
    row.bimRevision >= 2 && hash(row.sourceFingerprint) && hash(row.quoteFingerprint) && lineSet(row.lines);
}

function confirmSources(raw: unknown, sources: TceSource[]): boolean {
  if (!Array.isArray(raw) || raw.length !== sources.length) return false;
  return sources.every(source => {
    const item = raw.find(x => record(x) && x.code === source.code);
    return record(item) && item.gross === source.gross && item.deductions === source.deductions &&
      item.revision === source.revision && item.fingerprint === source.fingerprint && item.scaleVerified === true &&
      item.unit === source.unit && sameSet(item.measurementIds, source.measurementIds);
  });
}

export function parseTce(raw: unknown, bim: BimWorkspace): TceWorkspace | null {
  if (!record(raw) || raw.projectId !== bim.projectId || raw.organizationId !== bim.organizationId ||
      !id(raw.projectId) || !id(raw.organizationId) || raw.permission !== 'tce_costing' ||
      !sameSet(raw.requiredPermissions, permissions) || raw.accessEnabled !== true || typeof raw.canSave !== 'boolean' ||
      !version(raw.revision) || raw.bimRevision !== bim.workspaceRevision || !hash(raw.sourceFingerprint) ||
      raw.sourceFingerprint !== bim.fingerprint || !validQuote(raw.quote) || !Array.isArray(raw.history) ||
      !Array.isArray(raw.warnings) || (raw.canSave && (raw.saveBlockedReason !== null || raw.warnings.length))) return null;
  const { history, revision } = raw;
  if (history.length !== Math.min(revision, 24) || !history.every(saved) ||
      history.some((x, i) => x.revision !== revision - history.length + i + 1) ||
      new Set(history.map(x => x.id)).size !== history.length) return null;
  const sources = sourceSchedule(bim);
  if (bim.latest === null) {
    if (raw.canSave || !raw.warnings.includes('bim_confirmation_missing')) return null;
  } else if (!sources || !confirmSources(raw.sources, sources)) return null;
  const quote = raw.quote;
  for (const row of history) {
    for (const entry of row.bindings) {
      if (row.quoteFingerprint === quote.fingerprint) {
        const item = quote.items.find(x => x.code === entry.code && !x.option);
        if ((item?.id ?? null) !== entry.quoteItemId || (item?.quantity ?? null) !== entry.quoteQuantity ||
            (item?.unit ?? null) !== entry.quoteUnit) return null;
      }
      if (sources && row.bimRevision === bim.workspaceRevision && row.sourceFingerprint === bim.fingerprint) {
        const source = sources.find(x => x.code === entry.code);
        const net = source ? Math.round((source.gross - source.deductions) * 10000) / 10000 : null;
        if (net !== entry.sourceQuantity) return null;
      }
    }
  }
  return { projectId: raw.projectId, organizationId: raw.organizationId, revision, canSave: raw.canSave,
    bimRevision: bim.workspaceRevision, sourceFingerprint: bim.fingerprint, quote: raw.quote, history, bim,
    sources: sources ?? [] };
}

export function currentInputs(row: TceVersion, data: Pick<TceWorkspace, 'bimRevision' | 'sourceFingerprint' | 'quote'>) {
  return data.bimRevision === row.bimRevision && data.sourceFingerprint === row.sourceFingerprint &&
    data.quote.fingerprint === row.quoteFingerprint;
}

export function prepareSave(data: TceWorkspace, day: string, lines: TceLine[]) {
  if (!data.canSave || !validDay(day) || !lineSet(lines) ||
      !calculateTce(lines, data.sources, { revision: data.bimRevision, fingerprint: data.sourceFingerprint }).ok) return null;
  return {
    p_project_id: data.projectId, p_expected_revision: data.revision, p_bim_revision: data.bimRevision,
    p_source_fingerprint: data.sourceFingerprint, p_quote_fingerprint: data.quote.fingerprint,
    p_request_id: crypto.randomUUID(), p_price_date: day, p_lines: lines.map(x => ({ ...x })),
  };
}

export type TceRequest = NonNullable<ReturnType<typeof prepareSave>>;

export function confirmReceipt(raw: unknown, draft: TceRequest, after: TceWorkspace) {
  if (!record(raw) || raw.projectId !== draft.p_project_id || after.projectId !== raw.projectId ||
      !id(raw.id) || raw.revision !== draft.p_expected_revision + 1 || typeof raw.idempotentReplay !== 'boolean') return false;
  const saved = after.history.find(x => x.revision === raw.revision && x.id === raw.id);
  return !!saved && saved.priceDate === draft.p_price_date && saved.bimRevision === draft.p_bim_revision &&
    saved.quoteFingerprint === draft.p_quote_fingerprint && saved.sourceFingerprint === draft.p_source_fingerprint &&
    saved.lines.every((line, i) => (Object.keys(line) as (keyof TceLine)[]).every(k => line[k] === draft.p_lines[i]?.[k]));
}
