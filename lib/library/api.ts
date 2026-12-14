import { getSupabaseClient, supabaseConfiguration } from '@/lib/supabase';
import { isolatedStudyTarget } from '@/lib/vision/project-api';
import { StudyFailure, type StudyService } from '@/lib/studies/use-private-study';
import { matchReceipt, parseLibrary, type LibraryRequest, type Library } from './workspace';

const available = () => typeof window !== 'undefined' && process.env.NODE_ENV !== 'production' &&
  process.env.NEXT_PUBLIC_LIBRARY_STUDY_ENABLED === 'true' && process.env.NEXT_PUBLIC_PLAN_VISION_ENABLED !== 'true' &&
  supabaseConfiguration.valid && isolatedStudyTarget(window.location.origin, supabaseConfiguration.url);

async function read(projectId: string, organizationId: string, signal: AbortSignal) {
  if (signal.aborted || !available()) return null;
  const { data, error } = await getSupabaseClient().rpc('get_work_library', {
    p_project_id: projectId,
  }).abortSignal(signal);
  if (error || !data || signal.aborted) return null;
  return parseLibrary(data, projectId, organizationId);
}

export const libraryService: StudyService<Library, LibraryRequest> = {
  read,
  async write(scope, draft, signal) {
    if (signal.aborted || !available() || !scope.canSave || scope.projectId !== draft.p_project_id) throw new StudyFailure('access');
    const { data, error } = await getSupabaseClient().rpc('record_work_library', draft).abortSignal(signal);
    if (error) {
      if (['42501', 'P1802', 'P1803', 'PGRST301'].includes(error.code)) throw new StudyFailure('access');
      if (['P1801', 'P1804', 'P1805', 'P1806'].includes(error.code)) throw new StudyFailure('stale');
      if (['22023', 'P1807', '23505'].includes(error.code)) throw new StudyFailure('refused');
      throw new StudyFailure('unknown');
    }
    const current = await read(scope.projectId, scope.organizationId, signal);
    if (!current) throw new StudyFailure('access');
    if (!matchReceipt(data, draft, current)) throw new StudyFailure('unknown');
    return current;
  },
  success: () => 'Décision vérifiée dans l’historique. Devis accepté inchangé.',
};
