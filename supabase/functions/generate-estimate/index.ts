import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import { buildQuotePrompt, buildRefinementPrompt, estimateInstructions, resolveAiPrompt } from "../_shared/ai-prompts.ts";
import { buildRefinedDescription, type RefinementState } from "../_shared/btp-refinement.ts";
import { listProjectKnowledgeAnswers, refreshPlanKnowledgeForNewEstimate } from "../_shared/project-knowledge-refinement.ts";
import { selectAiRoute, type Complexity } from "../_shared/ai-router.ts";
import { executeAiRequest } from "../_shared/ai-gateway.ts";
import { resolveAiRequestId } from "../_shared/ai-usage.ts";
import { toSafeGenerateEstimateError } from "../_shared/generate-estimate-error.ts";
import { enforceMonthlyEstimateLimit, releaseMonthlyEstimateSlot } from "../_shared/monthly-estimate-limit.ts";
import { replaceActiveEstimate } from "../_shared/estimate-persistence.ts";
import {
  PRELIMINARY_ESTIMATE_RESPONSE_FORMAT,
  QUOTE_ESTIMATE_RESPONSE_FORMAT,
  validateInternalCost,
  validatePreliminary,
} from "../_shared/estimate-validation.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey, Idempotency-Key",
  "Access-Control-Expose-Headers": "X-Correlation-Id",
};

interface EstimateRequest {
  projectId: string;
  projectDescription?: string;
  scenarioType: "eco" | "standard" | "premium";
  temperature?: number;
  templateId?: string;
  refinementVersion?: number;
  aiMode?: "automatic" | "economic" | "performance" | "manual";
  routingProfile?: "automatic" | "fast" | "balanced" | "advanced";
  requestedModelId?: string;
  requestId?: string;
  regeneratedFromId?: string;
}

function sanitizeEstimateForClient(estimate: any) {
  const withoutInternalCosts = (item: any) => {
    const safe = { ...(item || {}) };
    delete safe.materials_cost;
    delete safe.labor_cost;
    return safe;
  };
  return {
    ...estimate,
    line_items: Array.isArray(estimate?.line_items) ? estimate.line_items.map(withoutInternalCosts) : estimate?.line_items,
    categories: Array.isArray(estimate?.categories) ? estimate.categories.map((category: any) => ({
      ...category,
      items: Array.isArray(category?.items) ? category.items.map(withoutInternalCosts) : category?.items,
    })) : estimate?.categories,
  };
}

const PRICING_COEFFICIENTS: Record<string, number> = {
  eco: 0.85,
  standard: 1.00,
  premium: 1.25,
};

