import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.58.0';
import { applyAnswers, reviseAnswers, type AnswerInput, type RefinementState } from '../_shared/btp-refinement.ts';
import { resolveAiRequestId } from '../_shared/ai-usage.ts';
import { executeAiRequest } from '../_shared/ai-gateway.ts';
import {
  ensureProjectClassification,
  generateRefinementQuestions,
  type RefinementAiPreferences,
} from '../_shared/refinement-ai.ts';
import { toSafeRefinementError } from '../_shared/refinement-error.ts';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, apikey, x-client-info, Idempotency-Key',
  'Content-Type': 'application/json',
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers });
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
    if (body.corrections !== undefined) {
      if (!Number.isInteger(body.expectedVersion) || body.answers !== undefined) {
        return response({ error: 'Correction invalide. Actualisez le dossier.' }, 400);
      }
      if (!stored) return response({ error: 'Démarrez l’analyse avant de corriger une réponse.' }, 400);
      state = reviseAnswers(state, body.corrections as AnswerInput[]);
      const { data: saved, error: saveError } = await supabase.rpc('save_project_refinement', {
        p_project_id: project.id, p_user_id: user.id, p_expected_version: stored.version,
        p_status: state.status,
        p_facts: state.facts, p_questions: state.questions,
      });
      if (saveError) {
        if (saveError.message.includes('REFINEMENT_CONFLICT')) return response({ error: 'Le dossier a changé. Actualisez-le.' }, 409);
        throw saveError;
      }
      return response({ refinement: saved, questionSource: 'existing' });
    }
    let requestId: string;
    try {
      requestId = resolveAiRequestId(body.requestId || req.headers.get('Idempotency-Key'));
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

    if (body.answers !== undefined) {
      if (!stored) return response({ error: 'Démarrez l’analyse avant de répondre.' }, 400);
      state = applyAnswers(state, body.answers as AnswerInput[]);
    }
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
    const safe = toSafeRefinementError(error);
    console.error('[refine-project] Analyse interrompue');
    return response({ error: safe.publicMessage, code: safe.publicCode }, safe.status);
  }
});
