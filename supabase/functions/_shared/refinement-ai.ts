import { CLASSIFICATION_INSTRUCTIONS, QUESTION_INSTRUCTIONS, QUESTION_SCHEMA, resolveAiPrompt } from './ai-prompts.ts';
import {
  fallbackQuestions,
  normalizeQuestions,
  type RefinementQuestion,
  type RefinementState,
} from './btp-refinement.ts';
import { selectAiRoute, type AiRoute, type AiRouteRequest, type Complexity } from './ai-router.ts';
import { QUOTE_CLASSIFICATION_SCHEMA, validateQuoteClassification } from './quote-classification.ts';

export interface RefinementAiPreferences {
  aiMode?: AiRouteRequest['aiMode'];
  routingProfile?: AiRouteRequest['routingProfile'];
  requestedModelId?: string;
  requestId: string;
}

interface RefinementProject {
  id: string;
  title: string;
  description: string;
  organization_id: string;
}

interface RefinementAiDependencies {
  selectRoute?: typeof selectAiRoute;
  resolvePrompt?: typeof resolveAiPrompt;
  executeRequest: (
    context: any,
    request: any,
    validate?: (content: string) => void,
  ) => Promise<any>;
}

const REASONING_OUTPUT_ALLOWANCE: Record<string, number> = {
  none: 0,
  minimal: 250,
  low: 800,
  medium: 1_400,
  high: 2_400,
  xhigh: 3_400,
  max: 4_400,
};

/**
 * The Responses API counts reasoning tokens inside the output allowance.
 * Keep the task-specific answer budget small, add only the reasoning/context
 * headroom the admitted route needs, then retain the route/model/FinOps cap as
 * the final authority.
 */
export function resolveRefinementOutputTokens(
  route: Pick<AiRoute, 'maxOutputTokens' | 'reasoningEffort'>,
  complexity: Complexity,
  state: RefinementState,
): number {
  const taskContentAllowance = 1_000 + complexity * 250;
  const reasoningAllowance = REASONING_OUTPUT_ALLOWANCE[route.reasoningEffort] ?? 800;
  const contextAllowance = Math.min(600, (state.facts.length + state.questions.length) * 40);
  const desired = taskContentAllowance + reasoningAllowance + contextAllowance;
  const admittedCap = Number.isFinite(route.maxOutputTokens) && route.maxOutputTokens > 0
    ? Math.floor(route.maxOutputTokens)
    : desired;
  return Math.max(1, Math.min(admittedCap, desired));
}

export async function generateRefinementQuestions(
  supabase: any,
  project: RefinementProject,
  state: RefinementState,
  userId: string,
  complexity: Complexity,
  preferences: RefinementAiPreferences,
  dependencies: RefinementAiDependencies,
): Promise<{ questions: RefinementQuestion[]; source: 'assistant' | 'rules' }> {
  const previous = state.questions;
  if (previous.length >= 18) return { questions: [], source: 'rules' };

  const route = await (dependencies.selectRoute ?? selectAiRoute)(supabase, userId, {
    taskType: 'quote_review', complexity,
    organizationId: project.organization_id,
    aiMode: preferences.aiMode, routingProfile: preferences.routingProfile,
    requestedModelId: preferences.requestedModelId,
  });
  const template = await (dependencies.resolvePrompt ?? resolveAiPrompt)(
    supabase,
    'quote-review',
    QUESTION_INSTRUCTIONS,
  );
  let normalized: RefinementQuestion[] = [];
  await dependencies.executeRequest({
    supabase, requestId: `${preferences.requestId}:questions`, organizationId: project.organization_id,
    userId, featureKey: 'quote_review', route,
  }, {
    instructions: template.instructions,
    responseFormat: QUESTION_SCHEMA,
    input: JSON.stringify({
      project: { title: project.title, description: project.description },
      answers: state.facts.map(({ key, value, status, scope, source }) => ({
        key, value, status, scope, source,
      })),
      history: previous.map((question) => ({
        id: question.id,
        text: question.text,
        answer: question.answer ?? null,
      })),
    }),
    temperature: 0.2,
    maxOutputTokens: resolveRefinementOutputTokens(route, complexity, state),
    reasoningEffort: route.reasoningEffort,
  }, (content) => {
    const payload = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    if (!Array.isArray(payload.questions)) throw new Error('INVALID_AI_RESPONSE');
    normalized = normalizeQuestions(payload.questions, previous);
  });

  if (normalized.length) return { questions: normalized, source: 'assistant' };
  return {
    questions: fallbackQuestions(project.description || project.title, previous),
    source: 'rules',
  };
}

export async function ensureProjectClassification(
  supabase: any,
  project: RefinementProject,
  userId: string,
  preferences: RefinementAiPreferences,
  dependencies: RefinementAiDependencies,
): Promise<Complexity> {
  const { data: stored, error: readError } = await supabase.from('quote_classifications')
    .select('complexity').eq('project_id', project.id).maybeSingle();
  if (readError) throw readError;
  if ([1, 2, 3].includes(Number(stored?.complexity))) return Number(stored.complexity) as Complexity;

  const route = await (dependencies.selectRoute ?? selectAiRoute)(supabase, userId, {
    taskType: 'classification', complexity: 1,
    organizationId: project.organization_id,
    aiMode: preferences.aiMode, routingProfile: preferences.routingProfile,
    requestedModelId: preferences.requestedModelId,
  });
  const template = await (dependencies.resolvePrompt ?? resolveAiPrompt)(
    supabase,
    'quote-classification',
    CLASSIFICATION_INSTRUCTIONS,
  );
  const gatewayResult = await dependencies.executeRequest({
    supabase, requestId: `${preferences.requestId}:classification`, organizationId: project.organization_id,
    userId, featureKey: 'classification', route,
  }, {
    instructions: template.instructions,
    input: JSON.stringify({ title: project.title, description: project.description }),
    temperature: 0,
    maxOutputTokens: Math.min(route.maxOutputTokens, 3000),
    reasoningEffort: route.reasoningEffort,
    responseFormat: QUOTE_CLASSIFICATION_SCHEMA,
  }, (content) => { validateQuoteClassification(JSON.parse(content)); });
  const classification = validateQuoteClassification(JSON.parse(gatewayResult.content));
  const { error } = await supabase.from('quote_classifications').upsert({
    project_id: project.id,
    organization_id: project.organization_id,
    project_type: classification.projectType,
    trades: classification.trades,
    lots: classification.lots,
    complexity: classification.complexity,
    detected_measurements: classification.detectedMeasurements,
    missing_critical_inputs: classification.missingCriticalInputs,
    recommended_quote_structure: classification.recommendedQuoteStructure,
    vat_context: classification.vatContext,
    confidence: classification.confidence,
    prompt_version: template.version,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'project_id' });
  if (error) throw error;
  return classification.complexity;
}