const ALLOWED_TVA_RATES = [0, 5.5, 10, 20];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const startTime = Date.now();
  let supabase: any;
  let userId: string | null = null;
  let projectId: string | null = null;
  let organizationId: string | null = null;
  let promptVersion = "unresolved";
  let usedModelName = "unknown";
  let usedModelId: string | null = null;
  let resolvedTier: string | null = null;
  let fallbackUsedForLog = false;
  let tokensInput = 0;
  let tokensOutput = 0;
  let monthlySlotRequestId: string | null = null;
  let monthlySlotLeaseToken: string | null = null;
  let correlationId: string = crypto.randomUUID();

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    supabase = createClient(supabaseUrl, supabaseServiceKey);

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Missing authorization header");

    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) throw new Error("Unauthorized");

    userId = user.id;

    const body: EstimateRequest = await req.json();
    const logicalRequestId = resolveAiRequestId(body.requestId || req.headers.get("Idempotency-Key"));
    correlationId = logicalRequestId;
    const { projectDescription, scenarioType, temperature, templateId } = body;
    projectId = body.projectId;

    if (!projectId || !scenarioType || (!projectDescription && !body.refinementVersion)) {
      throw new Error("Missing required fields");
    }
    if (!PRICING_COEFFICIENTS[scenarioType]) {
      throw new Error("Invalid scenario type");
    }

    const { data: project, error: projectError } = await supabase.from("projects")
      .select("id, user_id, organization_id, description, title, client_name")
      .eq("id", projectId).maybeSingle();
    if (projectError) throw projectError;
    if (!project) throw new Error("Projet introuvable ou accès refusé");
    const { data: membership, error: membershipError } = await supabase.from("organization_members")
      .select("role").eq("organization_id", project.organization_id).eq("user_id", user.id).maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership) throw new Error("Projet introuvable ou accès refusé");
    organizationId = project.organization_id;

    const { data: classification } = await supabase.from("quote_classifications")
      .select("complexity").eq("project_id", projectId).maybeSingle();
    const complexity = ([1, 2, 3].includes(Number(classification?.complexity))
      ? Number(classification.complexity)
      : 1) as Complexity;
    const route = await selectAiRoute(supabase, user.id, {
      taskType: "quote_generation", complexity,
      organizationId: project.organization_id,
      aiMode: body.aiMode, routingProfile: body.routingProfile, requestedModelId: body.requestedModelId,
    });
    resolvedTier = route.tier;

    const refined = body.refinementVersion !== undefined;
    let refinement: any = null;
    if (refined) {
      if (!Number.isSafeInteger(body.refinementVersion) || body.refinementVersion! < 1 || scenarioType !== "standard")
        throw new Error("Version du dossier ou scénario invalide");
      const { data, error } = await supabase.from("project_refinements").select("*")
        .eq("project_id", projectId).eq("user_id", user.id).eq("version", body.refinementVersion).maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Dossier modifié : actualisez l’analyse avant de chiffrer");
      refinement = await refreshPlanKnowledgeForNewEstimate(data as RefinementState, async () => {
        const anon = Deno.env.get("SUPABASE_ANON_KEY");
        if (!anon) return { status: "unavailable", rows: [] };
        const scoped = createClient(Deno.env.get("SUPABASE_URL")!, anon, {
          global: { headers: { Authorization: authHeader } },
        });
        return listProjectKnowledgeAnswers(scoped, projectId!);
      });
    }

    const apiTemperature = temperature !== undefined ? temperature : 0.5;
    const coefficient = PRICING_COEFFICIENTS[scenarioType];

    let templateData = null;
    if (templateId && templateId !== "none") {
      const { data: template } = await supabase
        .from("estimate_templates")
        .select("*")
        .eq("template_id", templateId)
        .eq("is_active", true)
        .maybeSingle();
      if (template) templateData = template;
    }

    const monthlySlot = await enforceMonthlyEstimateLimit(supabase, user.id, project.organization_id, logicalRequestId);
    monthlySlotRequestId = logicalRequestId;
    monthlySlotLeaseToken = monthlySlot.leaseToken;

    console.log(`[generate-estimate] Tier resolved: ${route.tier}, complexity: ${complexity}`);

    let templateContext = "";
    if (templateData) {
      templateContext = `\n**TEMPLATE DE REFERENCE: ${templateData.name}**\n**Categorie:** ${templateData.category}\n\n**LOTS ET POSTES RECOMMANDES:**\n${JSON.stringify(templateData.lots, null, 2)}\n\nUTILISE CE TEMPLATE comme structure de base. Adapte les lots et postes a la description du projet.\nPour le scenario ${scenarioType.toUpperCase()}, utilise les specifications de "gamme_${scenarioType}" de chaque poste.\n\n`;
    }

    const template = await resolveAiPrompt(supabase, "quote-generation", estimateInstructions(refined));
    promptVersion = template.version;
    const prompt = refined
      ? buildRefinementPrompt(project.title, buildRefinedDescription(project.description, refinement))
      : buildQuotePrompt(projectDescription!, templateContext);

    let estimateData: any = null;
    let usedModel = route.models[0];
    let fallbackUsed = false;
    let validatedEstimate: ReturnType<typeof validatePreliminary> | ReturnType<typeof validateAndRecalculate> | null = null;
    const gatewayResult = await executeAiRequest({
      supabase,
      requestId: logicalRequestId,
      organizationId: project.organization_id,
      userId: user.id,
      featureKey: "quote_generation",
      route,
    }, {
      instructions: template.instructions,
      input: prompt,
      temperature: apiTemperature,
      maxOutputTokens: route.maxOutputTokens,
      reasoningEffort: route.reasoningEffort,
      responseFormat: refined ? PRELIMINARY_ESTIMATE_RESPONSE_FORMAT : QUOTE_ESTIMATE_RESPONSE_FORMAT,
    }, (content) => {
      const parsed = parseEstimateJson(content);
      if (parsed.error) throw new Error(parsed.error);
      if (refined) validatePreliminary(parsed.data);
      else validateAndRecalculate(parsed.data, scenarioType, coefficient);
    });

    tokensInput = gatewayResult.tokensInput;
    tokensOutput = gatewayResult.tokensOutput;
    usedModel = gatewayResult.model;
    usedModelName = usedModel.display_name;
    usedModelId = usedModel.id;
    fallbackUsed = gatewayResult.fallbackUsed;
    fallbackUsedForLog = gatewayResult.fallbackUsed;
    const parsed = parseEstimateJson(gatewayResult.content);
    if (parsed.error) throw new Error(parsed.error);
    estimateData = parsed.data;
    validatedEstimate = refined
      ? validatePreliminary(parsed.data)
      : validateAndRecalculate(parsed.data, scenarioType, coefficient);

    const validated = validatedEstimate;

    if (refined) {
      const { data: latest } = await supabase.from('project_refinements').select('version')
        .eq('project_id', projectId).eq('user_id', user.id).maybeSingle();
      const { data: latestProject } = await supabase.from('projects').select('description')
        .eq('id', projectId).eq('user_id', user.id).maybeSingle();
      if (latest?.version !== refinement.version || latestProject?.description !== project.description)
        throw new Error('Le dossier a changé pendant le calcul. Relancez le chiffrage.');
    }

    const estimate = await replaceActiveEstimate(supabase, {
        user_id: user.id,
        project_id: projectId,
        scenario_type: scenarioType,
        estimate_kind: refined ? "preliminary" : "quote",
        estimate_data: refined ? {
          refinement_version: refinement.version, status: "PRELIMINARY_REVIEW", vat_status: "TO_VERIFY",
          project_description: project.description,
          assumptions: Array.isArray(estimateData.assumptions) ? estimateData.assumptions.filter((s: unknown) => typeof s === "string").slice(0, 12) : [],
          missing: refinement.questions.filter((q: any) => q.status === "OPEN" || q.answer === "Je ne sais pas").map((q: any) => q.text),
        } : {},
        total_amount: refined ? 0 : validated.totalTTC,
        line_items: validated.lineItems,
        categories: validated.categories,
        estimate_number: refined ? `EST-${Date.now()}` : estimateData.estimate_number || `DEVIS-${Date.now()}`,
        client_name: project.client_name || estimateData.client_name || "Client",
        estimate_date: new Date().toISOString(),
        validity_days: estimateData.validity_days || 30,
        payment_terms: refined ? "À définir avant remise du devis" : estimateData.payment_terms || "30% a la commande, 70% a la livraison",
        execution_delay: refined ? "À définir" : estimateData.execution_delay || "A definir",
        deposit_required: refined ? 0 : estimateData.deposit_required ?? 30,
        special_conditions: refined ? "Estimation préliminaire HT à vérifier avant devis : TVA, métrés, prix et études structurelles." : estimateData.special_conditions || null,
        total_ht: validated.totalHT,
        total_tva: refined ? null : validated.totalTVA,
        total_ttc: refined ? null : validated.totalTTC,
        discount_amount: estimateData.discount_amount || 0,
        discount_percent: estimateData.discount_percent || 0,
        model_used: usedModel.display_name,
        scenario_justification: estimateData.scenario_justification || null,
        regenerated_from_id: body.regeneratedFromId || null,
        monthly_slot_request_id: logicalRequestId,
        monthly_slot_lease_token: monthlySlot.leaseToken,
      });

    const durationMs = Date.now() - startTime;
    const cost = gatewayResult.costUsdMicros / 1_000_000;

    await logUsage(supabase, {
      userId: user.id, projectId, organizationId,
      provider: usedModel.provider || "openrouter",
      modelUsed: usedModel.display_name, modelId: usedModel.id,
      endpoint: "generate-estimate",
      tokensInput, tokensOutput,
      cost: Math.round(cost * 1000000) / 1000000,
      durationMs, status: "success", errorMessage: null,
      taskType: route.taskType, planName: route.tier, fallbackUsed, promptVersion,
    });

    console.log(`[generate-estimate] Done. Tokens: ${tokensInput}→${tokensOutput}, cost: $${cost.toFixed(6)}, duration: ${durationMs}ms`);

    return new Response(
      JSON.stringify({
        success: true,
        estimate: sanitizeEstimateForClient(estimate),
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json", "X-Correlation-Id": correlationId } }
    );

  } catch (error) {
    const safeError = toSafeGenerateEstimateError(error);
    const rawCode = typeof error === 'object' && error && 'code' in error ? String(error.code || '') : '';
    const internalCode = /^[a-z0-9_]{1,64}$/i.test(rawCode) ? rawCode : 'unknown';
    const errorType = error instanceof Error && /^[a-z0-9_]+$/i.test(error.name) ? error.name : 'unknown';
    console.error(
      `[generate-estimate] ${correlationId} ${safeError.publicCode || 'internal_error'} ${errorType}/${internalCode}: ${safeError.logMessage}`,
    );

    if (supabase && userId && monthlySlotRequestId && monthlySlotLeaseToken) {
      await releaseMonthlyEstimateSlot(supabase, userId, monthlySlotRequestId, monthlySlotLeaseToken).catch(() => {
        console.error("[generate-estimate] Monthly estimate slot release failed");
      });
    }

    if (supabase && userId) {
      const durationMs = Date.now() - startTime;
      await logUsage(supabase, {
        userId, projectId, organizationId,
        provider: "ai-gateway", modelUsed: usedModelName, modelId: usedModelId,
        endpoint: "generate-estimate",
        tokensInput, tokensOutput, cost: 0, durationMs,
        status: "error",
        errorMessage: `AIREF:${correlationId}|${safeError.publicCode || 'internal_error'}|${safeError.logMessage}`,
        taskType: "quote_generation", planName: resolvedTier, fallbackUsed: fallbackUsedForLog, promptVersion,
      }).catch(() => {});
    }

    return new Response(
      JSON.stringify({
        error: safeError.publicMessage,
        correlationId,
        code: safeError.publicCode ?? (typeof error === 'object' && error && 'code' in error
          && ['request_budget_exceeded','credit_balance_exhausted','duplicate_request','rate_limited','timeout','monthly_limit_unavailable'].includes(String((error as any).code))
          ? String((error as any).code) : undefined),
      }),
      { status: safeError.status, headers: { ...corsHeaders, "Content-Type": "application/json", "X-Correlation-Id": correlationId } }
    );
  }
});

