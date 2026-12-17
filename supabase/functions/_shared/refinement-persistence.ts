import {
  applyAnswers,
  type AnswerInput,
  type RefinementState,
} from './btp-refinement.ts';

export class RefinementPersistenceError extends Error {
  constructor(public readonly code: 'refinement_conflict' | 'persistence_failed') {
    super(code === 'refinement_conflict'
      ? 'Le dossier a changé. Actualisez-le avant de répondre.'
      : 'La sauvegarde de l’affinage a échoué.');
    this.name = 'RefinementPersistenceError';
  }
}

export async function persistSubmittedRefinementAnswers(
  supabase: any,
  params: {
    projectId: string;
    userId: string;
    expectedVersion: number;
    state: RefinementState;
    answers: AnswerInput[];
  },
): Promise<RefinementState> {
  const answered = applyAnswers(params.state, params.answers);
  const { data, error } = await supabase.rpc('save_project_refinement', {
    p_project_id: params.projectId,
    p_user_id: params.userId,
    p_expected_version: params.expectedVersion,
    p_status: answered.status,
    p_facts: answered.facts,
    p_questions: answered.questions,
  });
  if (error) {
    if (String(error.message || '').includes('REFINEMENT_CONFLICT')) {
      throw new RefinementPersistenceError('refinement_conflict');
    }
    throw new RefinementPersistenceError('persistence_failed');
  }
  if (!data || typeof data !== 'object' || !Number.isInteger(data.version)
      || !Array.isArray(data.facts) || !Array.isArray(data.questions)) {
    throw new RefinementPersistenceError('persistence_failed');
  }
  return data as RefinementState;
}
