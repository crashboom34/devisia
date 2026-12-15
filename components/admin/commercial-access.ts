import { supabase } from '@/lib/supabase';

export type Mode = 'closed' | 'beta' | 'commercial';
export type Effect = 'allow' | 'deny' | 'reset';
export type CampaignAction = Exclude<Effect, 'reset'> | 'upgrade' | 'quota_bonus';
export type TargetMode = 'snapshot' | 'dynamic';

export type Feature = {
  feature_key: string;
  name: string;
  description: string;
  category: string;
  available: boolean;
  mode: Mode;
  parent_feature_key: string | null;
  dependency_keys: string[];
  editable: boolean;
  terms: string | null;
  ai_cost: string | null;
};
export type Tier = { name: string; display_name: string };
export type MatrixChange = { feature_key: string; tier: string; enabled: boolean };
export type MatrixCell = MatrixChange & { limits: Record<string, unknown> | null };
export type Organization = { organization_id: string; name: string | null; tier: string | null };
export type Period = { starts_at?: string | null; expires_at?: string | null };
export type CampaignDraft = Period & {
  id?: string;
  name: string;
  action: CampaignAction;
  feature_keys: string[];
  organization_ids: string[];
  tiers: string[];
  target_mode: TargetMode;
  upgrade_tier?: string | null;
  quota_key?: string | null;
  quota_bonus?: number | null;
};
export type Campaign = CampaignDraft & {
  id: string;
  starts_at: string;
  expires_at: string | null;
  revoked_at: string | null;
  actor_user_id: string | null;
  reason: string;
};
type Justification = {
  reason: string | null;
  actor_user_id: string | null;
  starts_at: string | null;
  expires_at: string | null;
};
type Override = Justification & {
  effect: 'allow' | 'deny';
  revoked_at: string | null;
};
export type Right = Justification & {
  feature_key: string;
  standard_enabled: boolean;
  enabled: boolean;
  source: string;
  override: Override | null;
  campaign_ids: string[];
};
export type OrganizationRights = { organization_id: string; tier: string | null; rights: Right[] };
export type AuditEntry = {
  id: string;
  feature_key: string | null;
  organization_id: string | null;
  action: string;
  actor_user_id: string | null;
  reason: string;
  created_at: string;
  previous_state: Record<string, unknown> | null;
  new_state: Record<string, unknown> | null;
};
export type SupportedQuota = { key: string; label: string; max_bonus: number };
export type Snapshot = {
  offers: Record<string, string[]>;
  plans_globally_enabled: boolean;
  features: Feature[];
  tiers: Tier[];
  matrix: MatrixCell[];
  organizations: Organization[];
  campaigns: Campaign[];
  audit: AuditEntry[];
  supported_quotas: SupportedQuota[];
  stats: {
    tier_counts: Record<string, number>;
    active_overrides: number;
    active_campaigns: number;
    permanent_campaigns: number;
    expiring_campaigns: number;
    permanent_overrides: number;
    expiring_overrides: number;
  };
};
export type CommercialChange =
  | { type: 'matrix'; entries: MatrixChange[]; grandfather: boolean }
  | ({ type: 'override'; organization_id: string; feature_keys: string[]; effect: Effect } & Period)
  | ({ type: 'campaign' } & CampaignDraft)
  | { type: 'campaign_revoke'; id: string }
  | { type: 'mode'; feature_key: string; mode: Mode };

export type Preview = {
  token: string;
  organization_count: number;
  enabled_count: number;
  disabled_count: number;
  quota_changed_count: number;
  scheduled_upgrade_organization_count?: number;
  scheduled_upgrade_campaigns?: { id: string; name: string; starts_at: string; organization_count: number }[];
  organizations: Organization[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class CommercialError extends Error {
  constructor(readonly code?: string) {
    super('Commercial access request failed');
  }
}

async function rpc(name: string, args?: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new CommercialError(error.code);
  return data;
}

export async function listCommercialAccess(): Promise<Snapshot> {
  const data = await rpc('list_commercial_access_admin');
  if (!isRecord(data) || typeof data.plans_globally_enabled !== 'boolean'
    || !isRecord(data.stats) || !isRecord(data.stats.tier_counts) || !isRecord(data.offers)
    || !Array.isArray(data.offers.starter) || !Array.isArray(data.offers.business) || !Array.isArray(data.offers.pro)
    || !['features', 'tiers', 'matrix', 'organizations', 'campaigns', 'audit', 'supported_quotas']
      .every(key => Array.isArray(data[key]))) {
    throw new CommercialError();
  }
  return data as unknown as Snapshot;
}

export async function readOrganizationRights(id: string): Promise<OrganizationRights> {
  const data = await rpc('get_commercial_organization_admin', { p_organization_id: id });
  if (!isRecord(data) || data.organization_id !== id || !Array.isArray(data.rights)) {
    throw new CommercialError();
  }
  return data as OrganizationRights;
}

export async function previewCommercialChange(change: CommercialChange): Promise<Preview> {
  const data = await rpc('preview_commercial_change_admin', { p_change: change });
  if (!isRecord(data) || typeof data.token !== 'string' || !Array.isArray(data.organizations)
    || !['organization_count', 'enabled_count', 'disabled_count', 'quota_changed_count']
      .every(key => typeof data[key] === 'number')) {
    throw new CommercialError();
  }
  return data as Preview;
}

export async function applyCommercialChange(change: CommercialChange, token: string, reason: string) {
  await rpc('apply_commercial_change_admin', { p_change: change, p_token: token, p_reason: reason });
}

export const modeLabels: Record<Mode, string> = {
  closed: 'Fermé',
  beta: 'Bêta privée',
  commercial: 'Commercial',
};

export const campaignActionLabels: Record<CampaignAction, string> = {
  allow: 'Accorder des fonctionnalités',
  deny: 'Suspendre des fonctionnalités',
  upgrade: 'Offrir les fonctionnalités d’une offre supérieure',
  quota_bonus: 'Accorder un bonus de quota',
};

export const categoryLabels: Record<string, string> = {
  quotes: 'Devis',
  ai: 'Intelligence artificielle',
  plans: 'Plans et métrés',
  profitability: 'Rentabilité',
  purchasing: 'Achats',
  libraries: 'Bibliothèques d’ouvrages',
  visualization: 'Visualisation 3D',
  chantier: 'Gestion de chantier',
  projects: 'Gestion de chantier',
  suppliers: 'Fournisseurs',
  inventory: 'Stocks',
  future_erp: 'Futurs modules ERP',
  erp: 'Futurs modules ERP',
};

export function nameOfOrganization(organization: Organization) {
  return organization.name || 'Entreprise sans nom';
}

export function nameOfFeature(features: Feature[], key: string) {
  return features.find(feature => feature.feature_key === key)?.name ?? key;
}

export function nameOfTier(tiers: Tier[], name: string | null) {
  if (!name) return 'Sans offre';
  return tiers.find(tier => tier.name === name)?.display_name ?? name;
}

export function groupFeatures(features: Feature[]) {
  const groups = new Map<string, Feature[]>();
  for (const feature of features) {
    const category = categoryLabels[feature.category] ?? feature.category;
    groups.set(category, [...(groups.get(category) ?? []), feature]);
  }
  return groups;
}

const parisZone = 'Europe/Paris';
const dateFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: parisZone, dateStyle: 'medium', timeStyle: 'short' });
const parisLocalDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: parisZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});
const durations = {
  '24h': 1,
  '3d': 3,
  '7d': 7,
  '14d': 14,
  '30d': 30,
};

