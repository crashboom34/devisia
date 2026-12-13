export const tierNames = { starter: 'Starter', business: 'Business', pro: 'Pro' };
export type Tier = keyof typeof tierNames;
export type Offers = Record<Tier, string[]>;

type Dated = { expires_at: string | null };
type Feature = Dated & {
  feature_key: string;
  name: string;
  enabled: boolean;
  source: string;
  higher_tiers: string[];
};
export type MyCommercialAccess = {
  organization_name: string | null;
  tier: string | null;
  features: Feature[];
  quota_bonuses: (Dated & { key: string; label: string; bonus: number })[];
};

const paris = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'short',
});
export const parisDate = (date: string) => paris.format(new Date(date));

export function readOffers(value: unknown): Offers | null {
  if (!value || typeof value !== 'object') return null;
  const tiers = value as Partial<Offers>;
  for (const tier of Object.keys(tierNames) as Tier[]) {
    const names = tiers[tier];
    if (!Array.isArray(names) || !names.every(name => typeof name === 'string')) return null;
  }
  return tiers as Offers;
}

export function tierName(key: string) {
  return Object.hasOwn(tierNames, key) ? tierNames[key as Tier] : key;
}

// Présentation uniquement. Le serveur arbitre les cumuls, le droit de repli et les quotas.
export function presentAccess(access: MyCommercialAccess, now: number) {
  const valid = ({ expires_at }: Dated) => expires_at === null || Date.parse(expires_at) > now;
  const enabled = access.features.filter(feature => feature.enabled && valid(feature));
  const isGift = (feature: Feature) => ['individual_allow', 'campaign_allow'].includes(feature.source);
  return {
    gifts: enabled.filter(isGift),
    included: enabled.filter(feature => !isGift(feature)),
    bonuses: access.quota_bonuses.filter(valid),
    upgrades: access.features.filter(feature =>
      !feature.enabled && ['excluded', 'dependency'].includes(feature.source) && feature.higher_tiers.length > 0),
  };
}
