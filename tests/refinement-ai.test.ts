import { describe, expect, it, vi } from 'vitest';
import {
  ensureProjectClassification,
  generateRefinementQuestions,
} from '../supabase/functions/_shared/refinement-ai';
import { toSafeRefinementError } from '../supabase/functions/_shared/refinement-error';
import type { RefinementState } from '../supabase/functions/_shared/btp-refinement';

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
const route = {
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

describe('refinement AI failure contract', () => {
  it.each([
    ['credit_balance_exhausted', 429, 'ai_limit_reached'],
    ['timeout', 503, 'ai_unavailable'],
    ['model_unavailable', 503, 'ai_unavailable'],
  ] as const)('arrête le parcours après classification %s sans deuxième appel IA', async (code, status, publicCode) => {
    let classificationAttempts = 0;
    let questionAttempts = 0;
    const failure = Object.assign(new Error('provider detail'), { code });
    await expect((async () => {
      const complexity = await ensureProjectClassification(
        classificationDb(), project, 'user', preferences,
        {
          selectRoute: vi.fn(async () => route) as any,
          resolvePrompt: vi.fn(async () => ({ instructions: 'classify', version: 'test' })) as any,
          executeRequest: vi.fn(async () => { classificationAttempts++; throw failure; }) as any,
        },
      );
      await generateRefinementQuestions(
        classificationDb(), project, state, 'user', complexity, preferences,
        { executeRequest: vi.fn(async () => { questionAttempts++; }) as any },
      );
    })()).rejects.toBe(failure);
    expect(classificationAttempts).toBe(1);
    expect(questionAttempts).toBe(0);
    expect(toSafeRefinementError(failure)).toMatchObject({ status, publicCode });
  });

  it('ne transforme pas une route de questions indisponible en succès rules', async () => {
    const failure = new Error('Les modèles IA de la politique test sont indisponibles');
    let providerAttempts = 0;
    await expect(generateRefinementQuestions(
      classificationDb(), project, state, 'user', 2, preferences,
      {
        selectRoute: vi.fn(async () => { throw failure; }) as any,
        executeRequest: vi.fn(async () => { providerAttempts++; }) as any,
      },
    )).rejects.toBe(failure);
    expect(providerAttempts).toBe(0);
    expect(toSafeRefinementError(failure)).toMatchObject({ status: 503, publicCode: 'ai_unavailable' });
  });

  it('conserve la classification existante sans nouvel appel IA', async () => {
    const selectRoute = vi.fn();
    await expect(ensureProjectClassification(
      classificationDb(3), project, 'user', preferences,
      { selectRoute: selectRoute as any, executeRequest: vi.fn() as any },
    )).resolves.toBe(3);
    expect(selectRoute).not.toHaveBeenCalled();
  });

  it('utilise les questions déterministes seulement après une réponse IA valide mais vide', async () => {
    const executeRequest = vi.fn(async (_context, _request, validate) => {
      const content = '{"questions":[]}';
      validate?.(content);
      return { content };
    });
    const result = await generateRefinementQuestions(
      classificationDb(), project, state, 'user', 2, preferences,
      {
        selectRoute: vi.fn(async () => ({ ...route, taskType: 'quote_review' })) as any,
        resolvePrompt: vi.fn(async () => ({ instructions: 'questions', version: 'test' })) as any,
        executeRequest: executeRequest as any,
      },
    );
    expect(executeRequest).toHaveBeenCalledTimes(1);
    expect(result.source).toBe('rules');
    expect(result.questions.length).toBeGreaterThan(0);
  });
});
