import { persistSubmittedRefinementAnswers } from '../_shared/refinement-persistence.ts';
import { fallbackQuestions, type RefinementState } from '../_shared/btp-refinement.ts';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test('submitted refinement answers are durably saved before any later AI work', async () => {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const state: RefinementState = {
    project_id: '00000000-0000-4000-8000-000000000001', version: 4,
    status: 'REFINEMENT', facts: [], questions: fallbackQuestions('Toiture terrasse', []),
  };
  const supabase = {
    async rpc(name: string, args: Record<string, unknown>) {
      calls.push([name, args]);
      return {
        data: {
          ...state,
          version: 5,
          status: args.p_status,
          facts: args.p_facts,
          questions: args.p_questions,
        },
        error: null,
      };
    },
  };

  const saved = await persistSubmittedRefinementAnswers(supabase, {
    projectId: state.project_id,
    userId: '00000000-0000-4000-8000-000000000002',
    expectedVersion: 4,
    state,
    answers: [{ id: state.questions[0].id, value: 'Je ne dispose pas du document' }],
  });

  assert(calls.length === 1 && calls[0][0] === 'save_project_refinement', 'one durable save expected');
  assert(calls[0][1].p_expected_version === 4, 'optimistic version must be enforced');
  assert(saved.version === 5, 'database version must be returned');
  assert(saved.questions[0].status === 'ANSWERED', 'submitted answer must be stored');
  assert(saved.facts.at(-1)?.status === 'MISSING', 'missing document must stay an explicit unknown');
});

Deno.test('answer persistence exposes a version conflict and never hides it as AI failure', async () => {
  const state: RefinementState = {
    project_id: '00000000-0000-4000-8000-000000000001', version: 1,
    status: 'REFINEMENT', facts: [], questions: fallbackQuestions('Toiture terrasse', []),
  };
  let code = '';
  try {
    await persistSubmittedRefinementAnswers({
      async rpc() { return { data: null, error: { message: 'REFINEMENT_CONFLICT' } }; },
    }, {
      projectId: state.project_id, userId: 'user', expectedVersion: 1, state,
      answers: [{ id: state.questions[0].id, value: 'Non' }],
    });
  } catch (error) {
    code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  }
  assert(code === 'refinement_conflict', 'stable refinement conflict expected');
});
