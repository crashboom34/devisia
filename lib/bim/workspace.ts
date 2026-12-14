import { acceptsControl, isBinding, type SheetBinding } from './maison';

export type BimSheet = SheetBinding & { sourceId: string; documentId: string; status: 'validated' };
export interface Correction {
  confirmationId: string;
  revision: number;
  workspaceRevision: number;
  previousMeasurementMm: number | null;
  measurementMm: number;
  expectedMm: number;
  toleranceMm: number;
  createdAt: string;
}
export interface BimWorkspace {
  projectId: string;
  organizationId: string;
  workspaceRevision: number;
  revision: number;
  sources: BimSheet[];
  canConfirm: boolean;
  latest: number | null;
  corrections: Correction[];
  fingerprint: string;
}
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const id = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const timestamp = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v));
const expected = (v: Record<string, unknown>) => v.expectedMm === 6400 && v.toleranceMm === 10;
const validSource = (v: unknown): v is BimSheet => record(v) && id(v.sourceId) && id(v.documentId) &&
  v.status === 'validated' && isBinding(v);

function validGeometry(v: unknown) {
  return record(v) && v.schemaVersion === 1 && v.fixture === 'RIVE-03' && v.widthMm === 10800 &&
    v.depthMm === 6400 && v.ceilingMm === 2800 && v.topMm === 3280;
}

function correction(v: unknown): v is Correction {
  return record(v) && id(v.confirmationId) && v.revision === 1 && timestamp(v.createdAt) &&
    Number.isSafeInteger(v.workspaceRevision) && expected(v) && acceptsControl(v.measurementMm) &&
    (v.previousMeasurementMm === null || acceptsControl(v.previousMeasurementMm));
}

/** Accept only the complete, bound synthetic contract. Keep quantities hidden on any discrepancy. */
export function parseBimWorkspace(v: unknown, projectId: string, organizationId: string): BimWorkspace | null {
  if (!id(projectId) || !id(organizationId) || !record(v) || v.projectId !== projectId || v.organizationId !== organizationId ||
      v.permission !== 'plan_bim_reconstruction' || v.accessEnabled !== true || v.blockedReason !== null ||
      !Array.isArray(v.requiredPermissions) || v.requiredPermissions.length !== 2 ||
      v.requiredPermissions[0] !== 'plans_metres' || v.requiredPermissions[1] !== 'plans_3d' ||
      !record(v.switches) || v.switches.reconstructionEnabled !== true || typeof v.switches.confirmationEnabled !== 'boolean' ||
      v.importEnabled !== false || v.exportEnabled !== false) return null;
  const { sources, authorizedRevision: r, controlMeasurement: c, corrections } = v;
  if (!Array.isArray(sources) || sources.length !== 2 || !validSource(sources[0]) || !validSource(sources[1]) ||
      sources[0].role !== 'plan' || sources[1].role !== 'facade' || sources[0].versionId === sources[1].versionId ||
      sources[0].sourceId === sources[1].sourceId || sources[0].documentId === sources[1].documentId ||
      !record(r) || r.revision !== 1 || typeof r.sourceFingerprint !== 'string' ||
      !/^[a-f0-9]{64}$/.test(r.sourceFingerprint) || !timestamp(r.createdAt) || !validGeometry(r.geometry) ||
      !record(c) || c.status !== 'verified' || c.scaleReferencePoints !== 594 || c.scaleReferenceMm !== 10800 ||
      c.controlReferencePoints !== 352 || !expected(c)) return null;
  if (!Array.isArray(corrections) || corrections.length > 100 || !corrections.every(correction) ||
      v.workspaceRevision !== 1 + corrections.length || new Set(corrections.map(x => x.confirmationId)).size !== corrections.length ||
      corrections.some((x, i) => x.workspaceRevision !== i + 2 ||
        x.previousMeasurementMm !== (corrections[i - 1]?.measurementMm ?? null))) return null;
  const latest = corrections.at(-1)?.measurementMm ?? null;
  if (latest !== c.latestMeasurementMm || c.confirmed !== (latest !== null)) return null;
  return { projectId, organizationId, workspaceRevision: v.workspaceRevision, revision: r.revision,
    sources: [sources[0], sources[1]], canConfirm: v.switches.confirmationEnabled,
    latest, corrections, fingerprint: r.sourceFingerprint };
}

export function verifiedConfirmation(v: unknown, projectId: string, previous: number, mm: number) {
  return record(v) && v.status === 'confirmed' && v.projectId === projectId && v.workspaceRevision === previous + 1 &&
    acceptsControl(mm) && v.measurementMm === mm && id(v.confirmationId) && expected(v) &&
    typeof v.idempotentReplay === 'boolean' ? v.confirmationId : null;
}
