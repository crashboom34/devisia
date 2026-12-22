// "Modifier avec l'IA" (V2.1): proposes typed operations for a draft quote.
// Read-only on quotes; only the AI budget ledger is written by the gateway.
// Specification: docs/ai/COMMANDE-IA-DEVIS-V21.md
import { createClient } from 'npm:@supabase/supabase-js@2.58.0';
import { executeAiRequest } from '../_shared/ai-gateway.ts';
import { isProviderConfigured } from '../_shared/ai-provider.ts';
import { selectAiRoute } from '../_shared/ai-router.ts';
import {
  proposeQuoteCommand,
  QuoteCommandHttpError,
  toSafeQuoteCommandError,
} from '../_shared/quote-command-handler.ts';
import { quoteCommandStatus } from '../_shared/quote-command-status.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
  'Access-Control-Expose-Headers': 'X-Correlation-Id',
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== 'POST' && req.method !== 'GET') return new Response(null, { status: 405, headers: corsHeaders });
  const correlationId = crypto.randomUUID();

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceKey) {
      throw new QuoteCommandHttpError(503, 'service_unavailable', 'La modification par IA est momentanément indisponible.');
    }
    const supabase = createClient(supabaseUrl, serviceKey);
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) throw new QuoteCommandHttpError(401, 'unauthorized', 'Authentification requise.');
    const { data: { user }, error: authError } = await supabase.auth.getUser(authHeader.slice('Bearer '.length));
    if (authError || !user) throw new QuoteCommandHttpError(401, 'unauthorized', 'Authentification requise.');
    if (req.method === 'GET') {
      const status = await quoteCommandStatus({
        providerConfigured: () => isProviderConfigured('openai') || isProviderConfigured('openrouter'),
        async emergencyStop() {
          const { data, error } = await supabase.from('ai_system_settings').select('emergency_stop').eq('id', true).maybeSingle();
          return error || typeof data?.emergency_stop !== 'boolean' ? null : data.emergency_stop;
        },
      });
      return new Response(JSON.stringify(status), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Correlation-Id': correlationId },
      });
    }
    const body = await req.json().catch(() => null);

    const proposal = await proposeQuoteCommand({
      async loadEstimate(estimateId) {
        const { data, error } = await supabase.from('estimates')
          .select('id,organization_id,estimate_kind,quote_status,revision,discount_percent,categories')
          .eq('id', estimateId).maybeSingle();
        if (error) throw error;
        return data;
      },
      async memberRole(organizationId, userId) {
        const { data, error } = await supabase.from('organization_members').select('role')
          .eq('organization_id', organizationId).eq('user_id', userId).maybeSingle();
        if (error) throw error;
        return typeof data?.role === 'string' ? data.role : null;
      },
      selectRoute: (userId, request) => selectAiRoute(supabase, userId, request as never),
      executeRequest: (context, request, validate) =>
        executeAiRequest({ ...context, supabase, route: context.route as never }, request as never, validate),
    }, user.id, body);

    return new Response(JSON.stringify({ success: true, ...proposal, correlationId }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Correlation-Id': correlationId },
    });
  } catch (error) {
    const safe = toSafeQuoteCommandError(error);
    console.error(`[edit-estimate-command] ${correlationId} ${safe.code}`);
    return new Response(JSON.stringify({ success: false, error: safe.message, code: safe.code, correlationId }), {
      status: safe.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Correlation-Id': correlationId },
    });
  }
});