function parseEstimateJson(content: string): { data?: any; error?: string } {
  if (!content || (!content.includes("{") && !content.includes("}"))) {
    return { error: "Model returned no JSON" };
  }
  try {
    const jsonBlock = content.match(/```json\s*([\s\S]*?)\s*```/);
    if (jsonBlock) return { data: JSON.parse(jsonBlock[1]) };
    const jsonRaw = content.match(/\{[\s\S]*\}/);
    if (!jsonRaw) return { error: "No JSON pattern found" };
    return { data: JSON.parse(jsonRaw[0]) };
  } catch (e: any) {
    return { error: `JSON parse error: ${e.message}` };
  }
}

function validateAndRecalculate(estimateData: any, scenarioType: string, coefficient: number) {
  if (!Array.isArray(estimateData?.categories) || !estimateData.categories.length) {
    throw new Error("Le modèle n'a fourni aucun poste vérifiable");
  }
  const rawCategories = estimateData.categories;
  if (rawCategories.length > 25) throw new Error("Le devis contient trop de lots");

  let totalHT = 0, totalTVA = 0, totalTTC = 0;

  const categories = rawCategories
    .map((cat: any) => {
      if (!cat || typeof cat.name !== 'string' || !cat.name.trim() || !Array.isArray(cat.items)
          || !cat.items.length || cat.items.length > 60) throw new Error("Lot de devis invalide");
      const items = cat.items.map((item: any) => {
          if (!item || typeof item.poste !== 'string' || !item.poste.trim()) throw new Error("Poste de devis invalide");
          const qty = Number(item.quantity);
          const rawUnitPrice = Number(item.unit_price_ht);
          const rawTva = Number(item.tva_percent);
          if (!Number.isFinite(qty) || qty <= 0 || qty > 1_000_000) throw new Error("Quantité de devis invalide");
          if (!Number.isFinite(rawUnitPrice) || rawUnitPrice < 0 || rawUnitPrice > 10_000_000) throw new Error("Prix unitaire invalide");
          if (!ALLOWED_TVA_RATES.includes(rawTva)) throw new Error("Taux de TVA invalide");
          const unitPriceHT = Math.round(rawUnitPrice * coefficient * 100) / 100;
          const tvaPercent = rawTva;
          const amountHT = Math.round(qty * unitPriceHT * 100) / 100;
          const tvaAmount = Math.round(amountHT * (tvaPercent / 100) * 100) / 100;
          const amountTTC = Math.round((amountHT + tvaAmount) * 100) / 100;
          return {
            poste: item.poste || item.description || "Poste",
            description: item.description || item.poste || "",
            quantity: qty,
            unit: item.unit || "u",
            unit_price_ht: unitPriceHT,
            amount_ht: amountHT,
            tva_percent: tvaPercent,
            tva_amount: tvaAmount,
            amount_ttc: amountTTC,
            materials_cost: validateInternalCost(item.materials_cost),
            labor_cost: validateInternalCost(item.labor_cost),
          };
        });

      const subHT = items.reduce((s: number, i: any) => s + i.amount_ht, 0);
      const subTVA = items.reduce((s: number, i: any) => s + i.tva_amount, 0);
      const subTTC = items.reduce((s: number, i: any) => s + i.amount_ttc, 0);

      totalHT += subHT;
      totalTVA += subTVA;
      totalTTC += subTTC;

      return {
        name: cat.name || "Categorie",
        description: cat.description || "",
        items,
        subtotal_ht: Math.round(subHT * 100) / 100,
        subtotal_tva: Math.round(subTVA * 100) / 100,
        subtotal_ttc: Math.round(subTTC * 100) / 100,
      };
    });

  const lineItems = categories.flatMap((cat: any) =>
    cat.items.map((item: any) => ({
      ...item,
      category: cat.name,
      category_description: cat.description,
    }))
  );

  if (!lineItems.length || totalHT <= 0) throw new Error("Montant de devis invalide");

  return {
    categories,
    lineItems,
    totalHT: Math.round(totalHT * 100) / 100,
    totalTVA: Math.round(totalTVA * 100) / 100,
    totalTTC: Math.round(totalTTC * 100) / 100,
  };
}

interface UsageLogParams {
  userId: string;
  projectId: string | null;
  organizationId: string | null;
  provider: string;
  modelUsed: string;
  modelId: string | null;
  endpoint: string;
  tokensInput: number;
  tokensOutput: number;
  cost: number;
  durationMs: number;
  status: string;
  errorMessage: string | null;
  taskType: string;
  planName: string | null;
  fallbackUsed: boolean;
  promptVersion: string;
}

async function logUsage(supabase: any, params: UsageLogParams) {
  try {
    await supabase.from("api_usage_logs").insert({
      user_id: params.userId,
      project_id: params.projectId,
      organization_id: params.organizationId,
      provider: params.provider,
      model_used: params.modelUsed,
      model_id: params.modelId,
      endpoint: params.endpoint,
      tokens_input: params.tokensInput,
      tokens_output: params.tokensOutput,
      cost: params.cost,
      duration_ms: params.durationMs,
      status: params.status,
      error_message: params.errorMessage,
      task_type: params.taskType,
      plan_name: params.planName,
      fallback_used: params.fallbackUsed,
      prompt_version: params.promptVersion,
    });
  } catch {
    console.error("[generate-estimate] Usage log failed");
  }
}
