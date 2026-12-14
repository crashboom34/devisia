import { hasShape, isHash, isId, isTimestamp, sha256 } from '@/lib/studies/contract';
import { makeSupplierPdf, readSupplierPdf, sheetCodes, type Reading } from './sheets';
import type { SupplierCode } from './calcul';

type Source = { code: SupplierCode; documentVersionId: string; sha256: string };
export type SupplierFile = Reading & Source & { bytes: number };
export type Approval = Source & { revision: number; requestId: string; approvedAt: string; unitCents: number; received: number };
export interface SupplierWorkspace {
  projectId: string;
  organizationId: string;
  revision: number;
  canSave: boolean;
  fingerprint: string;
  need: { quantity: number; code: string; quote: string; version: number };
  files: SupplierFile[];
  history: Approval[];
}
export type Verification = { confirmed: boolean; amount: string; units: string };
export type SupplierRequest = {
  p_project_id: string; p_expected_revision: number; p_fingerprint: string; p_document_version_id: string;
  p_sha256: string; p_unit_cents: number; p_received: number; p_request_id: string;
};

function signedUnits({ document: d }: SupplierFile) {
  return d.kind === 'offer' ? 0 : d.count * d.pack * (d.kind === 'credit' ? -1 : 1);
}

async function parseFiles(sources: unknown, fingerprint: string) {
  if (!Array.isArray(sources) || sources.length !== sheetCodes.length) return null;
  const files: SupplierFile[] = [];
  for (const code of sheetCodes) {
    const source: unknown = sources.find(x => x?.code === code);
    if (!hasShape(source, 'code documentVersionId sha256 bytes page') ||
        source.page !== 1 || !isId(source.documentVersionId) || !isHash(source.sha256) ||
        files.some(x => x.documentVersionId === source.documentVersionId || x.sha256 === source.sha256)) return null;
    const raw = makeSupplierPdf(code);
    if (source.bytes !== raw.byteLength || await sha256(raw) !== source.sha256) return null;
    const reading = readSupplierPdf(raw);
    if (reading.document.code !== code) return null;
    files.push({ ...reading, code, documentVersionId: source.documentVersionId, sha256: source.sha256, bytes: raw.length });
  }
  const lines = files.map(x => [x.code, x.documentVersionId, x.sha256, x.bytes].join(':')).sort();
  return await sha256(lines.join('|')) === fingerprint ? files : null;
}

function allowedNext(file: SupplierFile, history: Approval[], files: SupplierFile[]) {
  if (history.some(h => h.code === file.code)) return false;
  const { kind, related, supplier } = file.document;
  return kind !== 'credit' || files.some(f => f.document.kind === 'invoice' && f.document.supplier === supplier &&
    f.document.number === related && history.some(h => h.code === f.code));
}

/** The five sources are re-created and matched independently before accepting a persisted decision. */
export async function parseSupplierWorkspace(raw: unknown, projectId: string, organizationId: string): Promise<SupplierWorkspace | null> {
  if (!hasShape(raw, 'projectId organizationId revision canSave need fingerprint sources history') ||
      !isId(projectId) || raw.projectId !== projectId || !isId(organizationId) || raw.organizationId !== organizationId ||
      typeof raw.canSave !== 'boolean' || !isHash(raw.fingerprint) || !Array.isArray(raw.history) ||
      raw.revision !== raw.history.length || raw.history.length > sheetCodes.length ||
      !hasShape(raw.need, 'quantity code quote version')) return null;
  const { quantity, code, quote, version } = raw.need;
  if (quantity !== 21 || code !== 'EL-01' || quote !== 'DEV-TCE-001' || version !== 1) return null;
  const files = await parseFiles(raw.sources, raw.fingerprint);
  if (!files) return null;
  const history: Approval[] = [];
  for (const value of raw.history as unknown[]) {
    if (!hasShape(value, 'code revision requestId approvedAt received unitCents documentVersionId sha256')) return null;
    const file = files.find(f => f.code === value.code);
    if (!file || !allowedNext(file, history, files) || !isTimestamp(value.approvedAt) ||
        !isId(value.requestId) || history.some(h => h.requestId === value.requestId) ||
        value.revision !== history.length + 1 || value.documentVersionId !== file.documentVersionId ||
        value.sha256 !== file.sha256 || value.unitCents !== file.document.unitCents || value.received !== signedUnits(file)) return null;
    history.push({ code: file.code, revision: history.length + 1, requestId: value.requestId, approvedAt: value.approvedAt,
      received: signedUnits(file), unitCents: file.document.unitCents, documentVersionId: file.documentVersionId, sha256: file.sha256 });
  }
  return { projectId, organizationId, revision: history.length, canSave: raw.canSave, fingerprint: raw.fingerprint,
    need: { quantity, code, quote, version }, files, history };
}

export function prepareApproval(scope: SupplierWorkspace, code: SupplierCode, input: Verification, requestId: string): SupplierRequest | null {
  const file = scope.files.find(f => f.code === code);
  if (!file || !scope.canSave || input.confirmed !== true || !isId(requestId) ||
      scope.history.some(h => h.requestId === requestId) || !allowedNext(file, scope.history, scope.files)) return null;
  const { document } = file;
  const expected = signedUnits(file);
  if (expected !== 0 ? input.units !== String(Math.abs(expected)) : input.units !== '') return null;
  if (document.uncertain) {
    if (!/^\d{1,5}[,.]\d{2}$/.test(input.amount) ||
        Number(input.amount.replace(/[,.]/, '')) !== document.unitCents) return null;
  } else if (input.amount !== '') return null;
  return {
    p_project_id: scope.projectId, p_expected_revision: scope.revision, p_fingerprint: scope.fingerprint,
    p_document_version_id: file.documentVersionId, p_sha256: file.sha256, p_unit_cents: document.unitCents,
    p_received: expected, p_request_id: requestId,
  };
}

export function approvalMatches(receipt: unknown, draft: SupplierRequest, current: SupplierWorkspace) {
  if (!hasShape(receipt, 'code requestId revision') || draft.p_project_id !== current.projectId ||
      draft.p_fingerprint !== current.fingerprint || receipt.requestId !== draft.p_request_id ||
      receipt.revision !== draft.p_expected_revision + 1) return false;
  return current.history.some(a => a.requestId === receipt.requestId && a.revision === receipt.revision &&
    a.code === receipt.code && a.documentVersionId === draft.p_document_version_id &&
    a.sha256 === draft.p_sha256 && a.received === draft.p_received && a.unitCents === draft.p_unit_cents);
}
