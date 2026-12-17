import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.58.0';
import { fallbackQuestions, reviseAnswers, type AnswerInput, type RefinementState } from '../_shared/btp-refinement.ts';
import { resolveAiRequestId } from '../_shared/ai-usage.ts';
import { executeAiRequest } from '../_shared/ai-gateway.ts';
import {
  ensureProjectClassification,
  generateRefinementQuestions,
  type RefinementAiPreferences,
} from '../_shared/refinement-ai.ts';
import { toSafeRefinementError } from '../_shared/refinement-error.ts';
import { persistSubmittedRefinementAnswers } from '../_shared/refinement-persistence.ts';
import {
  listProjectKnowledgeAnswers,
  mergeProjectKnowledge,
  type ProjectKnowledgeAnswerProvenance,
} from '../_shared/project-knowledge-refinement.ts';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, apikey, x-client-info, Idempotency-Key',
  'Access-Control-Expose-Headers': 'X-Correlation-Id',
  'Content-Type': 'application/json',
};

function response(body: unknown, status = 200, correlationId?: string) {
  return new Response(JSON.stringify(body), {
    status,
    headers: correlationId ? { ...headers, 'X-Correlation-Id': correlationId } : headers,
  });
}

function withoutSubmittedKnowledge(raw: unknown, answers: unknown): unknown {
  if (!Array.isArray(raw) || !Array.isArray(answers)) return raw;
  const explicit = new Set(answers.flatMap((item) =>
    item && typeof item === 'object' && typeof (item as Record<string, unknown>).id === 'string'
      ? [(item as Record<string, string>).id]
      : []
  ));
  return raw.filter((item) =>
    !item || typeof item !== 'object' ||
    !explicit.has(String((item as Record<string, unknown>).answer_key ?? ''))
  );
}

