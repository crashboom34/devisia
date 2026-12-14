import { getSupabaseClient, supabaseConfiguration } from '@/lib/supabase';
import { isolatedStudyTarget } from '@/lib/vision/project-api';
import { StudyFailure, type StudyService } from '@/lib/studies/use-private-study';
import { approvalMatches, parseSupplierWorkspace, type SupplierRequest, type SupplierWorkspace } from './workspace';

const available = () => typeof window !== 'undefined' && process.env.NODE_ENV !== 'production' &&
  process.env.NEXT_PUBLIC_SUPPLIER_STUDY_ENABLED === 'true' && process.env.NEXT_PUBLIC_PLAN_VISION_ENABLED !== 'true' &&
  supabaseConfiguration.valid && isolatedStudyTarget(window.location.origin, supabaseConfiguration.url);

async function read(projectId: string, organizationId: string, signal: AbortSignal) {
  if (!available()) return null;
  const { data, error } = await getSupabaseClient().rpc('get_supplier_workspace', {
    p_project_id: projectId,
  }).abortSignal(signal);
  if (error || !data || signal.aborted) return null;
  return parseSupplierWorkspace(data, projectId, organizationId);
}

export const supplierService: StudyService<SupplierWorkspace, SupplierRequest> = {
  read,
  async write(scope, draft, signal) {
    if (!available() || !scope.canSave || scope.projectId !== draft.p_project_id) throw new StudyFailure('access');
    const { data, error } = await getSupabaseClient().rpc('approve_supplier_document', draft).abortSignal(signal);
    if (error) {
      if (['42501', 'P1702', 'P1703', 'PGRST301'].includes(error.code)) throw new StudyFailure('access');
      if (['P1701', 'P1704', 'P1705', 'P1706'].includes(error.code)) throw new StudyFailure('stale');
      if (['22023', 'P1707', '23505'].includes(error.code)) throw new StudyFailure('refused');
      throw new StudyFailure('unknown');
    }
    const current = await read(scope.projectId, scope.organizationId, signal);
    if (!current) throw new StudyFailure('access');
    if (!approvalMatches(data, draft, current)) throw new StudyFailure('unknown');
    return current;
  },
  success: (_, scope) => 'Pièce validée. ' + scope.history.length + ' sur ' + scope.files.length + ' dans le journal.',
};
