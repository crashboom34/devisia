import { CLASSIFICATION_INSTRUCTIONS, QUESTION_INSTRUCTIONS, QUESTION_SCHEMA, resolveAiPrompt } from '../_shared/ai-prompts.ts';
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.58.0';
import {
  applyAnswers, fallbackQuestions,
  normalizeQuestions, type AnswerInput, type RefinementQuestion, type RefinementState,
} from '../_shared/btp-refinement.ts';
import { selectAiRoute, type Complexity } from '../_shared/ai-router.ts';
import { QUOTE_CLASSIFICATION_SCHEMA, validateQuoteClassification } from '../_shared/quote-classification.ts';
import { resolveAiRequestId } from '../_shared/ai-usage.ts';
import { executeAiRequest } from '../_shared/ai-gateway.ts';
import type { AiRouteRequest } from '../_shared/ai-router.ts';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, apikey, x-client-info, Idempotency-Key',
  'Content-Type': 'application/json',
};

interface AiRequestPreferences {
  aiMode?: AiRouteRequest['aiMode'];
  routingProfile?: AiRouteRequest['routingProfile'];
  requestedModelId?: string;
  requestId: string;
}

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers });
}

async function generateQuestions(
  supabase: any, project: { id: string; title: string; description: string; organization_id: string },
  state: RefinementState, userId: string, complexity: Complexity, preferences: AiRequestPreferences,
): Promise<{ questions: RefinementQuestion[]; source: 'assistant' | 'rules' }> {
  const previous = state.questions;
  if (previous.length >= 18) return { questions: [], source: 'rules' };

  try {
    const route = await selectAiRoute(supabase, userId, {
      taskType: 'quote_review', complexity,
      organizationId: project.organization_id,
      aiMode: preferences.aiMode, routingProfile: preferences.routingProfile,
      requestedModelId: preferences.requestedModelId,
    });
    const template = await resolveAiPrompt(supabase, 'quote-review', QUESTION_INSTRUCTIONS);
    let normalized: RefinementQuestion[] = [];
    await executeAiRequest({
      supabase, requestId: `${preferences.requestId}:questions`, organizationId: project.organization_id,
      userId, featureKey: 'quote_review', route,
    }, {
      instructions: template.instructions,
      responseFormat: QUESTION_SCHEMA,
      input: JSON.stringify({ project: { title: project.title, description: project.description }, answers: state.facts, history: previous.map((q) => ({ id: q.id, text: q.text, answer: q.answer ?? null })) }),
      temperature: 0.2, maxOutputTokens: Math.min(route.maxOutputTokens, 1600),
      reasoningEffort: route.reasoningEffort,
    }, (content) => {
      const payload = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ''));
      if (!Array.isArray(payload.questions)) throw new Error('INVALID_AI_RESPONSE');
      normalized = normalizeQuestions(payload.questions, previous);
    });
    return { questions: normalized, source: 'assistant' };
  } catch (error) {
    console.warn('[refine-project] Questions fallback');
  }
  return { questions: fallbackQuestions(project.description || project.title, previous), source: 'rules' };
}

