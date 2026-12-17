import type { AiRoute } from './ai-router.ts';

type ReadEnv = (key: string) => string | undefined;

export type PlanDocumentUsage = 'plan_page_review' | 'plan_analysis';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const split = (value: string | undefined) =>
  new Set((value ?? '').split(',').map((item) => item.trim()).filter(Boolean));

export function assertPlanDocumentPilotScope(
  organizationId: string,
  env: ReadEnv,
  now = new Date(),
) {
  if (
    env('DEVIZIA_AI_EMERGENCY_STOP') === 'true' ||
    env('DEVIZIA_PLAN_DOCUMENT_PILOT_ENABLED') !== 'true'
  ) throw new Error('pilot_disabled');
  const pilot = env('DEVIZIA_PLAN_DOCUMENT_PILOT_ORGANIZATION_ID') ?? '';
  const expiresAt = Date.parse(
    env('DEVIZIA_PLAN_DOCUMENT_PILOT_EXPIRES_AT') ?? '',
  );
  if (!uuid.test(pilot) || organizationId !== pilot ||
      !Number.isFinite(expiresAt) || expiresAt <= now.getTime()) {
    throw new Error('pilot_scope');
  }
}

export function admitPlanDocumentPilot(input: {
  organizationId: string;
  usage: PlanDocumentUsage;
  route: AiRoute;
  pageLimit: unknown;
  now?: Date;
}, env: ReadEnv): { pageLimit: number } {
  assertPlanDocumentPilotScope(input.organizationId, env, input.now);

  const model = input.route.models[0]?.model_id;
  const usages = split(env('DEVIZIA_PLAN_DOCUMENT_PILOT_USAGES'));
  const models = split(env('DEVIZIA_PLAN_DOCUMENT_PILOT_MODELS'));
  const modes = split(env('DEVIZIA_PLAN_DOCUMENT_PILOT_ROUTING_MODES'));
  const efforts = split(env('DEVIZIA_PLAN_DOCUMENT_PILOT_REASONING_EFFORTS'));
  if (!usages.has(input.usage) || !models.has(model) ||
      !modes.has(input.route.routingMode) || !efforts.has(input.route.reasoningEffort)) {
    throw new Error('pilot_policy');
  }
  if ((input.route.tier === 'business' && !['gpt-6.1-terra', 'gpt-6.2-sol'].includes(model)) ||
      (input.route.tier === 'pro' && model !== 'gpt-6.2-sol') ||
      !['business', 'pro'].includes(input.route.tier)) {
    throw new Error('pilot_tier_model');
  }

  const outputLimit = Number(env('DEVIZIA_PLAN_DOCUMENT_PILOT_MAX_OUTPUT_TOKENS'));
  const configuredPages = Number(env('DEVIZIA_PLAN_DOCUMENT_PILOT_MAX_PAGES_PER_MONTH'));
  const pageLimit = Number(input.pageLimit);
  if (!Number.isSafeInteger(outputLimit) || outputLimit < 1 ||
      input.route.maxOutputTokens > outputLimit ||
      !Number.isSafeInteger(configuredPages) || configuredPages < 1 ||
      !Number.isSafeInteger(pageLimit) || pageLimit < 1 || pageLimit > configuredPages) {
    throw new Error('pilot_limit');
  }
  return { pageLimit };
}
