import { getSupabaseClient, supabaseConfiguration } from '@/lib/supabase';
import { matchesDraft, validVariant, verifyWorkspace, type Draft } from './workspace';
import { simulationReading } from './simulation-reading';

export function isolatedStudyTarget(page: string, database: string) {
  try {
    const local = (url: URL) => url.protocol === 'http:' &&
      (url.hostname === '127.0.0.1' || url.hostname === 'localhost') &&
      !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash;
    return local(new URL(page)) && local(new URL(database));
  } catch {
    return false;
  }
}

export function studiesAvailable() {
  return typeof window !== 'undefined' && process.env.NODE_ENV !== 'production' &&
    process.env.NEXT_PUBLIC_VISION_SIMULATION_ENABLED === 'true' &&
    process.env.NEXT_PUBLIC_PLAN_VISION_ENABLED !== 'true' &&
    supabaseConfiguration.valid && isolatedStudyTarget(window.location.origin, supabaseConfiguration.url);
}

export class StudyError extends Error {
  constructor(public kind: 'access' | 'refused' | 'unknown') {
    super(kind);
  }
}

export async function readSimulationControl(signal: AbortSignal) {
  if (!studiesAvailable()) return null;
  const { data, error } = await getSupabaseClient().rpc('get_vision_simulation_admin', {}).abortSignal(signal);
  return error ? null : simulationReading(data);
}

function rpcError(code: string) {
  if (code === '42501' || code === 'PGRST301') return new StudyError('access');
  if (['23514', '23505', '22023'].includes(code)) return new StudyError('refused');
  return new StudyError('unknown');
}

export async function readStudy(projectId: string, organizationId: string, signal: AbortSignal) {
  if (!studiesAvailable()) return null;
  const { data, error } = await getSupabaseClient().rpc('get_vision_workspace', { p_project_id: projectId })
    .abortSignal(signal);
  if (error) throw rpcError(error.code);
  return verifyWorkspace(data, projectId, organizationId);
}

export async function saveStudy(projectId: string, draft: Draft, signal: AbortSignal) {
  if (!studiesAvailable()) throw new StudyError('access');
  const { data, error } = await getSupabaseClient().rpc('save_vision_variant', {
    p_project_id: projectId, p_operation_key: draft.operationKey, p_label: draft.label,
    p_view_kind: draft.viewKind, p_parameters: draft.parameters,
    p_source_selection: draft.sources.map(({ documentVersionId, role, page }) => ({ documentVersionId, role, page })),
  }).abortSignal(signal);
  if (error) throw rpcError(error.code);
  if (!validVariant(data) || !matchesDraft(data, draft)) throw new StudyError('unknown');
  return data;
}
