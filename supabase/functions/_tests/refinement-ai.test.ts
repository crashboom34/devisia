import {
  ensureProjectClassification,
  generateRefinementQuestions,
  resolveRefinementOutputTokens,
} from '../_shared/refinement-ai.ts';
import { toSafeRefinementError } from '../_shared/refinement-error.ts';
import type { RefinementState } from '../_shared/btp-refinement.ts';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function assertRejects(action: () => Promise<unknown>, expected: unknown) {
  let caught: unknown;
  try {
    await action();
  } catch (error) {
    caught = error;
  }
  assert(caught === expected, 'expected the original AI failure');
}

const project = {
  id: 'project',
  title: 'Création d’une terrasse',
  description: 'Création d’une terrasse sur poteaux avec accès étroit.',
  organization_id: 'organization',
};
const state: RefinementState = {
  project_id: project.id,
  version: 0,
  status: 'DISCOVERY',
  facts: [],
  questions: [],
};
const preferences = { requestId: '5ea6c7f5-4e1f-4dcf-97cc-e4ef28d3d765' };
const route: any = {
  tier: 'business', tierId: 'tier', taskType: 'classification', complexity: 1,
  reasoningEffort: 'low', maxOutputTokens: 3000, models: [{ id: 'terra' }],
  routingMode: 'automatic', maxCostUsdMicros: null, requiredCapabilities: ['structured_outputs'],
};

function classificationDb(storedComplexity: number | null = null) {
  return {
    from(table: string) {
      const query: any = {
        select() { return query; },
        eq() { return query; },
        async maybeSingle() {
          return {
            data: table === 'quote_classifications' && storedComplexity
              ? { complexity: storedComplexity }
              : null,
            error: null,
          };
        },
        async upsert() { return { error: null }; },
      };
      return query;
    },
  };
}

for (const [code, status, publicCode] of [
  ['credit_balance_exhausted', 429, 'ai_limit_reached'],
  ['timeout', 503, 'ai_unavailable'],
  ['model_unavailable', 503, 'ai_unavailable'],
  ['ai_model_unavailable', 503, 'ai_unavailable'],
] as const) {
  Deno.test(`refinement stops after classification ${code} without a second AI call`, async () => {
    let classificationAttempts = 0;
    let questionAttempts = 0;
    const failure = Object.assign(new Error('provider detail'), { code });
    await assertRejects(async () => {
      const complexity = await ensureProjectClassification(
        classificationDb(), project, 'user', preferences,
        {
          selectRoute: async () => route,
          resolvePrompt: async () => ({ instructions: 'classify', version: 'test' }),
          executeRequest: async () => { classificationAttempts++; throw failure; },
        },
      );
      await generateRefinementQuestions(
        classificationDb(), project, state, 'user', complexity, preferences,
        { executeRequest: async () => { questionAttempts++; return {}; } },
      );
    }, failure);
    assert(classificationAttempts === 1, 'classification must dispatch once');
    assert(questionAttempts === 0, 'questions must not dispatch after classification failure');
    const safe = toSafeRefinementError(failure);
    assert(safe.status === status && safe.publicCode === publicCode, 'unexpected public mapping');
  });
}

Deno.test('refinement maps a post-route entitlement race without leaking internals', () => {
  const safe = toSafeRefinementError(Object.assign(new Error('Budget or database detail'), {
    code: 'ai_model_not_entitled',
  }));
  assert(safe.status === 403 && safe.publicCode === 'ai_not_entitled', 'entitlement race must remain explicit');
  assert(!safe.publicMessage.includes('database'), 'internal detail must not escape');
});

Deno.test('refinement does not turn an unavailable question route into rules success', async () => {
  const failure = new Error('Les modèles IA de la politique test sont indisponibles');
  let providerAttempts = 0;
  await assertRejects(() => generateRefinementQuestions(
    classificationDb(), project, state, 'user', 2, preferences,
    {
      selectRoute: async () => { throw failure; },
      executeRequest: async () => { providerAttempts++; return {}; },
    },
  ), failure);
  assert(providerAttempts === 0, 'provider must not run without an admitted route');
  const safe = toSafeRefinementError(failure);
  assert(safe.status === 503 && safe.publicCode === 'ai_unavailable', 'route must map to explicit unavailability');
});

