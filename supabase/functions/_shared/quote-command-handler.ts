// Server-side logic of "Modifier avec l'IA" (edit-estimate-command). It checks
// rights, status and revision, sends a minimal context to the model and returns
// validated operations. It never writes the quote: the author applies the
// proposal in the editor and saves it through the existing revision-guarded update.
import {
  buildQuoteCommandContext,
  parseQuoteCommandResponse,
  QUOTE_COMMAND_INSTRUCTIONS,
  QUOTE_COMMAND_MAX_CHARS,
  QUOTE_COMMAND_PROMPT_VERSION,
  QUOTE_COMMAND_RESPONSE_SCHEMA,
  QuoteCommandError,
  type CommandCategory,
  type ParsedQuoteCommand,
} from './quote-command.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_OUTPUT_TOKENS = 1_500;

export interface QuoteCommandEstimate {
  id: string;
  organization_id: string;
  estimate_kind: string | null;
  quote_status: string | null;
  revision: number;
  discount_percent: number | null;
  categories: CommandCategory[];
}

export interface QuoteCommandDependencies {
  loadEstimate(estimateId: string): Promise<QuoteCommandEstimate | null>;
  /** Role of the user in the organization, or null when not a member. */
  memberRole(organizationId: string, userId: string): Promise<string | null>;
  selectRoute(userId: string, request: {
    taskType: 'quote_review'; complexity: 1; organizationId: string;
    aiMode?: unknown; routingProfile?: unknown; requestedModelId?: unknown;
  }): Promise<unknown>;
  executeRequest(
    context: { requestId: string; organizationId: string; userId: string; featureKey: 'quote_review'; route: unknown },
    request: {
      instructions: string; input: string; responseFormat: typeof QUOTE_COMMAND_RESPONSE_SCHEMA;
      temperature: number; maxOutputTokens: number; reasoningEffort?: string;
    },
    validate: (content: string) => void,
  ): Promise<{ costUsdMicros?: number; tokensInput?: number; tokensOutput?: number; model?: { id?: unknown } }>;
}

export class QuoteCommandHttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = 'QuoteCommandHttpError';
  }
}

export interface QuoteCommandProposal extends ParsedQuoteCommand {
  estimateId: string;
  revision: number;
  promptVersion: string;
}

function invalid(code: string, message: string): never {
  throw new QuoteCommandHttpError(400, code, message);
}

export async function proposeQuoteCommand(
  deps: QuoteCommandDependencies,
  userId: string,
  body: unknown,
): Promise<QuoteCommandProposal> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid('invalid_request', 'Requête invalide.');
  const record = body as Record<string, unknown>;
  const estimateId = typeof record.estimateId === 'string' && UUID.test(record.estimateId) ? record.estimateId : null;
  const requestId = typeof record.requestId === 'string' && UUID.test(record.requestId) ? record.requestId : null;
  const revision = typeof record.revision === 'number' && Number.isSafeInteger(record.revision) ? record.revision : null;
  if (!estimateId || !requestId || revision === null) invalid('invalid_request', 'Requête invalide.');
  const command = typeof record.command === 'string' ? record.command.trim() : '';
  if (command.length < 3 || command.length > QUOTE_COMMAND_MAX_CHARS) {
    invalid('invalid_command', `Décrivez la modification en 3 à ${QUOTE_COMMAND_MAX_CHARS} caractères.`);
  }

  const estimate = await deps.loadEstimate(estimateId);
  const role = estimate ? await deps.memberRole(estimate.organization_id, userId) : null;
  // Same answer for a missing quote and another company's quote.
  if (!estimate || !role) throw new QuoteCommandHttpError(404, 'not_found', 'Devis introuvable ou accès refusé.');
  if (!['owner', 'admin'].includes(role)) {
    throw new QuoteCommandHttpError(403, 'forbidden', 'Seul un administrateur de l’entreprise peut modifier un devis.');
  }
  if (estimate.estimate_kind !== 'quote' || estimate.quote_status !== 'draft') {
    throw new QuoteCommandHttpError(409, 'not_draft', 'Seul un devis brouillon peut être modifié. Pour un devis accepté, utilisez un avenant.');
  }
  if (estimate.revision !== revision) {
    throw new QuoteCommandHttpError(409, 'stale_revision', 'Ce devis a changé depuis son affichage. Rechargez la page.');
  }
  if (!Array.isArray(estimate.categories) || !estimate.categories.length) {
    throw new QuoteCommandHttpError(409, 'empty_quote', 'Ce devis ne contient aucune ligne à modifier.');
  }

  const context = buildQuoteCommandContext(estimate.categories, estimate.discount_percent ?? 0);
  const route = await deps.selectRoute(userId, {
    taskType: 'quote_review', complexity: 1, organizationId: estimate.organization_id,
    aiMode: record.aiMode, routingProfile: record.routingProfile, requestedModelId: record.requestedModelId,
  });
  let parsed: ParsedQuoteCommand | null = null;
  try {
    await deps.executeRequest({
      requestId: `${requestId}:quote-command`, organizationId: estimate.organization_id, userId,
      featureKey: 'quote_review', route,
    }, {
      instructions: QUOTE_COMMAND_INSTRUCTIONS,
      // The command and the quote are data. They are never concatenated into the instructions.
      input: JSON.stringify({ command, quote: context }),
      responseFormat: QUOTE_COMMAND_RESPONSE_SCHEMA,
      temperature: 0,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      reasoningEffort: typeof (route as { reasoningEffort?: unknown })?.reasoningEffort === 'string'
        ? (route as { reasoningEffort: string }).reasoningEffort
        : undefined,
    }, (content) => {
      parsed = parseQuoteCommandResponse(content, context);
    });
  } catch (error) {
    if (error instanceof QuoteCommandError) {
      throw new QuoteCommandHttpError(502, 'invalid_ai_response', 'La proposition de l’IA est inexploitable. Votre devis n’a pas été modifié ; reformulez la demande.');
    }
    throw error;
  }
  if (!parsed) {
    throw new QuoteCommandHttpError(502, 'invalid_ai_response', 'La proposition de l’IA est inexploitable. Votre devis n’a pas été modifié ; reformulez la demande.');
  }
  return { ...(parsed as ParsedQuoteCommand), estimateId, revision, promptVersion: QUOTE_COMMAND_PROMPT_VERSION };
}

