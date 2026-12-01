import { createClient } from 'npm:@supabase/supabase-js@2.58.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey, Idempotency-Key',
};

class PublicRegenerationError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
  }
}

function finiteAmount(value: unknown): number {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

function generationFailure(status: number, code?: string): PublicRegenerationError {
  if (status === 409 || code === 'duplicate_request')
    return new PublicRegenerationError('Cette régénération est déjà en cours ou terminée.', 409, 'duplicate_request');
  if (status === 429)
    return new PublicRegenerationError('Le quota ou le budget IA disponible est atteint.', 429, 'ai_limit_reached');
  if (status >= 500)
    return new PublicRegenerationError('Le service IA est temporairement indisponible.', 503, 'ai_unavailable');
  return new PublicRegenerationError('La nouvelle proposition n’a pas pu être créée.', 400, 'generation_failed');
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !supabaseKey)
      throw new PublicRegenerationError('Le service de régénération est indisponible.', 503, 'service_unavailable');
    const supabase = createClient(supabaseUrl, supabaseKey);

    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer '))
      throw new PublicRegenerationError('Authentification requise.', 401, 'unauthorized');
    const token = authHeader.slice('Bearer '.length);
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user)
      throw new PublicRegenerationError('Authentification requise.', 401, 'unauthorized');

    const parsedBody = await req.json().catch(() => null);
    if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody))
      throw new PublicRegenerationError('Requête invalide.', 400, 'invalid_request');
    const body = parsedBody as Record<string, unknown>;
    const estimateId = typeof body.estimateId === 'string' ? body.estimateId : '';
    if (!estimateId)
      throw new PublicRegenerationError('Devis source invalide.', 400, 'invalid_source');

    const { data: oldEstimate, error: fetchError } = await supabase.from('estimates')
      .select('id,project_id,organization_id,estimate_kind,scenario_type,total_ttc')
      .eq('id', estimateId).maybeSingle();
    if (fetchError || !oldEstimate)
      throw new PublicRegenerationError('Devis introuvable ou accès refusé.', 404, 'source_not_found');
    const { data: membership, error: membershipError } = await supabase.from('organization_members')
      .select('role').eq('organization_id', oldEstimate.organization_id).eq('user_id', user.id).maybeSingle();
    if (membershipError || !membership)
      throw new PublicRegenerationError('Devis introuvable ou accès refusé.', 404, 'source_not_found');
    if (oldEstimate.estimate_kind !== 'quote')
      throw new PublicRegenerationError(
        'Une estimation préliminaire se recalcule depuis le dossier de chantier.',
        409,
        'preliminary_estimate',
      );

    const generateResponse = await fetch(`${supabaseUrl}/functions/v1/generate-estimate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(req.headers.get('Idempotency-Key')
          ? { 'Idempotency-Key': req.headers.get('Idempotency-Key')! }
          : {}),
      },
      body: JSON.stringify({
        projectId: oldEstimate.project_id,
        projectDescription: typeof body.projectDescription === 'string' ? body.projectDescription : undefined,
        scenarioType: oldEstimate.scenario_type,
        aiMode: body.aiMode,
        routingProfile: body.routingProfile,
        requestedModelId: body.requestedModelId,
        requestId: body.requestId || req.headers.get('Idempotency-Key') || crypto.randomUUID(),
        regeneratedFromId: oldEstimate.id,
      }),
    });

    const generateResult = await generateResponse.json().catch(() => ({})) as {
      code?: unknown;
      estimate?: { id?: unknown; total_ttc?: unknown };
    };
    if (!generateResponse.ok) {
      throw generationFailure(
        generateResponse.status,
        typeof generateResult.code === 'string' ? generateResult.code : undefined,
      );
    }
    if (typeof generateResult.estimate?.id !== 'string')
      throw new PublicRegenerationError('La nouvelle proposition n’a pas pu être enregistrée.', 503, 'persistence_failed');

    const newTotal = finiteAmount(generateResult.estimate.total_ttc);
    const oldTotal = finiteAmount(oldEstimate.total_ttc);
    const difference = newTotal - oldTotal;
    return new Response(JSON.stringify({
      success: true,
      newEstimateId: generateResult.estimate.id,
      newTotal,
      oldTotal,
      difference,
      differencePercent: oldTotal === 0 ? null : difference / oldTotal * 100,
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (error) {
    const safe = error instanceof PublicRegenerationError
      ? error
      : new PublicRegenerationError('La régénération du devis a échoué.', 500, 'internal_error');
    console.error('[regenerate-estimate]', safe.code);
    return new Response(JSON.stringify({ success: false, error: safe.message, code: safe.code }), {
      status: safe.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
