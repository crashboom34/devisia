import { getSupabaseClient, supabaseConfiguration } from '@/lib/supabase';
import { isId } from '@/lib/studies/contract';
import { StudyFailure, type StudyService } from '@/lib/studies/use-private-study';
import { isolatedStudyTarget } from '@/lib/vision/project-api';
import { canSubmit, matchErpReceipt, parseErp, permitted, studyProject, type ErpRequest, type ErpSite } from './workspace';

const available = () => typeof window !== 'undefined' && process.env.NODE_ENV !== 'production' &&
  process.env.NEXT_PUBLIC_ERP_STUDY_ENABLED === 'true' && process.env.NEXT_PUBLIC_PLAN_VISION_ENABLED !== 'true' &&
  navigator.onLine && supabaseConfiguration.valid && isolatedStudyTarget(window.location.origin, supabaseConfiguration.url);

async function sameSession(userId: string, signal: AbortSignal) {
  if (signal.aborted || !available() || !isId(userId)) return false;
  const { data, error } = await getSupabaseClient().auth.getSession();
  return !signal.aborted && available() && !error && data.session?.user.id === userId;
}

export function erpServiceFor(userId: string): StudyService<ErpSite, ErpRequest> {
  const read = async (projectId: string, organizationId: string, signal: AbortSignal) => {
    if (!studyProject(projectId, organizationId) || !await sameSession(userId, signal)) return null;
    const { data, error } = await getSupabaseClient().rpc('get_erp_workspace', {
      p_project_id: projectId,
    }).abortSignal(signal);
    if (error || !data || signal.aborted || !available()) return null;
    return parseErp(data, projectId, organizationId);
  };

  return {
    read,
    async write(scope, op, signal) {
      if (!studyProject(scope.projectId, scope.organizationId) || scope.projectId !== op.p_project_id ||
          !permitted(scope, op.p_action) || !await sameSession(userId, signal)) throw new StudyFailure('access');
      if (!canSubmit(scope, op)) throw new StudyFailure('stale');
      const { data, error } = await getSupabaseClient().rpc('record_erp_event', op).abortSignal(signal);
      if (error) {
        if (['42501', 'P2002', 'P2003', 'PGRST301'].includes(error.code)) throw new StudyFailure('access');
        if (['P2001', 'P2004', 'P2005'].includes(error.code)) throw new StudyFailure('stale');
        if (['22023', 'P2007', '23505'].includes(error.code)) throw new StudyFailure('refused');
        throw new StudyFailure('unknown');
      }
      const current = await read(scope.projectId, scope.organizationId, signal);
      if (!current) throw new StudyFailure('access');
      if (!matchErpReceipt(data, op, current)) throw new StudyFailure('unknown');
      return current;
    },
    success: () => 'Enregistrement vérifié dans le journal.',
  };
}
