import { createClient } from 'npm:@supabase/supabase-js@2.58.0';
import { plansTargetAllowed } from '../_shared/plans-target.ts';
import { executeAiRequest } from '../_shared/ai-gateway.ts';
import { selectAiRoute } from '../_shared/ai-router.ts';
import { AiProviderError } from '../_shared/ai-provider.ts';
import { estimateAiRequest } from '../_shared/ai-budget.ts';
import {
  PLAN_REMOTE_CONSENT_VERSION,
  planDocumentAdmission,
  readPlanRemoteConsent,
} from '../_shared/plan-document-ai.ts';
import {
  admitPlanDocumentPilot,
  assertPlanDocumentPilotScope,
} from '../_shared/plan-document-pilot.ts';
import {
  PLAN_FEATURE,
  PLAN_REVIEW_VERSION,
  planExcerpts,
  planReviewRequest,
  planReviewRoute,
  readPlanReview,
} from '../_shared/plan-page-review.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'authorization, apikey, x-client-info, content-type',
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json',
};
const reply = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: cors });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function readSelection(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) throw new Error('Corps absent');
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 32_768) {
      await reader.cancel();
      throw new Error('Sélection trop volumineuse');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const body = JSON.parse(new TextDecoder().decode(bytes));
  if (
    !body ||
    Object.keys(body).some((k) =>
      ![
        'projectId',
        'versionId',
        'page',
        'excerpts',
        'action',
        'consent',
      ].includes(k)
    ) ||
    !uuid.test(body.projectId) || !uuid.test(body.versionId) ||
    !Number.isInteger(body.page) || body.page < 1 ||
    !['preview', 'analyze'].includes(body.action)
  ) {
    throw new Error('Sélection de page invalide');
  }
  const consent = body.action === 'analyze'
    ? readPlanRemoteConsent(body.consent)
    : undefined;
  if (body.action === 'preview' && body.consent !== undefined) {
    throw new Error('Consentement prématuré');
  }
  return {
    projectId: body.projectId as string,
    versionId: body.versionId as string,
    page: body.page as number,
    excerpts: planExcerpts(body.excerpts),
    action: body.action as 'preview' | 'analyze',
    consent,
  };
}

