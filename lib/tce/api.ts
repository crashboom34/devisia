import { getSupabaseClient } from '@/lib/supabase';
import { canStudy, readBim } from '@/lib/bim/api';
import { StudyFailure, type StudyService } from '@/lib/studies/use-private-study';
import { confirmReceipt, parseTce, type TceWorkspace, type TceRequest } from './workspace';

const available = () => canStudy() && process.env.NEXT_PUBLIC_TCE_STUDY_ENABLED === 'true';

async function read(projectId: string, organizationId: string, signal: AbortSignal) {
  if (!available()) return null;
  const { data, error } = await getSupabaseClient().rpc('get_project_tce_workspace', {
    p_project_id: projectId,
  }).abortSignal(signal);
  if (error || !data || signal.aborted) return null;
  // Independently verify the two PDFs and remeasure the authorized, calibrated BIM revision.
  const bim = await readBim(projectId, organizationId, signal);
  return bim && !signal.aborted ? parseTce(data, bim) : null;
}

export const tceService: StudyService<TceWorkspace, TceRequest> = {
  read,
  async write(scope, draft, signal) {
    if (!available() || !scope.canSave || scope.projectId !== draft.p_project_id) throw new StudyFailure('access');
    const { data, error } = await getSupabaseClient().rpc('save_project_tce_revision', draft).abortSignal(signal);
    if (error) {
      if (['42501', 'P1602', 'P1603', 'PGRST301'].includes(error.code)) throw new StudyFailure('access');
      if (['P1601', 'P1604', 'P1605', 'P1606'].includes(error.code)) throw new StudyFailure('stale');
      if (['22023', 'P1607'].includes(error.code)) throw new StudyFailure('refused');
      throw new StudyFailure('unknown');
    }
    const current = await read(scope.projectId, scope.organizationId, signal);
    if (!current) throw new StudyFailure('access');
    if (!confirmReceipt(data, draft, current)) throw new StudyFailure('unknown');
    return current;
  },
  success: (_, scope) => 'Étude enregistrée. Révision actuelle ' + scope.revision + '. Devis inchangé.',
};
