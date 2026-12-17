import { createClient } from 'npm:@supabase/supabase-js@2.58.0';
import { plansTargetAllowed } from '../_shared/plans-target.ts';
import { executeAiRequest } from '../_shared/ai-gateway.ts';
import { selectAiRoute } from '../_shared/ai-router.ts';
import { AiProviderError } from '../_shared/ai-provider.ts';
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
  FILE_LIMIT,
  INPUT_LIMIT,
  inspectVisual,
  planVisualRoute,
  prepareVisualRequest,
  readVisualReview,
  VISUAL_REVISION,
  visualEstimate,
  type VisualFormat,
  visualFormats,
} from '../_shared/plan-visual-review.ts';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'authorization, apikey, x-client-info, content-type',
  'Cache-Control': 'no-store',
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers });
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
async function digest(bytes: Uint8Array<ArrayBuffer>) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
}
export async function analyzePlanVisual(req: Request) {
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  if (req.method !== 'POST') return reply({ error: 'Méthode refusée.' }, 405);
  const url = Deno.env.get('SUPABASE_URL') || '';
  try {
    const host = new URL(url).hostname;
    const ref = host.endsWith('.supabase.co') ? host.slice(0, -12) : host;
    if (
      Deno.env.get('DEVIZIA_PLAN_VISION_ENABLED') !== 'true' ||
      Deno.env.get('PLAN_MEASUREMENTS_BACKEND_ENABLED') !== 'true' ||
      !plansTargetAllowed(ref, (key) => Deno.env.get(key))
    ) return reply({ error: 'Lecture visuelle désactivée.' }, 403);
    const auth = req.headers.get('authorization') || '';
    if (!/^Bearer \S+$/.test(auth)) {
      return reply({ error: 'Session requise.' }, 401);
    }
    const scoped = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: auth } },
    });
    const { data: { user }, error: authError } = await scoped.auth.getUser(
      auth.slice(7),
    );
    if (authError || !user) return reply({ error: 'Session invalide.' }, 401);
    const reader = req.body?.getReader();
    if (!reader) return reply({ error: 'Sélection requise.' }, 400);
    const bytes: number[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (bytes.length + value.length > 512) {
        await reader.cancel();
        return reply({ error: 'Sélection trop volumineuse.' }, 413);
      }
      bytes.push(...value);
    }
    let body;
    try {
      body = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes)));
    } catch {
      return reply({ error: 'Sélection invalide.' }, 400);
    }
    if (
      !uuid.test(body?.projectId) || !uuid.test(body?.versionId) ||
      body?.page !== 1 || !['preview', 'analyze'].includes(body?.action) ||
      Object.keys(body).some((k) =>
        !['projectId', 'versionId', 'page', 'action', 'consent'].includes(k)
      )
    ) {
      return reply({ error: 'Sélection invalide.' }, 400);
    }
    let consent;
    try {
      consent = body.action === 'analyze'
        ? readPlanRemoteConsent(body.consent)
        : undefined;
      if (body.action === 'preview' && body.consent !== undefined) {
        throw new Error('Consentement prématuré');
      }
    } catch {
      return reply({ error: 'Consentement distant absent ou périmé.' }, 400);
    }
    const { data: cap, error: capError } = await scoped.rpc(
      'get_plan_measurement_capability',
      { p_project_id: body.projectId },
    );
    if (capError || cap?.enabled !== true || cap.document_ai !== true) {
      return reply({ error: 'Accès refusé.' }, 403);
    }
    const { data: v, error: readError } = await scoped.from(
      'plan_document_versions',
    ).select(
      'id,organization_id,page_count,file_size_bytes,storage_path,sha256_hex,plan_documents!inner(media_type)',
    ).eq('id', body.versionId).eq('project_id', body.projectId).eq(
      'validation_status',
      'validated',
    ).is('deleted_at', null).maybeSingle();
    if (readError || !v) {
      return reply({ error: 'Document validé indisponible.' }, 404);
    }
    const doc = Array.isArray(v.plan_documents)
      ? v.plan_documents[0]
      : v.plan_documents;
    const mime = doc?.media_type as VisualFormat;
    if (
      v.page_count !== 1 || !visualFormats.includes(mime) ||
      v.file_size_bytes > FILE_LIMIT || !/^[a-f0-9]{64}$/.test(v.sha256_hex)
    ) {
      return reply({
        error: 'Choisissez un document validé d’une page de 2 Mo maximum.',
      }, 422);
    }
    try {
      assertPlanDocumentPilotScope(
        v.organization_id,
        (key) => Deno.env.get(key),
      );
    } catch {
      return reply({ error: 'Pilote documentaire fermé pour cette entreprise.' }, 403);
    }
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    let route;
    try {
      route = planVisualRoute(
        await selectAiRoute(admin, user.id, {
          taskType: 'plan_analysis',
          complexity: 1,
          organizationId: v.organization_id,
        }),
      );
    } catch {
      return reply({
        error: 'Modèle documentaire indisponible pour cet abonnement.',
      }, 403);
    }
    const model = route.models[0];
    const capabilityKey = mime === 'application/pdf'
      ? 'plan_visual_pdf'
      : 'plan_visual_image';
    const { data: right, error: rightError } = await admin.from(
      'feature_entitlements',
    ).select('limits').eq('tier_id', route.tierId).eq(
      'feature_key',
      capabilityKey,
    ).eq('enabled', true).maybeSingle();
    if (rightError || !right || !model.supports_vision) {
      return reply({
        error: 'Lecture de ce format non activée pour cet abonnement.',
      }, 403);
    }
    const maxCost = right.limits?.max_cost_usd_micros;
    if (!Number.isSafeInteger(maxCost) || maxCost <= 0) {
      return reply({ error: 'Plafond documentaire indisponible.' }, 403);
    }
    const constrainedRoute = {
      ...route,
      maxCostUsdMicros: Math.min(route.maxCostUsdMicros!, maxCost),
    };
    let prepared;
    let pilot;
    try {
      prepared = prepareVisualRequest(constrainedRoute);
      const limits = right.limits;
      if (!Number.isSafeInteger(limits.max_input_tokens) || limits.max_input_tokens < INPUT_LIMIT ||
          !Number.isSafeInteger(limits.max_output_tokens) || limits.max_output_tokens < prepared.request.maxOutputTokens ||
          !Number.isSafeInteger(limits.max_file_bytes) || v.file_size_bytes > limits.max_file_bytes ||
          !Number.isSafeInteger(limits.max_pages_per_request) || limits.max_pages_per_request < 1) {
        return reply({ error: 'Le droit de lecture visuelle ne couvre pas ce format ou ce budget de jetons.' }, 403);
      }
      pilot = admitPlanDocumentPilot({
        organizationId: v.organization_id,
        usage: 'plan_analysis',
        route: prepared.route,
        pageLimit: right.limits?.max_pages_per_project_month,
      }, (key) => Deno.env.get(key));
    } catch {
      return reply({ error: 'Pilote documentaire fermé pour cette entreprise.' }, 403);
    }
    const maxOutputTokens = prepared.request.maxOutputTokens;
    let admission;
    try {
      admission = planDocumentAdmission({
        costCeilingUsdMicros: constrainedRoute.maxCostUsdMicros,
        estimatedCostUsdMicros: visualEstimate(
          model,
          '',
          maxOutputTokens,
        ).estimatedCostUsdMicros,
        transmission: 'validated_single_page',
      });
    } catch {
      return reply({ error: 'Coût visuel non qualifié.' }, 403);
    }
    if (body.action === 'preview') return reply({ admission });
    const fingerprint = await digest(
      new TextEncoder().encode(
        [
          VISUAL_REVISION,
          model.model_id,
          v.sha256_hex,
          mime,
          PLAN_REMOTE_CONSENT_VERSION,
        ].join('|'),
      ),
    );
    const { data: claim, error: claimError } = await admin.rpc(
      'claim_plan_page_review',
      {
        p_project: body.projectId,
        p_version: v.id,
        p_actor: user.id,
        p_page: 1,
        p_fingerprint: fingerprint,
        p_limit: pilot.pageLimit,
      },
    );
    if (claimError || !claim?.id) {
      return reply(
        { error: 'Quota documentaire atteint ou indisponible.' },
        429,
      );
    }
    if (claim.result) {
      return reply({ ...claim.result, cached: true, admission });
    }
    const { data: file, error: fileError } = await admin.storage.from(
      'project-plans',
    ).download(v.storage_path);
    if (fileError || !file || file.size !== Number(v.file_size_bytes)) {
      return reply({ error: 'Fichier indisponible.' }, 422);
    }
    const content = new Uint8Array(await file.arrayBuffer());
    if (await digest(content) !== v.sha256_hex) {
      return reply({ error: 'Version du fichier incorrecte.' }, 422);
    }
    let review: (ReturnType<typeof readVisualReview> & {
      source: {
        organizationId: string;
        projectId: string;
        versionId: string;
        page: number;
        documentSha256: string;
        modelId: string;
        promptVersion: string;
        reviewVersion: string;
      };
      processing: typeof admission & {
        consentVersion: string;
        actualCostUsdMicros?: number;
      };
    }) | null = null;
    let attached = false;
    const ledger = {
      async rpc(name: string, params: Record<string, unknown>) {
        if (name !== 'finalize_ai_usage' || params.p_status !== 'success') {
          return await admin.rpc(name, params);
        }
        const actualCost = Number(params.p_actual_cost_usd_micros);
        if (
          !review || !Number.isSafeInteger(actualCost) || actualCost < 0
        ) {
          return {
            data: null,
            error: new Error('Coût visuel réel non qualifié.'),
          };
        }
        review.processing.actualCostUsdMicros = actualCost;
        const payload = {
          p_claim: claim.id,
          p_review: review,
          p_receipt: params,
        };
        let saved = await admin.rpc('settle_plan_visual_review', payload);
        // Replay only the idempotent database transaction if its response was lost.
        if (saved.error && (!saved.status || saved.status >= 500)) {
          saved = await admin.rpc('settle_plan_visual_review', payload);
        }
        attached = saved.data === true && !saved.error;
        return saved;
      },
    };
    await executeAiRequest(
      {
        supabase: ledger,
        requestId: claim.id,
        organizationId: v.organization_id,
        userId: user.id,
        featureKey: 'plan_analysis',
        route: prepared.route,
      },
      prepared.request,
      (text) => {
        review = {
          ...readVisualReview(text),
          source: {
            organizationId: v.organization_id,
            projectId: body.projectId,
            versionId: v.id,
            page: 1,
            documentSha256: v.sha256_hex,
            modelId: model.model_id,
            promptVersion: VISUAL_REVISION,
            reviewVersion: VISUAL_REVISION,
          },
          processing: {
            ...admission,
            consentVersion: consent!.version,
          },
        };
      },
      (m, r) =>
        inspectVisual(m, r, content, mime),
      visualEstimate,
    );
    if (!attached || !review) {
      return reply({
        error: 'Le résultat n’a pas pu être rattaché à cette version.',
      }, 409);
    }
    return reply(Object.assign({ cached: false, admission }, review));
  } catch (e) {
    if (e instanceof AiProviderError) {
      return reply(
        { error: 'Lecture visuelle indisponible.', code: e.code },
        e.status && e.status >= 400 && e.status < 600 ? e.status : 503,
      );
    }
    return reply({ error: 'Lecture visuelle indisponible.' }, 503);
  }
}