async function ensureClassification(
  supabase: any,
  project: { id: string; title: string; description: string; organization_id: string },
  userId: string,
  preferences: AiRequestPreferences,
): Promise<Complexity> {
  const { data: stored } = await supabase.from('quote_classifications').select('complexity')
    .eq('project_id', project.id).maybeSingle();
  if ([1, 2, 3].includes(Number(stored?.complexity))) return Number(stored.complexity) as Complexity;

  const route = await selectAiRoute(supabase, userId, {
    taskType: 'classification', complexity: 1,
    organizationId: project.organization_id,
    aiMode: preferences.aiMode, routingProfile: preferences.routingProfile,
    requestedModelId: preferences.requestedModelId,
  });
  try {
    const template = await resolveAiPrompt(supabase, 'quote-classification', CLASSIFICATION_INSTRUCTIONS);
    const gatewayResult = await executeAiRequest({
      supabase, requestId: `${preferences.requestId}:classification`, organizationId: project.organization_id,
      userId, featureKey: 'classification', route,
    }, {
      instructions: template.instructions,
      input: JSON.stringify({ title: project.title, description: project.description }),
      temperature: 0, maxOutputTokens: Math.min(route.maxOutputTokens, 3000),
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
  } catch (error) {
    console.warn('[refine-project] Classification fallback');
  }
  return 1;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers });
  if (req.method !== 'POST') return response({ error: 'Method not allowed' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL');
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key) return response({ error: 'Configuration indisponible' }, 503);
    const bearer = req.headers.get('Authorization');
    if (!bearer?.startsWith('Bearer ')) return response({ error: 'Authentification requise' }, 401);
    const supabase = createClient(url, key);
    const { data: { user }, error: authError } = await supabase.auth.getUser(bearer.slice(7));
    if (authError || !user) return response({ error: 'Authentification requise' }, 401);

    const body = await req.json();
    const projectId = typeof body.projectId === 'string' ? body.projectId : '';
    if (!/^[0-9a-f-]{36}$/i.test(projectId)) return response({ error: 'Projet invalide' }, 400);
    const { data: project, error: projectError } = await supabase.from('projects').select('id, title, description, user_id, organization_id')
      .eq('id', projectId).maybeSingle();
    if (projectError) throw projectError;
    if (!project) return response({ error: 'Projet introuvable' }, 404);
    const { data: membership } = await supabase.from('organization_members').select('role')
      .eq('organization_id', project.organization_id).eq('user_id', user.id).maybeSingle();
    if (!membership) return response({ error: 'Projet introuvable' }, 404);
    let requestId: string;
    try {
      requestId = resolveAiRequestId(body.requestId || req.headers.get('Idempotency-Key'));
    } catch {
      return response({ error: 'Identifiant de requête IA invalide.' }, 400);
    }
    const preferences: AiRequestPreferences = {
      aiMode: body.aiMode,
      routingProfile: body.routingProfile,
      requestedModelId: body.requestedModelId,
      requestId,
    };
    const complexity = await ensureClassification(supabase, project, user.id, preferences);

    const { data: stored, error: readError } = await supabase.from('project_refinements').select('*')
      .eq('project_id', project.id).eq('user_id', user.id).maybeSingle();
    if (readError) throw readError;
    if (body.expectedVersion !== undefined && body.expectedVersion !== (stored?.version ?? 0)) {
      return response({ error: 'Le dossier a changé. Actualisez-le avant de répondre.' }, 409);
    }
    let state: RefinementState = stored ?? {
      project_id: project.id, version: 0, status: 'DISCOVERY',
      facts: [{ key: 'project.description', value: project.description || '', status: 'KNOWN', scope: 'BASE', source: 'brief', revision: 0 }],
      questions: [],
    };
    if (stored && state.facts.find((fact) => fact.key === 'project.description')?.value !== project.description) {
      state.facts = [...state.facts.filter((fact) => fact.key !== 'project.description'),
        { key: 'project.description', value: project.description || '', status: 'KNOWN', scope: 'BASE', source: 'brief', revision: state.version + 1 }];
    }
    if (body.answers !== undefined) {
      if (!stored) return response({ error: 'Démarrez l’analyse avant de répondre.' }, 400);
      state = applyAnswers(state, body.answers as AnswerInput[]);
    }
    const open = state.questions.filter((q) => q.status === 'OPEN');
    let source: 'assistant' | 'rules' | 'existing' = 'existing';
    if (!open.length) {
      const generated = await generateQuestions(supabase, project, state, user.id, complexity, preferences);
      state.questions = [...state.questions, ...generated.questions];
      source = generated.source;
    }

    const { data: saved, error: saveError } = await supabase.rpc('save_project_refinement', {
      p_project_id: project.id, p_user_id: user.id, p_expected_version: stored?.version ?? 0,
      p_status: state.status === 'DISCOVERY' ? 'REFINEMENT' : state.status,
      p_facts: state.facts, p_questions: state.questions,
    });
    if (saveError) {
      if (saveError.message.includes('REFINEMENT_CONFLICT')) return response({ error: 'Le dossier a changé. Actualisez-le.' }, 409);
      throw saveError;
    }
    return response({ refinement: saved, questionSource: source, complexity });
  } catch (error) {
    if (error instanceof Error && /Question inconnue|Réponse vide|Répondez à/.test(error.message)) {
      return response({ error: error.message }, 400);
    }
    console.error('[refine-project] Analyse interrompue');
    return response({ error: 'Analyse momentanément indisponible.' }, 500);
  }
});
