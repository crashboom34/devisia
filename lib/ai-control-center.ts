export type RoutingMode = 'manual' | 'automatic' | 'economic' | 'performance';

export type AiCatalogCategory = 'operational' | 'specialized' | 'experimental' | 'archived';

export interface AiModelPreparationInput {
  model_id: string;
  display_name: string;
  availability: string;
  catalog_category: AiCatalogCategory;
  input_cost_usd_per_million: number | null;
  output_cost_usd_per_million: number | null;
  pricing_verified_at: string | null;
  metadata_source: string | null;
  context_window_tokens: number | null;
  max_output_tokens: number | null;
  supports_structured_outputs: boolean;
  supports_tools: boolean;
  supports_vision: boolean;
  supports_audio: boolean;
  reasoning_efforts: string[];
  last_discovered_at: string | null;
  provider_connection_status: string | null;
}

export interface AiModelPreparationRequest {
  structuredOutputs: boolean;
  tools: boolean;
  vision: boolean;
  audio: boolean;
}

export interface AiModelPreparationResult {
  ready: boolean;
  blockers: string[];
  verified: string[];
}

export const AI_CATALOG_CATEGORY_LABELS: Record<AiCatalogCategory, string> = {
  operational: 'Modèles opérationnels',
  specialized: 'Modèles spécialisés',
  experimental: 'Modèles expérimentaux',
  archived: 'Modèles archivés',
};

export const AI_ADMIN_HASH_TARGETS = {
  abonnements: { tab: 'plans', sectionId: 'abonnements' },
  modeles: { tab: 'models', sectionId: 'modeles' },
  consommation: { tab: 'usage', sectionId: 'consommation' },
  budgets: { tab: 'budgets', sectionId: 'budgets' },
  securite: { tab: 'budgets', sectionId: 'securite' },
  parametres: { tab: 'modes', sectionId: 'parametres' },
} as const;

export function isForbiddenAstra63Model(model: Pick<AiModelPreparationInput, 'model_id' | 'display_name'>): boolean {
  const identity = `${model.model_id} ${model.display_name}`.toLocaleLowerCase('en-US');
  return identity.includes('astra') && /(?:^|[^0-9])6[._/-]?3(?:[^0-9]|$)/.test(identity);
}

export function simulateModelPreparation(
  model: AiModelPreparationInput,
  requested: AiModelPreparationRequest,
): AiModelPreparationResult {
  const blockers: string[] = [];
  const verified: string[] = [];

  if (isForbiddenAstra63Model(model)) blockers.push('GPT-6.3 Astra n’est pas autorisé dans ce candidat.');

  if (model.catalog_category === 'archived') blockers.push('Le modèle est archivé. Reclassez-le avant toute activation.');
  else verified.push('Catégorie compatible avec une préparation');

  if (
    model.availability !== 'available'
    || !model.last_discovered_at
    || model.provider_connection_status !== 'connected'
  ) blockers.push('La disponibilité fournisseur n’est pas attestée par une synchronisation connectée.');
  else verified.push('Disponibilité fournisseur attestée');

  const hasVerifiedPricing = model.input_cost_usd_per_million !== null
    && model.input_cost_usd_per_million >= 0
    && model.output_cost_usd_per_million !== null
    && model.output_cost_usd_per_million >= 0
    && Boolean(model.pricing_verified_at)
    && Boolean(model.metadata_source?.match(/^https:\/\/\S+$/i));
  if (!hasVerifiedPricing) blockers.push('Tarifs, date ou source de métadonnées incomplets.');
  else verified.push('Tarifs datés et sourcés');

  if (!model.context_window_tokens || !model.max_output_tokens) blockers.push('Limites de contexte ou de sortie manquantes.');
  else verified.push('Limites techniques renseignées');

  const hasCapabilityProfile = model.supports_structured_outputs
    || model.supports_tools
    || model.supports_vision
    || model.supports_audio
    || model.reasoning_efforts.length > 0;
  if (!hasCapabilityProfile) blockers.push('Le profil de capacités n’est pas renseigné.');
  else verified.push('Profil de capacités renseigné');

  const capabilities: Array<[keyof AiModelPreparationRequest, keyof AiModelPreparationInput, string]> = [
    ['structuredOutputs', 'supports_structured_outputs', 'sorties structurées'],
    ['tools', 'supports_tools', 'outils'],
    ['vision', 'supports_vision', 'vision'],
    ['audio', 'supports_audio', 'audio'],
  ];
  for (const [requestKey, modelKey, label] of capabilities) {
    if (!requested[requestKey]) continue;
    if (!model[modelKey]) blockers.push(`Capacité requise absente : ${label}.`);
    else verified.push(`Capacité compatible : ${label}`);
  }

  return { ready: blockers.length === 0, blockers, verified };
}