Deno.serve(async (req) => {
  const startTime = Date.now();
  let correlationId: string = crypto.randomUUID();
  let supabase: any = null;
  let userId: string | null = null;
  let projectId: string | null = null;
  let organizationId: string | null = null;
  let answersPersisted = false;
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers });
  if (req.method !== 'POST') return response({ error: 'Method not allowed' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL');
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key) return response({ error: 'Configuration indisponible' }, 503);
    const bearer = req.headers.get('Authorization');
    if (!bearer?.startsWith('Bearer ')) return response({ error: 'Authentification requise' }, 401);
    supabase = createClient(url, key);
    const { data: { user }, error: authError } = await supabase.auth.getUser(bearer.slice(7));
    if (authError || !user) return response({ error: 'Authentification requise' }, 401);
    userId = user.id;

    const body = await req.json();
    projectId = typeof body.projectId === 'string' ? body.projectId : '';
    if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) return response({ error: 'Projet invalide' }, 400);
    const { data: project, error: projectError } = await supabase.from('projects').select('id, title, description, user_id, organization_id')
      .eq('id', projectId).maybeSingle();
    if (projectError) throw projectError;
    if (!project) return response({ error: 'Projet introuvable' }, 404);
    organizationId = project.organization_id;
    const { data: membership } = await supabase.from('organization_members').select('role')
      .eq('organization_id', project.organization_id).eq('user_id', user.id).maybeSingle();
    if (!membership) return response({ error: 'Projet introuvable' }, 404);
    let knowledgeRead: { status: 'available' | 'unavailable'; rows: unknown } = {
      status: 'unavailable', rows: [],
    };
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    let syncAccess = false;
    if (anonKey) {
      const scoped = createClient(url, anonKey, {
        global: { headers: { Authorization: bearer } },
      });
      if (body.syncPlanKnowledge === true) {
        const { data, error } = await scoped.rpc('get_organization_feature_access', {
          p_project_id: project.id, p_feature_key: 'plans_refinement',
        });
        if (error || data !== true) return response({ error: 'Reprise des plans indisponible.' }, 403);
        syncAccess = true;
      }
      knowledgeRead = await listProjectKnowledgeAnswers(scoped, project.id);
    }
    if (body.syncPlanKnowledge !== undefined && (
      body.syncPlanKnowledge !== true || body.answers !== undefined || body.corrections !== undefined ||
      !Number.isInteger(body.expectedVersion)
    )) return response({ error: 'Demande de reprise invalide.' }, 400);
    if (body.syncPlanKnowledge === true && (!syncAccess || knowledgeRead.status !== 'available')) {
      return response({ error: 'Reprise des plans indisponible.' }, 403);
    }
    const authoritativeKnowledge = knowledgeRead.status === 'available' ? knowledgeRead.rows : null;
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
    if (body.syncPlanKnowledge === true) {
      if (!state.questions.length) state.questions = fallbackQuestions(project.description || '', state.questions);
      const merged = mergeProjectKnowledge(state, authoritativeKnowledge);
      const { data: saved, error: saveError } = await supabase.rpc('save_project_refinement', {
        p_project_id: project.id, p_user_id: user.id, p_expected_version: stored?.version ?? 0,
        p_status: merged.state.status === 'DISCOVERY' ? 'REFINEMENT' : merged.state.status,
        p_facts: merged.state.facts, p_questions: merged.state.questions,
      });
      if (saveError) {
        if (saveError.message.includes('REFINEMENT_CONFLICT')) return response({ error: 'Le dossier a changé. Actualisez-le.' }, 409);
        throw saveError;
      }
      return response({
        refinement: saved, questionSource: 'rules',
        knowledge: { status: knowledgeRead.status, applied: merged.applied, ignored: merged.ignored },
      });
    }
    if (body.corrections !== undefined) {
      if (!Number.isInteger(body.expectedVersion) || body.answers !== undefined) {
        return response({ error: 'Correction invalide. Actualisez le dossier.' }, 400);
      }
      if (!stored) return response({ error: 'Démarrez l’analyse avant de corriger une réponse.' }, 400);
      state = reviseAnswers(state, body.corrections as AnswerInput[]);
      const correctedVersion = state.version;
      const knowledgeMerge = mergeProjectKnowledge(
        { ...state, version: stored.version },
        authoritativeKnowledge,
      );
      state = { ...knowledgeMerge.state, version: correctedVersion };
      const { data: saved, error: saveError } = await supabase.rpc('save_project_refinement', {
        p_project_id: project.id, p_user_id: user.id, p_expected_version: stored.version,
        p_status: state.status,
        p_facts: state.facts, p_questions: state.questions,
      });
      if (saveError) {
        if (saveError.message.includes('REFINEMENT_CONFLICT')) return response({ error: 'Le dossier a changé. Actualisez-le.' }, 409);
        throw saveError;
      }
      return response({
        refinement: saved,
        questionSource: 'existing',
        knowledge: {
          status: knowledgeRead.status,
          applied: knowledgeMerge.applied,
          ignored: knowledgeMerge.ignored,
        },
      });
    }
    const firstKnowledgeMerge = mergeProjectKnowledge(
      state,
      withoutSubmittedKnowledge(authoritativeKnowledge, body.answers),
    );
    state = firstKnowledgeMerge.state;
    let expectedSaveVersion = stored?.version ?? 0;
    if (body.answers !== undefined) {
      if (!stored) return response({ error: 'Démarrez l’analyse avant de répondre.' }, 400);
      state = await persistSubmittedRefinementAnswers(supabase, {
        projectId: project.id,
        userId: user.id,
        expectedVersion: stored.version,
        state,
        answers: body.answers as AnswerInput[],
      });
      answersPersisted = true;
      expectedSaveVersion = state.version;
      if (state.questions.some((question) => question.status === 'OPEN')) {
        return response({
          refinement: state,
          questionSource: 'existing',
          answersPersisted: true,
          knowledge: {
            status: knowledgeRead.status,
            applied: firstKnowledgeMerge.applied,
            ignored: firstKnowledgeMerge.ignored,
          },
        });
      }
    }
    const knowledgeApplied = new Map<string, ProjectKnowledgeAnswerProvenance>(
      firstKnowledgeMerge.applied.map((item) => [item.answerKey, item]),
    );
    let requestId: string;
    try {
      requestId = resolveAiRequestId(body.requestId || req.headers.get('Idempotency-Key'));
      correlationId = requestId;
    } catch {
      return response({ error: 'Identifiant de requête IA invalide.' }, 400);
    }
    const preferences: RefinementAiPreferences = {
      aiMode: body.aiMode,
      routingProfile: body.routingProfile,
      requestedModelId: body.requestedModelId,
      requestId,
    };
    const complexity = await ensureProjectClassification(
      supabase,
      project,
      user.id,
      preferences,
      { executeRequest: executeAiRequest },
    );

    const open = state.questions.filter((q) => q.status === 'OPEN');
    let source: 'assistant' | 'rules' | 'existing' = 'existing';
    if (!open.length) {
      const generated = await generateRefinementQuestions(
        supabase,
        project,
        state,
        user.id,
        complexity,
        preferences,
        { executeRequest: executeAiRequest },
      );
      state.questions = [...state.questions, ...generated.questions];
      source = generated.source;
    }
    const finalKnowledgeMerge = mergeProjectKnowledge(state, authoritativeKnowledge);
    state = finalKnowledgeMerge.state;
    for (const item of finalKnowledgeMerge.applied) knowledgeApplied.set(item.answerKey, item);

    const { data: saved, error: saveError } = await supabase.rpc('save_project_refinement', {
      p_project_id: project.id, p_user_id: user.id, p_expected_version: expectedSaveVersion,
      p_status: state.status === 'DISCOVERY' ? 'REFINEMENT' : state.status,
      p_facts: state.facts, p_questions: state.questions,
    });
    if (saveError) {
      if (saveError.message.includes('REFINEMENT_CONFLICT')) return response({ error: 'Le dossier a changé. Actualisez-le.' }, 409);
      throw saveError;
    }
    return response({
      refinement: saved,
      questionSource: source,
      complexity,
      answersPersisted,
      knowledge: {
        status: knowledgeRead.status,
        applied: [...knowledgeApplied.values()],
        ignored: firstKnowledgeMerge.ignored,
      },
    });
  } catch (error) {
    const safe = toSafeRefinementError(error);
    const rawCode = typeof error === 'object' && error && 'code' in error ? String(error.code || '') : '';
    const internalCode = /^[a-z0-9_]{1,64}$/i.test(rawCode) ? rawCode : 'unknown';
    const errorType = error instanceof Error && /^[a-z0-9_]+$/i.test(error.name) ? error.name : 'unknown';
    console.error(`[refine-project] ${correlationId} ${safe.publicCode} ${errorType}/${internalCode}: analysis interrupted`);
    if (supabase && userId) {
      const { error: logError }: { error: unknown } = await supabase.from('api_usage_logs').insert({
        user_id: userId,
        project_id: projectId,
        organization_id: organizationId,
        provider: 'ai-gateway',
        model_used: 'unknown',
        endpoint: 'refine-project',
        tokens_input: 0,
        tokens_output: 0,
        cost: 0,
        duration_ms: Date.now() - startTime,
        status: 'error',
        error_message: `AIREF:${correlationId}|${safe.publicCode}|analysis interrupted`,
        task_type: 'quote_review',
        fallback_used: false,
        prompt_version: 'unresolved',
      });
      if (logError) console.error(`[refine-project] ${correlationId} diagnostic log failed`);
    }
    return response({
      error: safe.publicMessage,
      code: safe.publicCode,
      correlationId,
      answersPersisted,
    }, safe.status, correlationId);
  }
});
