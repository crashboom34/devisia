export const PLAN_REMOTE_CONSENT_VERSION =
  'plan-document-remote-openai-v1' as const;

export type PlanRemoteConsent = {
  accepted: true;
  provider: 'openai';
  version: typeof PLAN_REMOTE_CONSENT_VERSION;
};

export type PlanDocumentTransmission =
  | 'selected_excerpts'
  | 'validated_single_page';

export interface PlanDocumentAdmission {
  remoteProcessing: true;
  provider: 'openai';
  store: false;
  maxAbuseMonitoringDays: 30;
  transmission: PlanDocumentTransmission;
  costCeilingUsdMicros: number;
  estimatedCostUsdMicros: number;
  requiresConsentVersion: typeof PLAN_REMOTE_CONSENT_VERSION;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readPlanRemoteConsent(value: unknown): PlanRemoteConsent {
  if (
    !isRecord(value) || Object.keys(value).length !== 3 ||
    value.accepted !== true || value.provider !== 'openai' ||
    value.version !== PLAN_REMOTE_CONSENT_VERSION
  ) {
    throw new Error('Consentement distant absent ou périmé.');
  }
  return {
    accepted: true,
    provider: 'openai',
    version: PLAN_REMOTE_CONSENT_VERSION,
  };
}

export function planDocumentAdmission(input: {
  costCeilingUsdMicros: number;
  estimatedCostUsdMicros: number;
  transmission: PlanDocumentTransmission;
}): PlanDocumentAdmission {
  if (
    !Number.isSafeInteger(input.costCeilingUsdMicros) ||
    input.costCeilingUsdMicros < 1 ||
    !Number.isSafeInteger(input.estimatedCostUsdMicros) ||
    input.estimatedCostUsdMicros < 1 ||
    input.estimatedCostUsdMicros > input.costCeilingUsdMicros
  ) {
    throw new Error('Coût documentaire non qualifié.');
  }
  return {
    remoteProcessing: true,
    provider: 'openai',
    store: false,
    maxAbuseMonitoringDays: 30,
    transmission: input.transmission,
    costCeilingUsdMicros: input.costCeilingUsdMicros,
    estimatedCostUsdMicros: input.estimatedCostUsdMicros,
    requiresConsentVersion: PLAN_REMOTE_CONSENT_VERSION,
  };
}