export function modelActivationBlockers(model: AiModelPreparationInput): string[] {
  const preparation = simulateModelPreparation(model, {
    structuredOutputs: false,
    tools: false,
    vision: false,
    audio: false,
  });
  return [
    ...(model.catalog_category === 'operational'
      ? []
      : ['Classez le modèle comme opérationnel avant de l’activer.']),
    ...preparation.blockers,
  ];
}

export interface AiUsageEvent {
  id: string;
  organization_id: string | null;
  user_id: string | null;
  tier_id: string | null;
  feature_key: string;
  provider_key: string;
  model_id: string | null;
  request_id: string;
  status: string;
  input_tokens: number;
  output_tokens: number;
  cached_input_tokens: number;
  reasoning_tokens: number;
  estimated_cost_usd_micros: number;
  actual_cost_usd_micros: number | null;
  latency_ms: number | null;
  error_code: string | null;
  created_at: string;
}

export interface AiUsageSummary {
  requests: number;
  failures: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  reasoningTokens: number;
  estimatedCostUsdMicros: number;
  actualCostUsdMicros: number;
  actualCostCoverage: number;
  averageLatencyMs: number;
}

export interface AiUsageBreakdown {
  key: string;
  requests: number;
  estimatedCostUsdMicros: number;
  actualCostUsdMicros: number;
}

export interface EstimatedAiMargin {
  apiCostEur: number;
  marginEur: number;
  marginPercent: number | null;
}

export interface AiFailureDiagnostic {
  id: string;
  endpoint: string;
  created_at: string;
  correlationId: string;
  code: string;
}