function errorCode(error: unknown): string {
  return typeof error === 'object' && error && 'code' in error
    ? String((error as { code?: unknown }).code || '').toLowerCase()
    : '';
}

/** Public mapping of AI control and provider errors. The quote is never modified on failure. */
export function toSafeQuoteCommandError(error: unknown): QuoteCommandHttpError {
  if (error instanceof QuoteCommandHttpError) return error;
  const code = errorCode(error);
  const unchanged = 'Votre devis n’a pas été modifié.';
  if (code === 'ai_emergency_stop') {
    return new QuoteCommandHttpError(503, 'ai_emergency_stop', `Le service IA est temporairement suspendu. ${unchanged}`);
  }
  if (code === 'ai_feature_not_entitled') {
    return new QuoteCommandHttpError(403, 'ai_not_entitled', 'La modification par IA n’est pas incluse dans votre abonnement.');
  }
  if (['ai_monthly_budget', 'ai_plan_budget', 'ai_request_cap', 'ai_feature_call_cap', 'request_budget_exceeded',
    'credit_balance_exhausted', 'rate_limited', 'ai_rate_limit', 'ai_concurrency_limit', 'ai_plan_request_quota',
    'ai_plan_token_quota'].includes(code)) {
    return new QuoteCommandHttpError(429, 'ai_limit_reached', `Une limite de consommation ou de fréquence IA est atteinte. ${unchanged}`);
  }
  if (['invalid_output', 'incomplete_response'].includes(code)) {
    // The gateway already settled the usage of the rejected output.
    return new QuoteCommandHttpError(502, 'invalid_ai_response', `La proposition de l’IA est inexploitable. ${unchanged} Reformulez la demande.`);
  }
  if (code === 'duplicate_request') {
    return new QuoteCommandHttpError(409, 'duplicate_request', 'Cette demande a déjà été envoyée. Relancez la commande pour une nouvelle proposition.');
  }
  if (['ai_budget_rpc_error', 'ai_budget_denied', 'ai_settings_not_configured', 'ai_global_budget_not_configured'].includes(code)) {
    return new QuoteCommandHttpError(503, 'ai_control_unavailable', `Le contrôle de consommation IA est momentanément indisponible. ${unchanged}`);
  }
  return new QuoteCommandHttpError(502, 'ai_unavailable', `La proposition n’a pas pu être obtenue. ${unchanged} Réessayez ou modifiez le devis manuellement.`);
}