Deno.test('refinement keeps an existing classification without a new AI call', async () => {
  let routeCalls = 0;
  const complexity = await ensureProjectClassification(
    classificationDb(3), project, 'user', preferences,
    {
      selectRoute: async () => { routeCalls++; return route; },
      executeRequest: async () => ({}),
    },
  );
  assert(complexity === 3 && routeCalls === 0, 'stored classification must be reused');
});

Deno.test('refinement uses deterministic rules only after a valid empty AI response', async () => {
  let providerAttempts = 0;
  const result = await generateRefinementQuestions(
    classificationDb(), project, state, 'user', 2, preferences,
    {
      selectRoute: async () => ({ ...route, taskType: 'quote_review' }),
      resolvePrompt: async () => ({ instructions: 'questions', version: 'test' }),
      executeRequest: async (_context, _request, validate) => {
        providerAttempts++;
        const content = '{"questions":[]}';
        validate?.(content);
        return { content };
      },
    },
  );
  assert(providerAttempts === 1, 'one valid AI response expected');
  assert(result.source === 'rules' && result.questions.length > 0, 'deterministic questions expected after valid empty output');
});

Deno.test('refinement sends knowledge values without document provenance', async () => {
  let input = '';
  const knowledgeState: RefinementState = {
    ...state,
    facts: [{
      key: 'surface-projet-m2', value: '42 m²', status: 'KNOWN', scope: 'BASE', source: 'knowledge', revision: 1,
      provenance: {
        validatedAt: '2026-12-06T09:00:00.000Z',
        factIds: ['00000000-0000-4000-8000-000000000001'],
        sources: [{
          factId: '00000000-0000-4000-8000-000000000001', sourceType: 'plan',
          documentId: '00000000-0000-4000-8000-000000000002',
          documentVersionId: '00000000-0000-4000-8000-000000000003',
          pageNumber: 2, label: 'nom-client-confidentiel.pdf',
        }],
      },
    }],
  };
  await generateRefinementQuestions(
    classificationDb(), project, knowledgeState, 'user', 2, preferences,
    {
      selectRoute: async () => ({ ...route, taskType: 'quote_review' }),
      resolvePrompt: async () => ({ instructions: 'questions', version: 'test' }),
      executeRequest: async (_context, request, validate) => {
        input = String(request.input);
        const content = '{"questions":[]}';
        validate?.(content);
        return { content };
      },
    },
  );
  assert(input.includes('42 m²'), 'validated value must remain available to question routing');
  assert(!input.includes('nom-client-confidentiel') && !input.includes('documentVersionId'),
    'document provenance must not leave the refinement boundary');
});

Deno.test('refinement output allowance adapts to complexity and reasoning without bypassing the route cap', () => {
  const economical = resolveRefinementOutputTokens({
    ...route, maxOutputTokens: 6_000, reasoningEffort: 'none',
  }, 1, state);
  const complexReasoning = resolveRefinementOutputTokens({
    ...route, maxOutputTokens: 6_000, reasoningEffort: 'medium',
  }, 3, {
    ...state,
    facts: Array.from({ length: 8 }, (_, index) => ({
      key: `fact-${index}`, value: 'valeur', status: 'KNOWN' as const,
      scope: 'BASE' as const, source: 'user' as const, revision: 1,
    })),
  });
  const budgetBound = resolveRefinementOutputTokens({
    ...route, maxOutputTokens: 1_800, reasoningEffort: 'high',
  }, 3, state);

  assert(economical < complexReasoning, 'simple non-reasoning work must not pay the complex allowance');
  assert(complexReasoning > 1_600, 'complex reasoning must not retain the incident cap');
  assert(budgetBound === 1_800, 'the authorized route/model/budget cap remains final');
});

Deno.test('refinement sends the adaptive allowance to the gateway', async () => {
  let maxOutputTokens = 0;
  await generateRefinementQuestions(
    classificationDb(), project, state, 'user', 3, preferences,
    {
      selectRoute: async () => ({ ...route, taskType: 'quote_review', maxOutputTokens: 6_000, reasoningEffort: 'medium' }),
      resolvePrompt: async () => ({ instructions: 'questions', version: 'test' }),
      executeRequest: async (_context, request, validate) => {
        maxOutputTokens = request.maxOutputTokens;
        const content = '{"questions":[]}';
        validate?.(content);
        return { content };
      },
    },
  );
  assert(maxOutputTokens > 1_600 && maxOutputTokens <= 6_000, 'adaptive bounded allowance expected');
});
