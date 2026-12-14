import { hasShape, isHash, isId, isTimestamp } from '@/lib/studies/contract';
import type { StudyIdentity } from '@/lib/studies/use-private-study';
import { AS_OF, COMMON, breakdown, stalePrice, validParameters, type Parameters } from './calcul';

interface RecordStamp { version: number; requestId: string; createdAt: string }
export interface WorkVersion extends RecordStamp { parameters: Parameters }
interface Application extends RecordStamp { saleCents: number; costCents: number }
export interface Library extends StudyIdentity {
  model: 'EL-01@1';
  asOf: string;
  fingerprint: string;
  accepted: { number: 'DEV-TCE-001'; version: 1; quantity: 21; saleCents: 2500 };
  draft: { number: 'DEV-OUV-002'; version: number | null; quantity: 21; saleCents: number };
  versions: WorkVersion[];
  applications: Application[];
}

type Decision = { action: 'copy' } | { action: 'revise'; parameters: Parameters } | { action: 'apply'; version: number };
export interface LibraryRequest {
  p_project_id: string;
  p_expected_revision: number;
  p_fingerprint: string;
  p_action: Decision['action'];
  p_parameters: Parameters | null;
  p_version: number;
  p_draft: string | null;
  p_request_id: string;
}

const equal = (a: Parameters, b: Parameters) => a.mechanismCents === b.mechanismCents && a.minutes === b.minutes &&
  a.hourlyCents === b.hourlyCents && a.saleCents === b.saleCents && a.priceDate === b.priceDate && a.source === b.source;

export const canRevise = (previous: Parameters, next: Parameters) =>
  validParameters(next) && !stalePrice(next) && next.source !== COMMON.source && !equal(previous, next);

function stamp(v: Record<string, unknown>, ids: Set<string>, since: number): RecordStamp | null {
  if (typeof v.version !== 'number' || !Number.isSafeInteger(v.version) || v.version < 1 ||
      !isId(v.requestId) || ids.has(v.requestId) || !isTimestamp(v.createdAt) || Date.parse(v.createdAt) < since) return null;
  ids.add(v.requestId);
  return { version: v.version, requestId: v.requestId, createdAt: v.createdAt };
}

/** Model, source and target are fixed for the isolated exercise. Reject partial or inconsistent journals. */
export function parseLibrary(raw: unknown, projectId: string, organizationId: string): Library | null {
  if (!isId(projectId) || !isId(organizationId) ||
      !hasShape(raw, 'projectId organizationId revision canSave fingerprint asOf model accepted draft versions applications') ||
      raw.projectId !== projectId || raw.organizationId !== organizationId || typeof raw.canSave !== 'boolean' ||
      !isHash(raw.fingerprint) || raw.asOf !== AS_OF || raw.model !== 'EL-01@1' ||
      !Array.isArray(raw.versions) || !Array.isArray(raw.applications) ||
      raw.revision !== raw.versions.length + raw.applications.length) return null;
  const { accepted, draft } = raw;
  if (!hasShape(accepted, 'number version quantity saleCents') || accepted.number !== 'DEV-TCE-001' ||
      accepted.version !== 1 || accepted.quantity !== 21 || accepted.saleCents !== 2500 ||
      !hasShape(draft, 'number version quantity saleCents') || draft.number !== 'DEV-OUV-002' ||
      draft.quantity !== 21) return null;
  const ids = new Set<string>();
  const versions: WorkVersion[] = [];
  for (const row of raw.versions) {
    if (!hasShape(row, 'version requestId createdAt parameters') || !validParameters(row.parameters)) return null;
    const prev = versions.at(-1);
    const meta = stamp(row, ids, prev ? Date.parse(prev.createdAt) : 0);
    if (!meta || meta.version !== versions.length + 1 ||
        !(prev ? canRevise(prev.parameters, row.parameters) : equal(COMMON, row.parameters))) return null;
    versions.push({ ...meta, parameters: row.parameters });
  }
  const applications: Application[] = [];
  for (const row of raw.applications) {
    if (!hasShape(row, 'version requestId createdAt saleCents costCents')) return null;
    const prev = applications.at(-1);
    const meta = stamp(row, ids, prev ? Date.parse(prev.createdAt) : 0);
    if (!meta || prev?.version === meta.version) return null;
    const selected = versions[meta.version - 1];
    if (!selected || Date.parse(selected.createdAt) > Date.parse(meta.createdAt) || stalePrice(selected.parameters) ||
        row.saleCents !== selected.parameters.saleCents) return null;
    const { costCents } = breakdown(selected.parameters, draft.quantity);
    if (row.costCents !== costCents) return null;
    applications.push({ ...meta, costCents, saleCents: selected.parameters.saleCents });
  }
  const last = applications.at(-1);
  const version = last?.version ?? null;
  const saleCents = last?.saleCents ?? accepted.saleCents;
  if (draft.version !== version || draft.saleCents !== saleCents) return null;
  return { organizationId, projectId, canSave: raw.canSave, model: raw.model, asOf: AS_OF, fingerprint: raw.fingerprint,
    revision: raw.revision, versions, applications,
    draft: { number: draft.number, quantity: 21, saleCents, version },
    accepted: { number: accepted.number, version: 1, quantity: 21, saleCents: 2500 } };
}

export function prepareDecision(scope: Library, decision: Decision, requestId: string): LibraryRequest | null {
  if (!scope.canSave || !isId(requestId) ||
      [...scope.versions, ...scope.applications].some(row => row.requestId === requestId)) return null;
  const last = scope.versions.at(-1);
  const version = decision.action === 'apply' ? decision.version : scope.versions.length;
  if (decision.action === 'copy') {
    if (last) return null;
  } else if (decision.action === 'revise') {
    if (!last || !canRevise(last.parameters, decision.parameters)) return null;
  } else if (decision.action === 'apply') {
    const row = scope.versions[version - 1];
    if (!row || row.version !== version || version === scope.draft.version || stalePrice(row.parameters)) return null;
  } else return null;
  return { p_project_id: scope.projectId, p_expected_revision: scope.revision, p_fingerprint: scope.fingerprint,
    p_request_id: requestId, p_action: decision.action, p_version: version,
    p_parameters: decision.action === 'revise' ? { ...decision.parameters } : null,
    p_draft: decision.action === 'apply' ? scope.draft.number : null };
}

export function matchReceipt(raw: unknown, request: LibraryRequest, current: Library) {
  if (!hasShape(raw, 'action version requestId') || raw.action !== request.p_action ||
      raw.requestId !== request.p_request_id || request.p_project_id !== current.projectId ||
      current.revision <= request.p_expected_revision) return false;
  if (request.p_action === 'apply') {
    return request.p_parameters === null && request.p_draft === current.draft.number && raw.version === request.p_version &&
      current.applications.some(a => a.requestId === raw.requestId && a.version === request.p_version);
  }
  const row = current.versions[request.p_version];
  if (!row || request.p_draft !== null || row.version !== raw.version || row.requestId !== raw.requestId) return false;
  return request.p_action === 'copy' ? row.version === 1 && request.p_parameters === null :
    request.p_action === 'revise' && !!request.p_parameters && equal(row.parameters, request.p_parameters);
}
