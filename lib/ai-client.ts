export type AiRoutingMode = 'automatic' | 'economic' | 'performance' | 'manual';
export type AiRoutingProfile = 'automatic' | 'fast' | 'balanced' | 'advanced';

export interface AiClientModel {
  id: string;
  display_name?: string;
}

export interface AiClientSettings {
  allowedModes: AiRoutingMode[];
  allowManualModel: boolean;
  showModelNames: boolean;
  models: AiClientModel[];
  selectedMode: AiRoutingMode;
  selectedProfile: AiRoutingProfile;
  selectedModelId?: string;
  requestLimit?: number;
  requestsUsed: number;
  tokenLimit?: number;
  tokensUsed: number;
}

export interface AiRequestPreference {
  aiMode?: AiRoutingMode;
  routingProfile?: Exclude<AiRoutingProfile, 'automatic'>;
  requestedModelId?: string;
}

const modes = new Set<AiRoutingMode>(['automatic', 'economic', 'performance', 'manual']);
const profiles = new Set<AiRoutingProfile>(['automatic', 'fast', 'balanced', 'advanced']);

function finiteNonNegative(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

export function parseAiClientSettings(raw: unknown): AiClientSettings {
  const row = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown> | null;
  if (!row || typeof row !== 'object') throw new Error('Configuration IA indisponible');

  const rawModes = Array.isArray(row.allowed_modes) ? row.allowed_modes : [];
  const allowedModes = rawModes.filter((mode): mode is AiRoutingMode =>
    typeof mode === 'string' && modes.has(mode as AiRoutingMode));
  if (!allowedModes.includes('automatic')) allowedModes.unshift('automatic');

  const rawModels = Array.isArray(row.allowed_models) ? row.allowed_models : [];
  const models = rawModels.flatMap((model) => {
    if (!model || typeof model !== 'object') return [];
    const candidate = model as Record<string, unknown>;
    if (typeof candidate.id !== 'string' || !candidate.id) return [];
    return [{
      id: candidate.id,
      ...(typeof candidate.display_name === 'string' ? { display_name: candidate.display_name } : {}),
    }];
  });
  const allowManualModel = row.allow_manual_model === true && models.length > 0;
  if (!allowManualModel) {
    const index = allowedModes.indexOf('manual');
    if (index >= 0) allowedModes.splice(index, 1);
  }

  const requestedMode = typeof row.preferred_mode === 'string' && modes.has(row.preferred_mode as AiRoutingMode)
    ? row.preferred_mode as AiRoutingMode
    : typeof row.default_mode === 'string' && modes.has(row.default_mode as AiRoutingMode)
      ? row.default_mode as AiRoutingMode
      : 'automatic';
  const selectedMode = allowedModes.includes(requestedMode) ? requestedMode : 'automatic';
  const requestedProfile = typeof row.preferred_profile === 'string'
    && profiles.has(row.preferred_profile as AiRoutingProfile)
    ? row.preferred_profile as AiRoutingProfile
    : 'automatic';
  const selectedProfile = (requestedProfile === 'fast' && !allowedModes.includes('economic'))
    || (requestedProfile === 'advanced' && !allowedModes.includes('performance'))
    ? 'automatic'
    : requestedProfile;
  const preferredModel = typeof row.preferred_model_id === 'string' ? row.preferred_model_id : undefined;
  const selectedModelId = allowManualModel && models.some((model) => model.id === preferredModel)
    ? preferredModel
    : models[0]?.id;

  return {
    allowedModes,
    allowManualModel,
    showModelNames: row.show_model_names === true,
    models,
    selectedMode,
    selectedProfile,
    selectedModelId,
    requestLimit: finiteNonNegative(row.monthly_request_limit),
    requestsUsed: finiteNonNegative(row.monthly_request_used)
      ?? finiteNonNegative(row.monthly_requests_used)
      ?? 0,
    tokenLimit: finiteNonNegative(row.monthly_token_limit),
    tokensUsed: finiteNonNegative(row.monthly_token_used)
      ?? finiteNonNegative(row.monthly_tokens_used)
      ?? 0,
  };
}

export function aiRequestPreference(
  mode: AiRoutingMode,
  modelId?: string,
  profile: AiRoutingProfile = 'automatic',
): AiRequestPreference {
  if (mode === 'manual' && modelId) return { aiMode: mode, requestedModelId: modelId };
  if (profile !== 'automatic') return { routingProfile: profile };
  return { aiMode: mode };
}

export function remainingQuota(limit: number | undefined, used: number): number | undefined {
  return limit === undefined ? undefined : Math.max(0, limit - used);
}

export function createAiRequestId(): string {
  return globalThis.crypto.randomUUID();
}