export function parseAiFailureDiagnostic(row: {
  id: string;
  endpoint: string;
  created_at: string;
  error_message: string | null;
}): AiFailureDiagnostic | null {
  const match = /^AIREF:([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\|([a-z0-9_]{1,64})\|/i
    .exec(row.error_message || '');
  return match ? {
    id: row.id,
    endpoint: row.endpoint,
    created_at: row.created_at,
    correlationId: match[1],
    code: match[2],
  } : null;
}

const CSV_COLUMNS: Array<[keyof AiUsageEvent, string]> = [
  ['created_at', 'date'],
  ['request_id', 'request_id'],
  ['organization_id', 'organization_id'],
  ['user_id', 'user_id'],
  ['feature_key', 'feature'],
  ['provider_key', 'provider'],
  ['model_id', 'model_id'],
  ['status', 'status'],
  ['input_tokens', 'input_tokens'],
  ['output_tokens', 'output_tokens'],
  ['cached_input_tokens', 'cached_input_tokens'],
  ['reasoning_tokens', 'reasoning_tokens'],
  ['estimated_cost_usd_micros', 'estimated_cost_usd_micros'],
  ['actual_cost_usd_micros', 'actual_cost_usd_micros'],
  ['latency_ms', 'latency_ms'],
  ['error_code', 'error_code'],
];

export function summarizeAiUsage(events: AiUsageEvent[]): AiUsageSummary {
  const withLatency = events.filter((event) => event.latency_ms !== null);
  const withActualCost = events.filter((event) => event.actual_cost_usd_micros !== null);

  return {
    requests: events.length,
    failures: events.filter((event) => event.status !== 'success').length,
    inputTokens: events.reduce((total, event) => total + event.input_tokens, 0),
    outputTokens: events.reduce((total, event) => total + event.output_tokens, 0),
    cachedInputTokens: events.reduce((total, event) => total + event.cached_input_tokens, 0),
    reasoningTokens: events.reduce((total, event) => total + event.reasoning_tokens, 0),
    estimatedCostUsdMicros: events.reduce(
      (total, event) => total + event.estimated_cost_usd_micros,
      0,
    ),
    actualCostUsdMicros: withActualCost.reduce(
      (total, event) => total + (event.actual_cost_usd_micros ?? 0),
      0,
    ),
    actualCostCoverage: events.length === 0 ? 0 : withActualCost.length / events.length,
    averageLatencyMs: withLatency.length === 0
      ? 0
      : Math.round(
          withLatency.reduce((total, event) => total + (event.latency_ms ?? 0), 0)
          / withLatency.length,
        ),
  };
}

export function groupAiUsage(
  events: AiUsageEvent[],
  selectKey: (event: AiUsageEvent) => string | null,
): AiUsageBreakdown[] {
  const grouped = new Map<string, AiUsageBreakdown>();
  for (const event of events) {
    const key = selectKey(event) ?? 'Non renseigné';
    const current = grouped.get(key) ?? {
      key,
      requests: 0,
      estimatedCostUsdMicros: 0,
      actualCostUsdMicros: 0,
    };
    current.requests += 1;
    current.estimatedCostUsdMicros += event.estimated_cost_usd_micros;
    current.actualCostUsdMicros += event.actual_cost_usd_micros ?? 0;
    grouped.set(key, current);
  }
  return Array.from(grouped.values()).sort(
    (left, right) => right.estimatedCostUsdMicros - left.estimatedCostUsdMicros,
  );
}

function safeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const escapedFormula = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${escapedFormula.replaceAll('"', '""')}"`;
}

export function createAiUsageCsv(events: AiUsageEvent[]): string {
  const header = CSV_COLUMNS.map(([, label]) => safeCsvCell(label)).join(',');
  const rows = events.map((event) => (
    CSV_COLUMNS.map(([key]) => safeCsvCell(event[key])).join(',')
  ));

  return [header, ...rows].join('\r\n');
}

export function usdMicrosToInput(value: number | null | undefined): string {
  return ((value ?? 0) / 1_000_000).toFixed(6).replace(/\.?0+$/, '');
}

export function usdInputToMicros(value: string): number | null {
  const amount = Number(value.replace(',', '.'));
  if (!Number.isFinite(amount) || amount < 0) return null;
  return Math.round(amount * 1_000_000);
}

export function estimateAiMargin({ revenueEur, apiCostUsdMicros, usdPerEur, fxDate }: {
  revenueEur: number;
  apiCostUsdMicros: number;
  usdPerEur: number | null;
  fxDate: string;
}): EstimatedAiMargin | null {
  if (
    !Number.isFinite(revenueEur) || revenueEur < 0 ||
    !Number.isFinite(apiCostUsdMicros) || apiCostUsdMicros < 0 ||
    usdPerEur === null || !Number.isFinite(usdPerEur) || usdPerEur <= 0 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(fxDate)
  ) return null;

  const apiCostEur = (apiCostUsdMicros / 1_000_000) / usdPerEur;
  const marginEur = revenueEur - apiCostEur;
  return {
    apiCostEur,
    marginEur,
    marginPercent: revenueEur === 0 ? null : (marginEur / revenueEur) * 100,
  };
}

export const AI_FEATURE_LABELS: Record<string, string> = {
  quote_generation: 'Génération de devis',
  classification: 'Classification des travaux',
  document_extraction: 'Extraction de documents',
  plan_analysis: 'Analyse de plans',
  plan_page_review: 'Lecture des extraits de plans',
  plan_visual_pdf: 'Lecture visuelle PDF',
  plan_visual_image: 'Lecture visuelle PNG / JPEG',
  plan_local_ocr: 'OCR local',
  plan_auto_takeoff: 'Propositions automatiques de métrés',
  plan_cross_review: 'Analyse croisée',
  plan_bim_import: 'Import BIM',
  plan_vision: 'Analyse visuelle de plans',
  architectural_render: 'Illustrations architecturales',
  quantity_takeoff: 'Métrés assistés',
  cctp_analysis: 'Analyse de CCTP',
  material_research: 'Recherche de matériaux',
  supplier_quote_analysis: 'Analyse de devis fournisseurs',
  commercial_writing: 'Rédaction commerciale',
  quote_review: 'Contrôle technique du devis',
  profitability_analysis: 'Analyse de rentabilité',
  risk_analysis: 'Analyse des risques',
  assistant: 'Assistant conversationnel',
};

export const ROUTING_MODE_LABELS: Record<RoutingMode, string> = {
  manual: 'Manuel',
  automatic: 'Automatique',
  economic: 'Économique',
  performance: 'Performance',
};
