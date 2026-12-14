import { getSupabaseClient, supabaseConfiguration } from '@/lib/supabase';
import { isolatedStudyTarget } from '@/lib/vision/project-api';
import { acceptsControl, referenceBytes } from './maison';
import { parseBimWorkspace, verifiedConfirmation, type BimWorkspace } from './workspace';

export interface ConfirmationRequest {
  operation: string;
  projectId: string;
  expected: number;
  sourceIds: string[];
  fingerprint: string;
  mm: number;
}

export function canStudy() {
  return typeof window !== 'undefined' && process.env.NODE_ENV !== 'production' &&
    process.env.NEXT_PUBLIC_BIM_STUDY_ENABLED === 'true' &&
    process.env.NEXT_PUBLIC_PLAN_VISION_ENABLED !== 'true' && supabaseConfiguration.valid &&
    isolatedStudyTarget(window.location.origin, supabaseConfiguration.url);
}

export class BimFailure extends Error {
  constructor(public kind: 'access' | 'stale' | 'refused' | 'unknown') { super(kind); }
}

export async function readBim(projectId: string, organizationId: string, signal: AbortSignal) {
  if (!canStudy()) return null;
  const { data, error } = await getSupabaseClient().rpc('get_bim_workspace', { p_project_id: projectId })
    .abortSignal(signal);
  const scope = error ? null : parseBimWorkspace(data, projectId, organizationId);
  if (!scope) return null;
  const canonical = scope.sources.map(s => s.versionId + ':' + s.sha256Hex).join('|');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical)));
  const actual = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
  if (actual !== scope.fingerprint || signal.aborted) return null;
  await Promise.all(scope.sources.map(referenceBytes));
  return signal.aborted ? null : scope;
}

export function buildConfirmation(scope: BimWorkspace, mm: number): ConfirmationRequest {
  if (!scope.canConfirm || !acceptsControl(mm)) throw new BimFailure('refused');
  return { operation: crypto.randomUUID(), projectId: scope.projectId, expected: scope.workspaceRevision,
    sourceIds: scope.sources.map(x => x.sourceId), fingerprint: scope.fingerprint, mm };
}

export async function confirmBim(draft: ConfirmationRequest, scope: BimWorkspace, signal: AbortSignal) {
  if (!canStudy() || !scope.canConfirm || scope.projectId !== draft.projectId) throw new BimFailure('access');
  if (draft.fingerprint !== scope.fingerprint || draft.sourceIds.length !== 2 ||
      draft.sourceIds.some((id,i) => id !== scope.sources[i].sourceId)) throw new BimFailure('stale');
  if (!acceptsControl(draft.mm)) throw new BimFailure('refused');
  const { data, error } = await getSupabaseClient().rpc('confirm_bim_control_measurement', {
    p_project_id: draft.projectId, p_expected_revision: draft.expected, p_source_ids: draft.sourceIds,
    p_measurement_mm: draft.mm, p_idempotency_key: draft.operation,
  }).abortSignal(signal);
  if (error) {
    if (['42501', 'P1502', 'PGRST301'].includes(error.code)) throw new BimFailure('access');
    if (['P1501', 'P1506'].includes(error.code)) throw new BimFailure('stale');
    if (['P1503', 'P1504', 'P1505', '22023'].includes(error.code)) throw new BimFailure('refused');
    throw new BimFailure('unknown');
  }
  const id = verifiedConfirmation(data, draft.projectId, draft.expected, draft.mm);
  if (!id) throw new BimFailure('unknown');
  const current = await readBim(scope.projectId, scope.organizationId, signal);
  if (!current) throw new BimFailure('access');
  if (current.fingerprint !== scope.fingerprint ||
      !current.corrections.some(c => c.confirmationId === id &&
        c.measurementMm === draft.mm && c.workspaceRevision === draft.expected + 1)) {
    throw new BimFailure('unknown');
  }
  return current;
}