export async function analyzePlanPage(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') {
    return reply({ error: 'Méthode indisponible.' }, 405);
  }
  if (Deno.env.get('DEVIZIA_PLAN_AI_ENABLED') !== 'true') {
    return reply({ error: 'Analyse IA des plans désactivée.' }, 403);
  }
  const authorization = req.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) {
    return reply({ error: 'Authentification requise.' }, 401);
  }
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const host = new URL(url).hostname;
    const ref = host.endsWith('.supabase.co')
      ? host.slice(0, -'.supabase.co'.length)
      : host;
    if (!plansTargetAllowed(ref, (key) => Deno.env.get(key))) {
      return reply({ error: 'Cible de qualification refusée.' }, 403);
    }
    const scoped = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authorization } },
    });
    const { data: { user }, error: authError } = await scoped.auth.getUser(
      authorization.slice(7),
    );
    if (authError || !user) {
      return reply({ error: 'Authentification requise.' }, 401);
    }
    let input;
    try {
      input = await readSelection(req);
    } catch {
      return reply({ error: 'Sélection de texte ou de page invalide.' }, 400);
    }
    const { projectId, versionId, page, excerpts, action, consent } = input;
    const { data: cap, error: capError } = await scoped.rpc(
      'get_plan_measurement_capability',
      { p_project_id: projectId },
    );
    if (capError || cap?.enabled !== true || cap.document_ai !== true) {
      return reply({ error: 'Accès aux plans indisponible.' }, 403);
    }
    const { data: version, error: readError } = await scoped.from(
      'plan_document_versions',
    )
      .select('id,organization_id,page_count').eq('id', versionId).eq(
        'project_id',
        projectId,
      )
      .eq('validation_status', 'validated').is('deleted_at', null)
      .maybeSingle();
    if (readError || !version || page > version.page_count) {
      return reply({ error: 'Page indisponible.' }, 404);
    }
    try {
      assertPlanDocumentPilotScope(
        version.organization_id,
        (key) => Deno.env.get(key),
      );
    } catch {
      return reply({ error: 'Pilote documentaire fermé pour cette entreprise.' }, 403);
    }

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    let route;
    try {
      route = planReviewRoute(
        await selectAiRoute(admin, user.id, {
          taskType: PLAN_FEATURE,
          complexity: 1,
          organizationId: version.organization_id,
        }),
      );
    } catch {
      return reply({
        error:
          'Analyse documentaire indisponible pour cet abonnement ou ce modèle.',
      }, 403);
    }
    const { data: entitlement, error: configError } = await admin.from(
      'feature_entitlements',
    ).select('limits')
      .eq('tier_id', route.tierId).eq('feature_key', PLAN_FEATURE).eq(
        'enabled',
        true,
      ).single();
    if (configError || !entitlement) {
      return reply({ error: 'Analyse documentaire désactivée.' }, 403);
    }
    const entitlementCost = Number(
      entitlement.limits?.max_cost_usd_micros,
    );
    if (!Number.isSafeInteger(entitlementCost) || entitlementCost < 1) {
      return reply({ error: 'Plafond documentaire indisponible.' }, 403);
    }
    let pilot;
    try {
      pilot = admitPlanDocumentPilot({
        organizationId: version.organization_id,
        usage: PLAN_FEATURE,
        route,
        pageLimit: entitlement.limits?.max_pages_per_project_month,
      }, (key) => Deno.env.get(key));
    } catch {
      return reply({ error: 'Pilote documentaire fermé pour cette entreprise.' }, 403);
    }
    const constrainedRoute = {
      ...route,
      maxCostUsdMicros: Math.min(route.maxCostUsdMicros!, entitlementCost),
    };
    const providerRequest = planReviewRequest(excerpts, constrainedRoute);
    const outputCap = entitlement.limits?.max_output_tokens;
    if (!Number.isSafeInteger(outputCap) || providerRequest.maxOutputTokens > outputCap) {
      return reply({ error: 'Plafond de sortie documentaire insuffisant.' }, 403);
    }
    let admission;
    try {
      const estimate = estimateAiRequest(
        constrainedRoute.models[0],
        JSON.stringify(providerRequest),
        providerRequest.maxOutputTokens,
      );
      admission = planDocumentAdmission({
        costCeilingUsdMicros: constrainedRoute.maxCostUsdMicros,
        estimatedCostUsdMicros: estimate.estimatedCostUsdMicros,
        transmission: 'selected_excerpts',
      });
    } catch {
      return reply({ error: 'Coût documentaire non qualifié.' }, 403);
    }
    if (action === 'preview') return reply({ admission });
    const fingerprint = Array.from(
      new Uint8Array(
        await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(
            JSON.stringify([
              PLAN_REVIEW_VERSION,
              constrainedRoute.models[0].model_id,
              PLAN_REMOTE_CONSENT_VERSION,
              excerpts,
            ]),
          ),
        ),
      ),
      (n) => n.toString(16).padStart(2, '0'),
    ).join('');
    const { data: claim, error: claimError } = await admin.rpc(
      'claim_plan_page_review',
      {
        p_project: projectId,
        p_version: versionId,
        p_actor: user.id,
        p_page: page,
        p_fingerprint: fingerprint,
        p_limit: pilot.pageLimit,
      },
    );
    if (claimError?.message.includes('PLAN_PAGE_LIMIT')) {
      return reply({ error: 'Quota documentaire de ce projet atteint.' }, 429);
    }
    if (claimError || !claim?.id) throw new Error('Claim');
    if (claim.result) {
      return reply({ ...claim.result, cached: true, admission });
    }
    const result = await executeAiRequest(
      {
        supabase: admin,
        requestId: claim.id,
        organizationId: version.organization_id,
        userId: user.id,
        featureKey: PLAN_FEATURE,
        route: constrainedRoute,
      },
      providerRequest,
      (content) => {
        readPlanReview(content, excerpts.length);
      },
    );
    const review = readPlanReview(result.content, excerpts.length);
    const storedReview = {
      ...review,
      source: {
        organizationId: version.organization_id,
        projectId,
        versionId,
        page,
        modelId: constrainedRoute.models[0].model_id,
        promptVersion: PLAN_REVIEW_VERSION,
        reviewVersion: PLAN_REVIEW_VERSION,
      },
      processing: {
        ...admission,
        consentVersion: consent!.version,
        actualCostUsdMicros: result.costUsdMicros,
      },
    };
    const { data: saved, error: storeError } = await admin.rpc(
      'finish_plan_page_review',
      {
        p_id: claim.id,
        p_result: storedReview,
      },
    );
    if (storeError || saved !== true) throw new Error('Persistence');
    return reply({ ...storedReview, cached: false, admission });
  } catch (error) {
    if (error instanceof AiProviderError) {
      if (error.status === 409) {
        return reply({
          error:
            'Cette analyse a déjà été réservée. Rechargez la page pour consulter son résultat.',
        }, 409);
      }
      if (error.status === 429 || error.code === 'request_budget_exceeded') {
        return reply({
          error: 'Le budget ou le quota IA ne permet pas cette analyse.',
        }, 429);
      }
    }
    return reply({
      error: 'Analyse indisponible. Les métrés manuels restent accessibles.',
    }, 503);
  }
}