export type Duration = keyof typeof durations | '3m' | 'custom' | 'permanent';
export type PeriodFields = { scheduled: boolean; starts: string; duration: Duration; ends: string };

export const durationLabels: Record<Duration, string> = {
  '24h': '24 heures',
  '3d': '3 jours',
  '7d': '7 jours',
  '14d': '14 jours',
  '30d': '30 jours',
  '3m': '3 mois',
  custom: 'Date de fin personnalisée',
  permanent: 'Sans expiration',
};

export function formatParis(value: string) {
  return dateFormat.format(new Date(value));
}

function parisInput(value: Date) {
  return parisLocalDate.format(value).replace(' ', 'T');
}

function parseParisInput(value: string) {
  const localClock = Date.parse(value + ':00Z');
  if (!Number.isFinite(localClock)) throw new Error('Choisissez une date et une heure valides à Paris.');
  const candidates = [1, 2]
    .map(hours => new Date(localClock - hours * 3_600_000))
    .filter(date => parisInput(date) === value);
  if (candidates.length !== 1) {
    throw new Error('Cette heure est inexistante ou ambiguë à Paris. Choisissez une autre heure.');
  }
  return candidates[0];
}

function threeMonthsLater(start: Date) {
  const [day, time] = parisInput(start).split('T');
  const [year, month, date] = day.split('-').map(Number);
  const targetMonth = month - 1 + 3;
  const lastDay = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate();
  const target = new Date(Date.UTC(year, targetMonth, Math.min(date, lastDay))).toISOString().slice(0, 10);
  return parseParisInput(target + 'T' + time);
}

export function initialPeriod(existing?: Period): PeriodFields {
  return {
    scheduled: !!existing?.starts_at,
    starts: existing?.starts_at ? parisInput(new Date(existing.starts_at)) : '',
    duration: existing?.expires_at ? 'custom' : 'permanent',
    ends: existing?.expires_at ? parisInput(new Date(existing.expires_at)) : '',
  };
}

export function buildPeriod(fields: PeriodFields, existing?: Period): Period {
  const now = new Date();
  const startsAt = fields.scheduled
    ? existing?.starts_at && fields.starts === parisInput(new Date(existing.starts_at))
      ? new Date(existing.starts_at)
      : parseParisInput(fields.starts)
    : now;
  const unchangedStart = !!existing?.starts_at && startsAt.toISOString() === new Date(existing.starts_at).toISOString();
  if (fields.scheduled && !unchangedStart && startsAt < now) {
    throw new Error('Choisissez une date de début future ou sélectionnez « Dès la confirmation ».');
  }

  let expiresAt: Date | null = null;
  switch (fields.duration) {
    case 'permanent':
      break;
    case 'custom':
      expiresAt = existing?.expires_at && fields.ends === parisInput(new Date(existing.expires_at))
        ? new Date(existing.expires_at)
        : parseParisInput(fields.ends);
      break;
    case '3m':
      expiresAt = threeMonthsLater(startsAt);
      break;
    default:
      expiresAt = new Date(startsAt.getTime() + durations[fields.duration] * 86_400_000);
  }

  if (expiresAt && (expiresAt <= startsAt || expiresAt <= now)) {
    throw new Error('La fin doit être dans le futur et après le début.');
  }
  return { starts_at: fields.scheduled || expiresAt || existing ? startsAt.toISOString() : null, expires_at: expiresAt?.toISOString() ?? null };
}

export function campaignStatus(campaign: Campaign, now: number) {
  if (campaign.revoked_at) return 'Révoqué';
  if (Date.parse(campaign.starts_at) > now) return 'Programmé';
  if (campaign.expires_at && Date.parse(campaign.expires_at) <= now) return 'Expiré';
  return 'En cours';
}
