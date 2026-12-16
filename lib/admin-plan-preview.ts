export const PREVIEW_TIER_NAMES = ['starter', 'business', 'pro'] as const;
export type PreviewTierName = typeof PREVIEW_TIER_NAMES[number];

export interface AdminPlanPreview {
  name: PreviewTierName;
  displayName: string;
  features: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isTierName(value: unknown): value is PreviewTierName {
  return typeof value === 'string' && PREVIEW_TIER_NAMES.includes(value as PreviewTierName);
}

export function readAdminPlanPreviews(value: unknown): AdminPlanPreview[] | null {
  if (!isRecord(value) || !Array.isArray(value.tiers) || !isRecord(value.offers)) return null;
  const offers = value.offers;
  const byTier = new Map<PreviewTierName, AdminPlanPreview>();
  for (const raw of value.tiers) {
    if (!isRecord(raw) || !isTierName(raw.name) || byTier.has(raw.name)) return null;
    const displayName = raw.display_name;
    const features = offers[raw.name];
    if (typeof displayName !== 'string' || !displayName.trim()
      || !Array.isArray(features) || !features.every(feature => typeof feature === 'string' && feature.trim())) return null;
    byTier.set(raw.name, {
      name: raw.name,
      displayName: displayName.trim(),
      features: features.map(feature => feature.trim()),
    });
  }
  return PREVIEW_TIER_NAMES.map(name => byTier.get(name)).filter((plan): plan is AdminPlanPreview => !!plan);
}
