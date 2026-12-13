'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { PlanAnalysisEntitlements } from '@/components/PlanAnalysisEntitlements';
import { WorkspaceHeader } from '@/components/WorkspaceHeader';
import VisionReadiness from '@/components/admin/VisionReadiness';
import {
  Activity,
  AlertTriangle,
  Archive,
  Bot,
  CheckCircle2,
  CircleDollarSign,
  CloudCog,
  Download,
  Gauge,
  RefreshCw,
  Route,
  Save,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { supabase } from '@/lib/supabase';
import {
  AI_ADMIN_HASH_TARGETS,
  AI_CATALOG_CATEGORY_LABELS,
  AI_FEATURE_LABELS,
  ROUTING_MODE_LABELS,
  createAiUsageCsv,
  estimateAiMargin,
  groupAiUsage,
  modelActivationBlockers,
  parseAiFailureDiagnostic,
  simulateModelPreparation,
  summarizeAiUsage,
  usdInputToMicros,
  usdMicrosToInput,
  type AiUsageEvent,
  type AiUsageBreakdown,
  type AiFailureDiagnostic,
  type AiCatalogCategory,
  type AiModelPreparationRequest,
  type RoutingMode,
} from '@/lib/ai-control-center';
import {
  activeModelsAllowedForTier,
  canSelectCommercialDefault,
  commercialReferenceFor,
  policyConfigurationWarnings,
  tierConfigurationWarnings,
} from '@/lib/ai-commercial-policy';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface AiProvider {
  key: string;
  display_name: string;
  is_active: boolean;
  connection_status: 'unknown' | 'connected' | 'error' | 'disabled';
  last_checked_at: string | null;
  last_latency_ms: number | null;
  last_error_code: string | null;
}

interface AiModel {
  id: string;
  provider: string;
  model_id: string;
  display_name: string;
  description: string;
  is_active: boolean;
  availability: string;
  lifecycle_status: string;
  catalog_category: AiCatalogCategory;
  input_cost_usd_per_million: number;
  output_cost_usd_per_million: number;
  cached_input_cost_usd_per_million: number | null;
  supports_structured_outputs: boolean;
  supports_tools: boolean;
  supports_vision: boolean;
  supports_audio: boolean;
  reasoning_efforts: string[];
  context_window_tokens: number | null;
  max_output_tokens: number | null;
  pricing_verified_at: string | null;
  metadata_source: string | null;
  last_discovered_at: string | null;
}

interface SubscriptionTier {
  id: string;
  name: string;
  display_name: string;
  price_monthly: number;
  ai_model_id: string | null;
  ai_allowed_model_ids: string[];
  ai_premium_model_id: string | null;
  ai_max_reasoning_effort: string;
  ai_monthly_request_limit: number | null;
  ai_monthly_token_limit: number | null;
  ai_monthly_budget_usd_micros: number | null;
  ai_allow_manual_model: boolean;
}

interface TierEntitlementResult {
  id: string;
  name: string;
  display_name: string;
  price_monthly: number;
  ai_default_model_id: string | null;
  ai_premium_model_id: string | null;
  ai_max_reasoning_effort: string;
  ai_monthly_request_limit: number | null;
  ai_monthly_token_limit: number | null;
  ai_monthly_budget_usd_micros: number | null;
  ai_allow_manual_model: boolean;
  allowed_model_ids: string[];
}

interface PlanAiPolicy {
  id: string;
  tier_id: string;
  task_type: string;
  routing_mode: RoutingMode;
  primary_model_id: string;
  fallback_model_id: string | null;
  reasoning_effort: string;
  max_output_tokens: number;
  max_cost_usd_micros: number;
  enabled: boolean;
}

interface AiSystemSettings {
  id: boolean;
  emergency_stop: boolean;
  expose_model_names_to_clients: boolean;
  default_routing_mode: RoutingMode;
  updated_at: string;
}

interface AiBudgetLimit {
  id: string;
  scope_type: 'global' | 'organization' | 'tier' | 'user';
  organization_id: string | null;
  tier_id: string | null;
  user_id: string | null;
  monthly_limit_usd_micros: number;
  per_request_limit_usd_micros: number | null;
  alert_thresholds: number[];
  hard_stop: boolean;
  enabled: boolean;
}

interface NamedRecord {
  id: string;
  label: string;
}

interface AiBudgetReservation {
  tier_id: string;
  estimated_cost_usd_micros: number;
  estimated_tokens: number;
  status: 'reserved' | 'finalized';
  period_start: string;
}

interface StaleAiBudgetReservation extends AiBudgetReservation {
  id: string;
  request_id: string;
  feature_key: string;
  model_id: string;
  created_at: string;
  expires_at: string;
}

interface ReservationReconciliationDraft {
  resolution: 'confirmed_not_dispatched' | 'confirmed_observed';
  evidenceReference: string;
  usageStatus: 'success' | 'error' | 'timeout' | 'rate_limited' | 'cancelled';
  routingMode: RoutingMode;
  inputTokens: string;
  outputTokens: string;
  cachedInputTokens: string;
  reasoningTokens: string;
  actualCostUsd: string;
}

interface ConnectionResult {
  ok: boolean;
  provider: string;
  configured: boolean;
  latencyMs: number;
  checkedAt: string;
  projectConfigured: boolean;
  projectId?: string;
  organizationConfigured: boolean;
  errorCode?: string;
}

type DiagnosticProvider = 'openai' | 'openrouter';

const EMPTY_SETTINGS: AiSystemSettings = {
  id: true,
  emergency_stop: false,
  expose_model_names_to_clients: false,
  default_routing_mode: 'automatic',
  updated_at: '',
};

const EMPTY_RECONCILIATION: ReservationReconciliationDraft = {
  resolution: 'confirmed_not_dispatched',
  evidenceReference: '',
  usageStatus: 'success',
  routingMode: 'automatic',
  inputTokens: '0',
  outputTokens: '0',
  cachedInputTokens: '0',
  reasoningTokens: '0',
  actualCostUsd: '0',
};

function formatUsdMicros(value: number | null | undefined): string {
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  }).format((value ?? 0) / 1_000_000);
}

function formatEur(value: number): string {
  return value.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
}

function formatDate(value: string | null | undefined): string {
  return value
    ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
    : 'Jamais';
}

function connectionBadge(status: AiProvider['connection_status']) {
  const labels = { unknown: 'Non vérifiée', connected: 'Connectée', error: 'Erreur', disabled: 'Désactivée' };
  const className = status === 'connected'
    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700'
    : status === 'error'
      ? 'border-red-500/30 bg-red-500/10 text-red-700'
      : '';
  return <Badge variant="outline" className={className}>{labels[status]}</Badge>;
}

export default function AiControlCenterPage() {
  const { loading } = useAuthGuard({ requireSuperAdmin: true });
  const [providers, setProviders] = useState<AiProvider[]>([]);
  const [models, setModels] = useState<AiModel[]>([]);
  const [savedModels, setSavedModels] = useState<AiModel[]>([]);
  const [catalogPage, setCatalogPage] = useState(0);
  const [tiers, setTiers] = useState<SubscriptionTier[]>([]);
  const [policies, setPolicies] = useState<PlanAiPolicy[]>([]);
  const [usage, setUsage] = useState<AiUsageEvent[]>([]);
  const [budgets, setBudgets] = useState<AiBudgetLimit[]>([]);
  const [organizations, setOrganizations] = useState<NamedRecord[]>([]);
  const [users, setUsers] = useState<NamedRecord[]>([]);
  const [activeSubscriptions, setActiveSubscriptions] = useState<Array<{ tier_id: string }>>([]);
  const [reservations, setReservations] = useState<AiBudgetReservation[]>([]);
  const [staleReservations, setStaleReservations] = useState<StaleAiBudgetReservation[]>([]);
  const [reconciliationDrafts, setReconciliationDrafts] = useState<Record<string, ReservationReconciliationDraft>>({});
  const [budgetDraft, setBudgetDraft] = useState({
    scopeType: 'organization' as 'organization' | 'tier' | 'user',
    subjectId: '',
    monthlyUsd: '10',
    perRequestUsd: '0.50',
  });
  const [policyDraft, setPolicyDraft] = useState({
    tierId: '',
    taskType: 'quote_generation',
    routingMode: 'automatic' as RoutingMode,
    primaryModelId: '',
    fallbackModelId: '',
    reasoningEffort: 'low',
    maxOutputTokens: 4096,
    maxCostUsd: '0.25',
  });
  const [settings, setSettings] = useState<AiSystemSettings>(EMPTY_SETTINGS);
  const [connectionResult, setConnectionResult] = useState<ConnectionResult | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [failureDiagnostics, setFailureDiagnostics] = useState<AiFailureDiagnostic[]>([]);
  const [diagnosticLoadError, setDiagnosticLoadError] = useState(false);
  const [usagePeriod, setUsagePeriod] = useState('30');
  const [usagePage, setUsagePage] = useState(0);
  const [usageReferenceTime, setUsageReferenceTime] = useState(0);
  const [fxUsdPerEurInput, setFxUsdPerEurInput] = useState('');
  const [fxDate, setFxDate] = useState('');
  const [activeTab, setActiveTab] = useState('connections');
  const [modelSearch, setModelSearch] = useState('');
  const [modelCategoryFilter, setModelCategoryFilter] = useState<'relevant' | AiCatalogCategory>('relevant');
  const [preparationModelId, setPreparationModelId] = useState('');
  const [preparationRequest, setPreparationRequest] = useState<AiModelPreparationRequest>({
    structuredOutputs: true,
    tools: false,
    vision: false,
    audio: false,
  });
  const [newModelDraft, setNewModelDraft] = useState({
    provider: 'openai' as 'openai' | 'openrouter' | 'anthropic',
    modelId: '',
    displayName: '',
  });
  const [persistedActiveModelIds, setPersistedActiveModelIds] = useState<Set<string>>(new Set());

  const loadData = useCallback(async () => {
    setLoadError(null);
    const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
    const results = await Promise.all([
      supabase.from('ai_providers').select('key,display_name,is_active,connection_status,last_checked_at,last_latency_ms,last_error_code').order('display_name'),
      supabase.from('ai_models').select('id,provider,model_id,display_name,description,is_active,availability,lifecycle_status,catalog_category,input_cost_usd_per_million,cached_input_cost_usd_per_million,output_cost_usd_per_million,supports_structured_outputs,supports_tools,supports_vision,supports_audio,reasoning_efforts,context_window_tokens,max_output_tokens,pricing_verified_at,metadata_source,last_discovered_at').order('display_name'),
      supabase.rpc('admin_list_ai_tier_entitlements'),
      supabase.from('plan_ai_policies').select('id,tier_id,task_type,routing_mode,primary_model_id,fallback_model_id,reasoning_effort,max_output_tokens,max_cost_usd_micros,enabled').order('task_type'),
      supabase.from('ai_system_settings').select('id,emergency_stop,expose_model_names_to_clients,default_routing_mode,updated_at').eq('id', true).maybeSingle(),
      supabase.from('ai_budget_limits').select('id,scope_type,organization_id,tier_id,user_id,monthly_limit_usd_micros,per_request_limit_usd_micros,alert_thresholds,hard_stop,enabled').order('scope_type'),
      supabase.from('organizations').select('id,name').order('name'),
      supabase.from('profiles').select('id,email').order('email'),
      supabase.from('user_subscriptions').select('tier_id').eq('status', 'active'),
    ]);

    const firstError = results.find((result) => result.error)?.error;
    if (firstError) {
      setLoadError('Le centre IA est indisponible. Vérifiez que la migration V1 a été appliquée.');
      console.error('AI Control Center load failed:', firstError.code);
      return;
    }

    const loadedProviders = (results[0].data ?? []) as AiProvider[];
    const loadedModels = (results[1].data ?? []) as AiModel[];
    setProviders(loadedProviders);
    setModels(loadedModels);
    setSavedModels(loadedModels);
    setPersistedActiveModelIds(new Set(loadedModels.filter((model) => model.is_active).map((model) => model.id)));
    setTiers(((results[2].data ?? []) as TierEntitlementResult[]).map((tier) => ({
      ...tier,
      ai_model_id: tier.ai_default_model_id,
      ai_allowed_model_ids: tier.allowed_model_ids,
    })));
    setPolicies((results[3].data ?? []) as PlanAiPolicy[]);
    setSettings((results[4].data as AiSystemSettings | null) ?? EMPTY_SETTINGS);
    setBudgets((results[5].data ?? []) as AiBudgetLimit[]);
    setOrganizations(((results[6].data ?? []) as Array<{ id: string; name: string }>).map((item) => ({ id: item.id, label: item.name })));
    setUsers(((results[7].data ?? []) as Array<{ id: string; email: string }>).map((item) => ({ id: item.id, label: item.email })));
    setActiveSubscriptions((results[8].data ?? []) as Array<{ tier_id: string }>);

    const usageRows: AiUsageEvent[] = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await supabase.from('ai_usage_events')
        .select('id,request_id,organization_id,user_id,tier_id,feature_key,routing_mode,provider_key,model_id,status,input_tokens,output_tokens,cached_input_tokens,reasoning_tokens,total_tokens,estimated_cost_usd_micros,actual_cost_usd_micros,latency_ms,error_code,created_at')
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .range(from, from + pageSize - 1);
      if (error) {
        setLoadError('Les données FinOps n’ont pas pu être chargées.');
        console.error('AI usage load failed:', error.code);
        return;
      }
      usageRows.push(...((data ?? []) as AiUsageEvent[]));
      if ((data?.length ?? 0) < pageSize) break;
    }
    setUsage(usageRows);
    setUsageReferenceTime(Date.now());

    const { data: diagnosticRows, error: diagnosticError } = await supabase.from('api_usage_logs')
      .select('id,endpoint,error_message,created_at')
      .eq('status', 'error')
      .like('error_message', 'AIREF:%')
      .order('created_at', { ascending: false })
      .limit(50);
    setDiagnosticLoadError(Boolean(diagnosticError));
    setFailureDiagnostics(diagnosticError ? [] : (diagnosticRows ?? [])
      .map((row) => parseAiFailureDiagnostic(row))
      .filter((row): row is AiFailureDiagnostic => row !== null));

    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
    const { data: reservationRows, error: reservationError } = await supabase.from('ai_budget_reservations')
      .select('tier_id,estimated_cost_usd_micros,estimated_tokens,status,period_start')
      .eq('period_start', monthStart)
      .in('status', ['reserved', 'finalized']);
    if (reservationError) {
      setLoadError('Les réservations de budget n’ont pas pu être chargées.');
      console.error('AI reservations load failed:', reservationError.code);
      return;
    }
    setReservations((reservationRows ?? []) as AiBudgetReservation[]);

    const staleRows: StaleAiBudgetReservation[] = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await supabase.from('ai_budget_reservations')
        .select('id,request_id,tier_id,feature_key,model_id,estimated_cost_usd_micros,estimated_tokens,status,period_start,created_at,expires_at')
        .eq('status', 'reserved')
        .lte('expires_at', new Date().toISOString())
        .order('expires_at', { ascending: true })
        .range(from, from + pageSize - 1);
      if (error) {
        setLoadError('Les réservations expirées n’ont pas pu être chargées.');
        console.error('Stale AI reservations load failed:', error.code);
        return;
      }
      staleRows.push(...((data ?? []) as StaleAiBudgetReservation[]));
      if ((data?.length ?? 0) < pageSize) break;
    }
    setStaleReservations(staleRows);
  }, []);

  useEffect(() => {
    if (!loading) void loadData();
  }, [loadData, loading]);

  useEffect(() => {
    const activateHashTarget = () => {
      const key = window.location.hash.slice(1) as keyof typeof AI_ADMIN_HASH_TARGETS;
      const target = Object.hasOwn(AI_ADMIN_HASH_TARGETS, key) && AI_ADMIN_HASH_TARGETS[key];
      if (target) setActiveTab(target.tab);
    };
    activateHashTarget();
    window.addEventListener('hashchange', activateHashTarget);
    return () => window.removeEventListener('hashchange', activateHashTarget);
  }, []);

  useEffect(() => {
    if (loading) return;
    const key = window.location.hash.slice(1) as keyof typeof AI_ADMIN_HASH_TARGETS;
    const target = Object.hasOwn(AI_ADMIN_HASH_TARGETS, key) && AI_ADMIN_HASH_TARGETS[key];
    if (!target || target.tab !== activeTab) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(target.sectionId)?.scrollIntoView({ block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeTab, loading]);

  const activeModels = useMemo(
    () => savedModels.filter((model) => model.is_active && model.availability === 'available'),
    [savedModels],
  );
  const matchingModels = useMemo(() => {
    const query = modelSearch.trim().toLocaleLowerCase('fr-FR');
    // Keep an edited model visible until the persisted category or name actually changes.
    return savedModels.filter((model) => {
      const categoryMatches = modelCategoryFilter === 'relevant'
        ? Boolean(commercialReferenceFor(model)) && model.catalog_category !== 'archived'
        : model.catalog_category === modelCategoryFilter;
      const searchMatches = !query || [model.display_name, model.model_id, model.provider]
        .some((value) => value.toLocaleLowerCase('fr-FR').includes(query));
      return categoryMatches && searchMatches;
    });
  }, [modelCategoryFilter, modelSearch, savedModels]);
  const catalogPages = Math.max(1, Math.ceil(matchingModels.length / 6));
  const pageIndex = Math.min(catalogPage, catalogPages - 1);
  const visibleModels = matchingModels.slice(pageIndex * 6, (pageIndex + 1) * 6)
    .map((saved) => models.find((draft) => draft.id === saved.id) ?? saved);
  const catalogCounts = useMemo(() => Object.fromEntries(
    (Object.keys(AI_CATALOG_CATEGORY_LABELS) as AiCatalogCategory[])
      .map((category) => [category, savedModels.filter((model) => model.catalog_category === category).length]),
  ) as Record<AiCatalogCategory, number>, [savedModels]);
  const preparationModel = models.find((model) => model.id === preparationModelId) ?? null;
  const preparationResult = preparationModel
    ? simulateModelPreparation({
        ...preparationModel,
        provider_connection_status: providers.find((provider) => provider.key === preparationModel.provider)?.connection_status ?? null,
      }, preparationRequest)
    : null;
  const tierWarnings = useMemo(
    () => new Map(tiers.map((tier) => [tier.id, tierConfigurationWarnings(tier, models)])),
    [models, tiers],
  );
  const policyWarnings = useMemo(
    () => new Map(policies.map((policy) => [
      policy.id,
      policyConfigurationWarnings(policy, tiers.find((tier) => tier.id === policy.tier_id), models),
    ])),
    [models, policies, tiers],
  );
  const configurationWarningCount = Array.from(tierWarnings.values()).concat(Array.from(policyWarnings.values()))
    .filter((warnings) => warnings.length > 0).length;

  const filteredUsage = useMemo(() => {
    const since = usageReferenceTime - Number(usagePeriod) * 86_400_000;
    return usage.filter((event) => new Date(event.created_at).getTime() >= since);
  }, [usage, usagePeriod, usageReferenceTime]);

  const usageSummary = useMemo(() => summarizeAiUsage(filteredUsage), [filteredUsage]);
  const usagePageSize = 50;
  const usagePageCount = Math.max(1, Math.ceil(filteredUsage.length / usagePageSize));
  const visibleUsage = filteredUsage.slice(usagePage * usagePageSize, (usagePage + 1) * usagePageSize);
  const usageByFeature = useMemo(
    () => groupAiUsage(filteredUsage, (event) => AI_FEATURE_LABELS[event.feature_key] ?? event.feature_key),
    [filteredUsage],
  );
  const usageByModel = useMemo(
    () => groupAiUsage(filteredUsage, (event) => models.find((model) => model.id === event.model_id)?.display_name ?? event.model_id),
    [filteredUsage, models],
  );
  const usageByOrganization = useMemo(
    () => groupAiUsage(filteredUsage, (event) => organizations.find((organization) => organization.id === event.organization_id)?.label ?? event.organization_id),
    [filteredUsage, organizations],
  );
  const usageByUser = useMemo(
    () => groupAiUsage(filteredUsage, (event) => users.find((user) => user.id === event.user_id)?.label ?? event.user_id),
    [filteredUsage, users],
  );
  const usageByTier = useMemo(
    () => groupAiUsage(filteredUsage, (event) => tiers.find((tier) => tier.id === event.tier_id)?.display_name ?? event.tier_id),
    [filteredUsage, tiers],
  );
  const monthStartTimestamp = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1);
  const monthlyUsage = useMemo(
    () => usage.filter((event) => new Date(event.created_at).getTime() >= monthStartTimestamp),
    [monthStartTimestamp, usage],
  );
  const planEconomics = useMemo(() => tiers.map((tier) => {
    const subscriptions = activeSubscriptions.filter((subscription) => subscription.tier_id === tier.id).length;
    const apiCostUsdMicros = monthlyUsage
      .filter((event) => event.tier_id === tier.id)
      .reduce((total, event) => total + (event.actual_cost_usd_micros ?? event.estimated_cost_usd_micros), 0);
    const monthlyRevenueEur = subscriptions * Number(tier.price_monthly);
    return {
      key: tier.display_name,
      subscriptions,
      monthlyRevenueEur,
      apiCostUsdMicros,
    };
  }), [activeSubscriptions, monthlyUsage, tiers]);
  const parsedFxRate = Number(fxUsdPerEurInput.replace(',', '.'));
  const fxUsdPerEur = Number.isFinite(parsedFxRate) && parsedFxRate > 0 ? parsedFxRate : null;
  const monthlyAppliedCostMicros = monthlyUsage.reduce(
    (total, event) => total + (event.actual_cost_usd_micros ?? event.estimated_cost_usd_micros),
    0,
  );
  const currentMonthHoldMicros = reservations
    .filter((reservation) => reservation.status === 'reserved')
    .reduce((total, reservation) => total + reservation.estimated_cost_usd_micros, 0);
  const globalBudget = budgets.find((budget) => budget.scope_type === 'global');
  const budgetPercent = (globalBudget?.monthly_limit_usd_micros ?? 0) > 0
    ? Math.min(100, ((monthlyAppliedCostMicros + currentMonthHoldMicros) / (globalBudget?.monthly_limit_usd_micros ?? 1)) * 100)
    : 0;
  const quoteUsage = usageByFeature.find((row) => row.key === AI_FEATURE_LABELS.quote_generation);
  const averageQuoteCost = quoteUsage && quoteUsage.requests > 0
    ? quoteUsage.estimatedCostUsdMicros / quoteUsage.requests
    : 0;
  const organizationCount = new Set(filteredUsage.map((event) => event.organization_id).filter(Boolean)).size;
  const averageOrganizationCost = organizationCount > 0
    ? usageSummary.estimatedCostUsdMicros / organizationCount
    : 0;

  async function invokeConnectionAction(action: 'test_connection' | 'sync_models', provider: DiagnosticProvider = 'openai') {
    setBusyAction(`${action}:${provider}`);
    const { data, error } = await supabase.functions.invoke('admin-ai-control', { body: { action, provider } });
    setBusyAction(null);

    if (error || !data?.ok) {
      let errorCode = typeof data?.errorCode === 'string' ? data.errorCode : null;
      const context = error && typeof error === 'object' && 'context' in error ? error.context : null;
      if (!errorCode && context instanceof Response) {
        const payload = await context.clone().json().catch(() => null) as { errorCode?: string } | null;
        errorCode = payload?.errorCode ?? null;
      }
      const detail = errorCode === 'permission_denied'
        ? 'Le projet OpenAI refuse l’accès à la liste des modèles.'
        : errorCode === 'provider_not_configured'
          ? 'La clé OpenAI serveur n’est pas configurée.'
          : errorCode === 'rate_limited'
            ? 'OpenAI limite temporairement les requêtes.'
            : action === 'test_connection'
              ? 'Test de connexion échoué.'
              : 'Synchronisation échouée.';
      toast.error(`${provider === 'openai' ? 'OpenAI' : 'OpenRouter'} · ${detail}`);
      await loadData();
      return;
    }

    if (action === 'test_connection') {
      setConnectionResult(data as ConnectionResult);
      toast.success(`Connexion ${provider === 'openai' ? 'OpenAI' : 'OpenRouter'} vérifiée`);
    } else {
      toast.success(`${data.updated ?? 0} modèle(s) actualisé(s)`);
    }
    await loadData();
  }

  async function saveModel(model: AiModel) {
    if (model.catalog_category === 'archived' && model.is_active) {
      toast.error('Désactivez explicitement le modèle avant de l’archiver. Aucun changement automatique n’a été appliqué.');
      return;
    }
    const isActivation = model.is_active && !persistedActiveModelIds.has(model.id);
    if (isActivation) {
      const blockers = modelActivationBlockers({
        ...model,
        provider_connection_status: providers.find((provider) => provider.key === model.provider)?.connection_status ?? null,
      });
      if (blockers.length > 0) {
        setPreparationModelId(model.id);
        toast.error(blockers[0]);
        return;
      }
    }
    setBusyAction(`model:${model.id}`);
    const { error } = await supabase.from('ai_models').update({
      is_active: model.is_active,
      input_cost_usd_per_million: model.input_cost_usd_per_million,
      output_cost_usd_per_million: model.output_cost_usd_per_million,
      cached_input_cost_usd_per_million: model.cached_input_cost_usd_per_million,
      pricing_verified_at: model.pricing_verified_at,
      display_name: model.display_name,
      description: model.description,
      lifecycle_status: model.lifecycle_status,
      catalog_category: model.catalog_category,
      supports_structured_outputs: model.supports_structured_outputs,
      supports_tools: model.supports_tools,
      supports_vision: model.supports_vision,
      supports_audio: model.supports_audio,
      reasoning_efforts: model.reasoning_efforts,
      context_window_tokens: model.context_window_tokens,
      max_output_tokens: model.max_output_tokens,
      metadata_source: model.metadata_source,
    }).eq('id', model.id);
    setBusyAction(null);
    if (error) {
      toast.error(error.code === '23514'
        ? 'Activation refusée par le serveur : vérifiez la disponibilité, les métadonnées, les tarifs et les capacités.'
        : 'Modèle non enregistré');
    } else {
      setSavedModels((current) => current.map((item) => item.id === model.id ? model : item));
      setPersistedActiveModelIds((current) => {
        const next = new Set(current);
        if (model.is_active) next.add(model.id);
        else next.delete(model.id);
        return next;
      });
      toast.success('Modèle enregistré');
    }
  }

  function patchModel(modelId: string, patch: Partial<AiModel>) {
    setModels((current) => current.map((item) => item.id === modelId ? { ...item, ...patch } : item));
  }

  function changeModelActivity(model: AiModel, checked: boolean) {
    if (!checked || persistedActiveModelIds.has(model.id)) {
      patchModel(model.id, { is_active: checked });
      return;
    }
    const blockers = modelActivationBlockers({
      ...model,
      provider_connection_status: providers.find((provider) => provider.key === model.provider)?.connection_status ?? null,
    });
    if (blockers.length > 0) {
      setPreparationModelId(model.id);
      toast.error(blockers[0]);
      return;
    }
    patchModel(model.id, { is_active: true });
  }

  async function createCatalogModel() {
    const modelId = newModelDraft.modelId.trim();
    const displayName = newModelDraft.displayName.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{1,199}$/.test(modelId) || displayName.length < 2 || displayName.length > 100) {
      toast.error('Renseignez un identifiant fournisseur sûr et un nom de 2 à 100 caractères.');
      return;
    }
    setBusyAction('create-model');
    const { error } = await supabase.from('ai_models').insert({
      provider: newModelDraft.provider,
      model_id: modelId,
      display_name: displayName,
      description: 'Entrée administrateur à qualifier avant toute activation.',
      is_active: false,
      lifecycle_status: 'stable',
      catalog_category: 'experimental',
    });
    setBusyAction(null);
    if (error) {
      toast.error(error.code === '23505' ? 'Ce modèle existe déjà dans le catalogue.' : 'Le modèle n’a pas été ajouté.');
      return;
    }
    setNewModelDraft((current) => ({ ...current, modelId: '', displayName: '' }));
    toast.success('Modèle ajouté inactif au catalogue expérimental');
    await loadData();
  }

  async function toggleProvider(provider: AiProvider, isActive: boolean) {
    setBusyAction(`provider:${provider.key}`);
    const { error } = await supabase.from('ai_providers').update({
      is_active: isActive,
      connection_status: isActive ? 'unknown' : 'disabled',
    }).eq('key', provider.key);
    setBusyAction(null);
    if (error) {
      toast.error('Fournisseur non enregistré');
      return;
    }
    setProviders((current) => current.map((item) => item.key === provider.key
      ? { ...item, is_active: isActive, connection_status: isActive ? 'unknown' : 'disabled' }
      : item));
    toast.success(`${provider.display_name} ${isActive ? 'activé' : 'désactivé'}`);
  }

  async function saveTier(tier: SubscriptionTier) {
    setBusyAction(`tier:${tier.id}`);
    const selectedModelIds = Array.from(new Set([
      ...(tier.ai_allowed_model_ids ?? []),
      ...(tier.ai_model_id ? [tier.ai_model_id] : []),
      ...(tier.ai_premium_model_id ? [tier.ai_premium_model_id] : []),
    ]));
    const { error } = await supabase.rpc('admin_update_tier_ai_entitlements', {
      p_tier_id: tier.id,
      p_default_model_id: tier.ai_model_id,
      p_premium_model_id: tier.ai_premium_model_id,
      p_allowed_model_ids: selectedModelIds,
      p_max_reasoning: tier.ai_max_reasoning_effort,
      p_request_limit: tier.ai_monthly_request_limit,
      p_token_limit: tier.ai_monthly_token_limit,
      p_budget_usd_micros: tier.ai_monthly_budget_usd_micros,
      p_allow_manual: tier.ai_allow_manual_model,
    });
    setBusyAction(null);
    if (error) {
      toast.error('Droits du plan non enregistrés. Vérifiez que les modèles sont actifs et disponibles.');
      return;
    }
    toast.success(`Plan ${tier.display_name} enregistré`);
    await loadData();
  }

  async function savePolicy(policy: PlanAiPolicy) {
    const blockingWarning = policyConfigurationWarnings(
      policy,
      tiers.find((tier) => tier.id === policy.tier_id),
      models,
    ).find((warning) => warning.includes('n’est pas autorisé') || warning.includes('inactif ou indisponible'));
    if (blockingWarning) {
      toast.error(blockingWarning);
      return;
    }
    setBusyAction(`policy:${policy.id}`);
    const { error } = await supabase.from('plan_ai_policies').update({
      routing_mode: policy.routing_mode,
      primary_model_id: policy.primary_model_id,
      fallback_model_id: policy.fallback_model_id,
      reasoning_effort: policy.reasoning_effort,
      max_output_tokens: policy.max_output_tokens,
      max_cost_usd_micros: policy.max_cost_usd_micros,
      enabled: policy.enabled,
    }).eq('id', policy.id);
    setBusyAction(null);
    if (error) toast.error('Règle non enregistrée');
    else toast.success('Règle de routage enregistrée');
  }

  async function createPolicy() {
    const maxCost = usdInputToMicros(policyDraft.maxCostUsd);
    if (!policyDraft.tierId || !policyDraft.taskType || !policyDraft.primaryModelId || !maxCost) {
      toast.error('Renseignez le plan, la fonctionnalité, le modèle et le plafond');
      return;
    }
    const draftWarning = policyConfigurationWarnings({
      tier_id: policyDraft.tierId,
      primary_model_id: policyDraft.primaryModelId,
      fallback_model_id: policyDraft.fallbackModelId || null,
      enabled: true,
    }, tiers.find((tier) => tier.id === policyDraft.tierId), models)
      .find((warning) => warning.includes('n’est pas autorisé') || warning.includes('inactif ou indisponible'));
    if (draftWarning) {
      toast.error(draftWarning);
      return;
    }
    setBusyAction('create-policy');
    const { error } = await supabase.from('plan_ai_policies').insert({
      tier_id: policyDraft.tierId,
      task_type: policyDraft.taskType.trim().toLowerCase(),
      routing_mode: policyDraft.routingMode,
      primary_model_id: policyDraft.primaryModelId,
      fallback_model_id: policyDraft.fallbackModelId || null,
      reasoning_effort: policyDraft.reasoningEffort,
      max_output_tokens: policyDraft.maxOutputTokens,
      max_cost_usd_micros: maxCost,
      required_capabilities: {},
      enabled: true,
    });
    setBusyAction(null);
    if (error) {
      toast.error('Cette règle existe déjà ou contient une valeur invalide');
      return;
    }
    toast.success('Règle de routage ajoutée');
    await loadData();
  }

  async function saveSettings() {
    setBusyAction('settings');
    const { error } = await supabase.from('ai_system_settings').update({
      emergency_stop: settings.emergency_stop,
      expose_model_names_to_clients: settings.expose_model_names_to_clients,
      default_routing_mode: settings.default_routing_mode,
    }).eq('id', true);
    setBusyAction(null);
    if (error) toast.error('Paramètres non enregistrés');
    else toast.success('Paramètres IA enregistrés');
  }

  async function saveBudget(budget: AiBudgetLimit) {
    setBusyAction(`budget:${budget.id}`);
    const { error } = await supabase.from('ai_budget_limits').update({
      monthly_limit_usd_micros: budget.monthly_limit_usd_micros,
      per_request_limit_usd_micros: budget.per_request_limit_usd_micros,
      alert_thresholds: budget.alert_thresholds,
      hard_stop: budget.hard_stop,
      enabled: budget.enabled,
    }).eq('id', budget.id);
    setBusyAction(null);
    if (error) toast.error('Budget non enregistré');
    else toast.success('Budget enregistré');
  }

  async function createBudget() {
    const monthly = usdInputToMicros(budgetDraft.monthlyUsd);
    const perRequest = usdInputToMicros(budgetDraft.perRequestUsd);
    if (!budgetDraft.subjectId || monthly === null || monthly <= 0 || perRequest === null || perRequest <= 0) {
      toast.error('Renseignez un périmètre et des plafonds valides');
      return;
    }

    setBusyAction('create-budget');
    const { error } = await supabase.from('ai_budget_limits').insert({
      scope_type: budgetDraft.scopeType,
      organization_id: budgetDraft.scopeType === 'organization' ? budgetDraft.subjectId : null,
      tier_id: budgetDraft.scopeType === 'tier' ? budgetDraft.subjectId : null,
      user_id: budgetDraft.scopeType === 'user' ? budgetDraft.subjectId : null,
      monthly_limit_usd_micros: monthly,
      per_request_limit_usd_micros: perRequest,
      alert_thresholds: [50, 75, 90, 100],
      hard_stop: true,
      enabled: true,
    });
    setBusyAction(null);
    if (error) {
      toast.error('Ce plafond existe déjà ou n’est pas valide');
      return;
    }
    toast.success('Plafond ajouté');
    setBudgetDraft((current) => ({ ...current, subjectId: '' }));
    await loadData();
  }

  function updateReconciliationDraft(reservationId: string, patch: Partial<ReservationReconciliationDraft>) {
    setReconciliationDrafts((current) => ({
      ...current,
      [reservationId]: { ...(current[reservationId] ?? EMPTY_RECONCILIATION), ...patch },
    }));
  }

  async function reconcileStaleReservation(reservation: StaleAiBudgetReservation) {
    const draft = reconciliationDrafts[reservation.id] ?? EMPTY_RECONCILIATION;
    const evidence = draft.evidenceReference.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{2,199}$/.test(evidence)) {
      toast.error('La preuve doit contenir 3 à 200 caractères sûrs : lettres, chiffres, point, tiret, _, :, ou /.');
      return;
    }

    const tokenValues = [draft.inputTokens, draft.outputTokens, draft.cachedInputTokens, draft.reasoningTokens]
      .map((value) => Number(value));
    const actualCostMicros = usdInputToMicros(draft.actualCostUsd);
    if (draft.resolution === 'confirmed_observed' && (
      tokenValues.some((value) => !Number.isSafeInteger(value) || value < 0) ||
      tokenValues[2] > tokenValues[0] || tokenValues[3] > tokenValues[1] || actualCostMicros === null
    )) {
      toast.error('Renseignez un coût USD et des nombres entiers de tokens valides.');
      return;
    }

    setBusyAction(`reconcile:${reservation.id}`);
    const observed = draft.resolution === 'confirmed_observed';
    const { error } = await supabase.rpc('admin_reconcile_stale_ai_reservation', {
      p_reservation_id: reservation.id,
      p_resolution: draft.resolution,
      p_evidence_reference: evidence,
      p_usage_status: observed ? draft.usageStatus : null,
      p_routing_mode: observed ? draft.routingMode : 'automatic',
      p_input_tokens: observed ? tokenValues[0] : 0,
      p_output_tokens: observed ? tokenValues[1] : 0,
      p_cached_input_tokens: observed ? tokenValues[2] : 0,
      p_reasoning_tokens: observed ? tokenValues[3] : 0,
      p_actual_cost_usd_micros: observed ? actualCostMicros : null,
    });
    setBusyAction(null);
    if (error) {
      toast.error(error.code === '55000'
        ? 'Cette réservation n’est plus éligible. Actualisez la liste.'
        : 'Réconciliation refusée. La réservation reste bloquée sans modification.');
      return;
    }
    setReconciliationDrafts((current) => {
      const next = { ...current };
      delete next[reservation.id];
      return next;
    });
    toast.success(observed ? 'Usage confirmé et réservation finalisée' : 'Absence d’appel confirmée et réservation libérée');
    await loadData();
  }

  function exportUsage() {
    const blob = new Blob([createAiUsageCsv(filteredUsage)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `devizia-ia-consommation-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return <div className="min-h-screen grid place-items-center text-muted-foreground">Chargement du centre IA…</div>;
  }

  return (
    <div className="workspace min-h-screen bg-background text-foreground">
      <header className="top-0 z-20 border-b bg-card/95 backdrop-blur lg:sticky">
        <div className="container mx-auto max-w-7xl space-y-3 px-4 py-3">
          <div className="max-w-full overflow-x-auto [scrollbar-width:none]">
            <WorkspaceHeader space="ai" />
          </div>
          <div className="flex items-center gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <Sparkles className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h1 aria-label="Intelligence artificielle" className="text-lg font-bold leading-tight text-foreground sm:text-2xl">
                  <span className="sm:hidden">Centre IA</span>
                  <span className="hidden sm:inline">Intelligence artificielle</span>
                </h1>
                <p className="hidden text-sm text-muted-foreground sm:block">Connexions, routage, droits et maîtrise des coûts</p>
              </div>
            </div>
            <Button variant="outline" size="sm" aria-label="Actualiser le centre IA" onClick={() => void loadData()}>
              <RefreshCw className="h-4 w-4 sm:mr-2" /> <span className="hidden sm:inline">Actualiser</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="container mx-auto max-w-7xl px-4 py-6 sm:py-8">
        {loadError && (
          <Alert variant="destructive" className="mb-6">
            <ShieldAlert className="h-4 w-4" />
            <AlertTitle>Configuration incomplète</AlertTitle>
            <AlertDescription>{loadError}</AlertDescription>
          </Alert>
        )}

        {settings.emergency_stop && (
          <Alert variant="destructive" className="mb-6 border-red-500 bg-red-50">
            <ShieldAlert className="h-4 w-4" />
            <AlertTitle>Arrêt d’urgence actif</AlertTitle>
            <AlertDescription>Les nouveaux appels IA sont bloqués par le serveur.</AlertDescription>
          </Alert>
        )}

        {configurationWarningCount > 0 && (
          <Alert className="mb-6 border-amber-500/60 bg-amber-50 text-amber-950">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Configuration commerciale à vérifier</AlertTitle>
            <AlertDescription>
              {configurationWarningCount} abonnement(s) ou règle(s) s’écartent de la configuration commerciale initiale ou ne peuvent pas router vers un modèle disponible. Les détails figurent dans Abonnements et Routage.
            </AlertDescription>
          </Alert>
        )}

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid h-auto w-full grid-cols-2 gap-1 p-1 sm:grid-cols-4 lg:grid-cols-7">
            <TabsTrigger value="connections"><CloudCog className="mr-1.5 h-4 w-4" />Connexions</TabsTrigger>
            <TabsTrigger value="models"><Bot className="mr-1.5 h-4 w-4" />Modèles</TabsTrigger>
            <TabsTrigger value="plans"><SlidersHorizontal className="mr-1.5 h-4 w-4" />Abonnements</TabsTrigger>
            <TabsTrigger value="routing"><Route className="mr-1.5 h-4 w-4" />Routage</TabsTrigger>
            <TabsTrigger value="modes"><Gauge className="mr-1.5 h-4 w-4" />Modes</TabsTrigger>
            <TabsTrigger value="usage"><Activity className="mr-1.5 h-4 w-4" />Consommation</TabsTrigger>
            <TabsTrigger value="budgets"><CircleDollarSign className="mr-1.5 h-4 w-4" />Budgets</TabsTrigger>
          </TabsList>

          <TabsContent value="connections" className="space-y-4">
            <SectionHeading title="Connexions API" description="Les clés restent dans les secrets serveur. Leur valeur n’est jamais renvoyée au navigateur." />
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {providers.map((provider) => (
                <Card key={provider.key}>
                  <CardHeader>
                    <div className="flex items-start justify-between gap-3">
                      <div><CardTitle>{provider.display_name}</CardTitle><CardDescription>{provider.key}</CardDescription></div>
                      {connectionBadge(provider.connection_status)}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4 text-sm">
                    <dl className="grid grid-cols-2 gap-3">
                      <div><dt className="text-muted-foreground">Dernière vérification</dt><dd>{formatDate(provider.last_checked_at)}</dd></div>
                      <div><dt className="text-muted-foreground">Latence</dt><dd>{provider.last_latency_ms ? `${provider.last_latency_ms} ms` : '—'}</dd></div>
                    </dl>
                    <div className="flex items-center justify-between rounded-lg border p-3"><Label htmlFor={`provider-${provider.key}`}>Fournisseur actif</Label><Switch id={`provider-${provider.key}`} checked={provider.is_active} disabled={busyAction === `provider:${provider.key}`} onCheckedChange={(checked) => void toggleProvider(provider, checked)} /></div>
                    {provider.last_error_code && <p className="text-sm text-destructive">Code d’erreur {provider.last_error_code}</p>}
                    {(provider.key === 'openai' || provider.key === 'openrouter') && (
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" onClick={() => void invokeConnectionAction('test_connection', provider.key as DiagnosticProvider)} disabled={busyAction !== null}>
                          {busyAction === `test_connection:${provider.key}` && <RefreshCw className="mr-2 h-4 w-4 animate-spin" />}Tester la connexion
                        </Button>
                        {provider.key === 'openai' && <Button size="sm" variant="outline" onClick={() => void invokeConnectionAction('sync_models', 'openai')} disabled={busyAction !== null}>
                          Actualiser les modèles
                        </Button>}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
            {connectionResult && (
              <Alert>
                <CloudCog className="h-4 w-4" />
                <AlertTitle>Diagnostic {connectionResult.provider === 'openrouter' ? 'OpenRouter' : 'OpenAI'}</AlertTitle>
                <AlertDescription>
                  Clé {connectionResult.configured ? 'configurée' : 'non configurée'} · {connectionResult.latencyMs} ms · projet {connectionResult.projectId ?? (connectionResult.projectConfigured ? 'configuré' : 'non renseigné')} · organisation {connectionResult.organizationConfigured ? 'configurée' : 'non renseignée'} · {formatDate(connectionResult.checkedAt)}
                </AlertDescription>
              </Alert>
            )}
          </TabsContent>

          <TabsContent id="modeles" value="models" className="scroll-mt-32 space-y-4">
            <SectionHeading title="Catalogue des modèles" description="Le modèle par défaut de chaque offre est lu dans sa configuration enregistrée. La disponibilité du fournisseur est contrôlée séparément." />
            <VisionReadiness center="ai" />
            <div className="grid gap-3 sm:grid-cols-3" aria-label="Modèles par défaut">
              {['starter', 'business', 'pro'].map((name) => {
                const tier = tiers.find((item) => item.name === name);
                const model = savedModels.find((item) => item.id === tier?.ai_model_id);
                const valid = model && canSelectCommercialDefault(name, model) && tier?.ai_allowed_model_ids.includes(model.id);
                return (
                  <div key={name} className="rounded-xl border bg-card p-4">
                    <span className="text-sm font-medium capitalize text-muted-foreground">{tier?.display_name || name}</span>
                    <p className="mt-1 break-words text-lg font-semibold">{model?.display_name ?? 'Non configuré'}</p>
                    <p className="break-all font-mono text-xs text-muted-foreground">{model?.model_id}</p>
                    {!valid && <p className="mt-1 text-sm font-medium text-destructive">Configuration à vérifier</p>}
                  </div>
                );
              })}
            </div>
            <Alert>
              <Archive className="h-4 w-4" />
              <AlertTitle>Classement sans suppression</AlertTitle>
              <AlertDescription>Les archives restent consultables et conservent leurs usages historiques. Une synchronisation fournisseur ne peut pas réactiver un modèle archivé.</AlertDescription>
            </Alert>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {(Object.entries(AI_CATALOG_CATEGORY_LABELS) as Array<[AiCatalogCategory, string]>).map(([category, label]) => (
                <MetricCard key={category} label={label} value={String(catalogCounts[category])} detail={category === 'archived' ? 'Historique conservé' : 'Dans le catalogue'} />
              ))}
            </div>
            <Card>
              <CardHeader><CardTitle>Rechercher et filtrer</CardTitle><CardDescription>Les références commerciales apparaissent en premier. Choisissez une catégorie pour rechercher parmi les autres modèles ou les archives.</CardDescription></CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="model-search">Recherche</Label>
                  <div className="relative"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input id="model-search" className="pl-9" value={modelSearch} placeholder="Nom, identifiant ou fournisseur" onChange={(event) => { setCatalogPage(0); setModelSearch(event.target.value); }} /></div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="model-category">Catégorie du catalogue</Label>
                  <Select value={modelCategoryFilter} onValueChange={(value) => { setCatalogPage(0); setModelCategoryFilter(value as 'relevant' | AiCatalogCategory); }}>
                    <SelectTrigger id="model-category"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="relevant">Modèles pertinents</SelectItem>{(Object.entries(AI_CATALOG_CATEGORY_LABELS) as Array<[AiCatalogCategory, string]>).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Ajouter une entrée à qualifier</CardTitle><CardDescription>L’entrée est toujours créée inactive et expérimentale. Aucun routage commercial ni appel fournisseur n’est ajouté.</CardDescription></CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
                <div className="space-y-2"><Label>Fournisseur</Label><Select value={newModelDraft.provider} onValueChange={(provider) => setNewModelDraft((current) => ({ ...current, provider: provider as typeof current.provider }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="openai">OpenAI</SelectItem><SelectItem value="openrouter">OpenRouter</SelectItem><SelectItem value="anthropic">Anthropic</SelectItem></SelectContent></Select></div>
                <div className="space-y-2"><Label htmlFor="new-model-id">Identifiant fournisseur</Label><Input id="new-model-id" value={newModelDraft.modelId} placeholder="ex. gpt-x" onChange={(event) => setNewModelDraft((current) => ({ ...current, modelId: event.target.value }))} /></div>
                <div className="space-y-2"><Label htmlFor="new-model-name">Nom administrateur</Label><Input id="new-model-name" value={newModelDraft.displayName} onChange={(event) => setNewModelDraft((current) => ({ ...current, displayName: event.target.value }))} /></div>
                <Button onClick={() => void createCatalogModel()} disabled={busyAction === 'create-model'}>Ajouter inactif</Button>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Simuler la préparation d’un modèle</CardTitle><CardDescription>Contrôle local des métadonnées, tarifs, limites et capacités. Cette simulation n’active aucun modèle et ne change aucun droit commercial.</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2"><Label htmlFor="preparation-model">Modèle à vérifier</Label><Select value={preparationModelId} onValueChange={setPreparationModelId}><SelectTrigger id="preparation-model"><SelectValue placeholder="Sélectionner un modèle" /></SelectTrigger><SelectContent>{models.map((model) => <SelectItem key={model.id} value={model.id}>{model.display_name} · {model.model_id}</SelectItem>)}</SelectContent></Select></div>
                <fieldset className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"><legend className="mb-2 text-sm font-medium">Capacités requises</legend>{([['structuredOutputs', 'Sorties structurées'], ['tools', 'Outils'], ['vision', 'Vision'], ['audio', 'Audio']] as const).map(([field, label]) => <div key={field} className="flex items-center justify-between rounded-lg border p-3"><Label htmlFor={`prepare-${field}`}>{label}</Label><Switch id={`prepare-${field}`} checked={preparationRequest[field]} onCheckedChange={(checked) => setPreparationRequest((current) => ({ ...current, [field]: checked }))} /></div>)}</fieldset>
                {preparationResult && (
                  <Alert variant={preparationResult.ready ? 'default' : 'destructive'}>
                    {preparationResult.ready ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                    <AlertTitle>{preparationResult.ready ? 'Prêt pour une validation administrative' : 'Préparation incomplète'}</AlertTitle>
                    <AlertDescription><ul className="mt-2 list-disc space-y-1 pl-4">{preparationResult.verified.map((item) => <li key={item}>{item}</li>)}{preparationResult.blockers.map((item) => <li key={item}>{item}</li>)}</ul></AlertDescription>
                  </Alert>
                )}
              </CardContent>
            </Card>
            <div className="space-y-4">
              {matchingModels.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm text-muted-foreground" aria-live="polite">{matchingModels.length} modèle(s) · page {pageIndex + 1} sur {catalogPages}</span>
                  {catalogPages > 1 && <div className="flex gap-2">
                    <Button variant="outline" disabled={!pageIndex} onClick={() => setCatalogPage(pageIndex - 1)}>Précédent</Button>
                    <Button variant="outline" disabled={pageIndex >= catalogPages - 1} onClick={() => setCatalogPage(pageIndex + 1)}>Suivant</Button>
                  </div>}
                </div>
              )}
              {visibleModels.map((model) => (
                <Card key={model.id}>
                  <CardContent className="space-y-4 pt-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div><h3 className="font-semibold text-foreground">{model.display_name}</h3><p className="font-mono text-xs text-muted-foreground">{model.model_id}</p></div>
                      <div className="flex items-center gap-2"><Badge variant="outline">{model.availability}</Badge><Switch checked={model.is_active} onCheckedChange={(checked) => changeModelActivity(model, checked)} aria-label={`Activer ${model.display_name}`} /></div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><div className="space-y-2"><Label>Nom commercial</Label><Input value={model.display_name} onChange={(event) => patchModel(model.id, { display_name: event.target.value })} /></div><div className="space-y-2 sm:col-span-2"><Label>Description</Label><Input value={model.description ?? ''} onChange={(event) => patchModel(model.id, { description: event.target.value })} /></div><div className="space-y-2"><Label>Catégorie</Label><Select value={model.catalog_category} onValueChange={(catalog_category) => patchModel(model.id, { catalog_category: catalog_category as AiCatalogCategory })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{(Object.entries(AI_CATALOG_CATEGORY_LABELS) as Array<[AiCatalogCategory, string]>).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div><div className="space-y-2"><Label>Cycle de vie</Label><Select value={model.lifecycle_status} onValueChange={(lifecycle_status) => patchModel(model.id, { lifecycle_status })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="stable">Stable</SelectItem><SelectItem value="preview">Preview</SelectItem><SelectItem value="deprecated">Déprécié</SelectItem></SelectContent></Select></div><NumberField label="Fenêtre de contexte" value={model.context_window_tokens} onChange={(context_window_tokens) => patchModel(model.id, { context_window_tokens })} /><NumberField label="Sortie maximale" value={model.max_output_tokens} onChange={(max_output_tokens) => patchModel(model.id, { max_output_tokens })} /></div>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <MoneyField label="Entrée / million" value={model.input_cost_usd_per_million} onChange={(value) => patchModel(model.id, { input_cost_usd_per_million: value })} />
                      <MoneyField label="Sortie / million" value={model.output_cost_usd_per_million} onChange={(value) => patchModel(model.id, { output_cost_usd_per_million: value })} />
                      <MoneyField label="Cache / million" value={model.cached_input_cost_usd_per_million ?? 0} onChange={(value) => patchModel(model.id, { cached_input_cost_usd_per_million: value })} />
                      <div className="space-y-2"><Label>Date des tarifs</Label><Input type="date" value={model.pricing_verified_at?.slice(0, 10) ?? ''} onChange={(event) => patchModel(model.id, { pricing_verified_at: event.target.value || null })} /></div>
                    </div>
                    <div className="space-y-2"><Label>Source des métadonnées</Label><Input type="url" value={model.metadata_source ?? ''} placeholder="https://…" onChange={(event) => patchModel(model.id, { metadata_source: event.target.value || null })} /></div>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{([['supports_structured_outputs', 'Sorties structurées'], ['supports_tools', 'Outils'], ['supports_vision', 'Vision'], ['supports_audio', 'Audio']] as const).map(([field, label]) => <div key={field} className="flex items-center justify-between rounded-lg border p-3"><Label htmlFor={`${model.id}-${field}`}>{label}</Label><Switch id={`${model.id}-${field}`} checked={model[field]} onCheckedChange={(checked) => patchModel(model.id, { [field]: checked })} /></div>)}</div>
                    <div className="space-y-2"><Label>Efforts de raisonnement autorisés</Label><div className="flex flex-wrap gap-3 rounded-lg border p-3">{['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map((effort) => <label key={effort} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={model.reasoning_efforts.includes(effort)} onChange={(event) => patchModel(model.id, { reasoning_efforts: event.target.checked ? [...model.reasoning_efforts, effort] : model.reasoning_efforts.filter((value) => value !== effort) })} />{effort}</label>)}</div></div>
                    <div className="flex flex-wrap gap-2 text-xs">
                      {model.supports_structured_outputs && <Badge variant="secondary">Sorties structurées</Badge>}
                      {model.supports_tools && <Badge variant="secondary">Outils</Badge>}
                      {model.supports_vision && <Badge variant="secondary">Vision</Badge>}
                      {model.reasoning_efforts?.map((effort) => <Badge key={effort} variant="outline">Raisonnement {effort}</Badge>)}
                    </div>
                    <ModelPerformance events={usage.filter((event) => event.model_id === model.id)} />
                    <Button size="sm" onClick={() => void saveModel(model)} disabled={busyAction === `model:${model.id}`}><Save className="mr-2 h-4 w-4" />Enregistrer</Button>
                  </CardContent>
                </Card>
              ))}
              {visibleModels.length === 0 && <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">Aucun modèle ne correspond à ces filtres.</CardContent></Card>}
            </div>
          </TabsContent>

          <TabsContent id="abonnements" value="plans" className="scroll-mt-32 space-y-4">
            <PlanAnalysisEntitlements tiers={tiers} />
            <SectionHeading title="Droits IA par abonnement" description="Les prix commerciaux restent hors de ce panneau. Les droits sont contrôlés côté serveur." />
            <div className="grid gap-4 lg:grid-cols-3">
              {tiers.map((tier, index) => (
                <Card key={tier.id} role="region" aria-label={tier.display_name}>
                  <CardHeader><CardTitle>{tier.display_name}</CardTitle><CardDescription>{tier.name}</CardDescription></CardHeader>
                  <CardContent className="space-y-4">
                    {(tierWarnings.get(tier.id)?.length ?? 0) > 0 && (
                      <ConfigurationWarnings warnings={tierWarnings.get(tier.id) ?? []} />
                    )}
                    <PlanQuotaSummary tier={tier} events={monthlyUsage.filter((event) => event.tier_id === tier.id)} reservations={reservations.filter((reservation) => reservation.tier_id === tier.id && reservation.status === 'reserved')} />
                    <ModelSelect label="Modèle par défaut" value={tier.ai_model_id} models={activeModels.filter((model) => canSelectCommercialDefault(tier.name, model))} onChange={(value) => setTiers((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ai_model_id: value } : item))} />
                    <ModelSelect label="Modèle premium" value={tier.ai_premium_model_id} models={activeModels.filter((model) => model.id === tier.ai_premium_model_id)} allowNone onChange={(value) => setTiers((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ai_premium_model_id: value } : item))} />
                    <div className="space-y-2"><Label>Effort maximal</Label><ReasoningSelect value={tier.ai_max_reasoning_effort} onChange={(value) => setTiers((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ai_max_reasoning_effort: value } : item))} /></div>
                    <NumberField label="Requêtes mensuelles" value={tier.ai_monthly_request_limit} onChange={(value) => setTiers((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ai_monthly_request_limit: value } : item))} />
                    <NumberField label="Tokens mensuels" value={tier.ai_monthly_token_limit} onChange={(value) => setTiers((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ai_monthly_token_limit: value } : item))} />
                    <div className="space-y-2"><Label>Budget mensuel (USD)</Label><Input inputMode="decimal" value={usdMicrosToInput(tier.ai_monthly_budget_usd_micros)} onChange={(event) => { const micros = usdInputToMicros(event.target.value); if (micros !== null) setTiers((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ai_monthly_budget_usd_micros: micros } : item)); }} /></div>
                    <div className="flex items-center justify-between gap-3 rounded-lg border p-3"><Label>Choix manuel autorisé</Label><Switch checked={tier.ai_allow_manual_model} onCheckedChange={(checked) => setTiers((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ai_allow_manual_model: checked } : item))} /></div>
                    <div className="space-y-2"><Label>Modèles autorisés</Label><div className="max-h-40 space-y-2 overflow-y-auto rounded-lg border p-3">{activeModels.map((model) => <label key={model.id} className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={model.id === tier.ai_model_id || !canSelectCommercialDefault(tier.name, model)} checked={tier.ai_allowed_model_ids?.includes(model.id) ?? false} onChange={(event) => setTiers((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ai_allowed_model_ids: event.target.checked ? [...(item.ai_allowed_model_ids ?? []), model.id] : (item.ai_allowed_model_ids ?? []).filter((id) => id !== model.id) } : item))} />{model.display_name}</label>)}</div></div>
                    <Button className="w-full" onClick={() => void saveTier(tier)} disabled={busyAction === `tier:${tier.id}`}><Save className="mr-2 h-4 w-4" />Enregistrer le plan</Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="routing" className="space-y-4">
            <SectionHeading title="Routage par fonctionnalité" description="La passerelle applique ensuite les droits, capacités, quotas et budgets les plus restrictifs." />
            <Card><CardHeader><CardTitle>Ajouter une règle</CardTitle><CardDescription>Crée une route manquante pour un abonnement et une fonctionnalité.</CardDescription></CardHeader><CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><div className="space-y-2"><Label>Abonnement</Label><Select value={policyDraft.tierId} onValueChange={(tierId) => setPolicyDraft((current) => ({ ...current, tierId, primaryModelId: '', fallbackModelId: '' }))}><SelectTrigger><SelectValue placeholder="Sélectionner" /></SelectTrigger><SelectContent>{tiers.map((tier) => <SelectItem key={tier.id} value={tier.id}>{tier.display_name}</SelectItem>)}</SelectContent></Select></div><div className="space-y-2"><Label htmlFor="new-feature">Fonctionnalité</Label><Input id="new-feature" list="ai-feature-keys" value={policyDraft.taskType} onChange={(event) => setPolicyDraft((current) => ({ ...current, taskType: event.target.value }))} /><datalist id="ai-feature-keys">{Object.entries(AI_FEATURE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</datalist></div><ModelSelect label="Modèle principal" value={policyDraft.primaryModelId || null} models={activeModelsAllowedForTier(tiers.find((tier) => tier.id === policyDraft.tierId), activeModels)} onChange={(primaryModelId) => setPolicyDraft((current) => ({ ...current, primaryModelId: primaryModelId ?? '' }))} /><ModelSelect label="Modèle de secours" value={policyDraft.fallbackModelId || null} models={activeModelsAllowedForTier(tiers.find((tier) => tier.id === policyDraft.tierId), activeModels).filter((model) => model.id !== policyDraft.primaryModelId)} allowNone onChange={(fallbackModelId) => setPolicyDraft((current) => ({ ...current, fallbackModelId: fallbackModelId ?? '' }))} /><div className="space-y-2"><Label>Mode</Label><Select value={policyDraft.routingMode} onValueChange={(routingMode) => setPolicyDraft((current) => ({ ...current, routingMode: routingMode as RoutingMode }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(ROUTING_MODE_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div><div className="space-y-2"><Label>Raisonnement</Label><ReasoningSelect value={policyDraft.reasoningEffort} onChange={(reasoningEffort) => setPolicyDraft((current) => ({ ...current, reasoningEffort }))} /></div><NumberField label="Tokens sortie" value={policyDraft.maxOutputTokens} onChange={(maxOutputTokens) => setPolicyDraft((current) => ({ ...current, maxOutputTokens: maxOutputTokens ?? 0 }))} /><div className="space-y-2"><Label>Max / appel (USD)</Label><Input inputMode="decimal" value={policyDraft.maxCostUsd} onChange={(event) => setPolicyDraft((current) => ({ ...current, maxCostUsd: event.target.value }))} /></div><Button onClick={() => void createPolicy()} disabled={busyAction === 'create-policy'}>Ajouter la règle</Button></CardContent></Card>
            <div className="space-y-4">
              {policies.map((policy, index) => (
                <Card key={policy.id}>
                  <CardContent className="space-y-4 pt-6">
                  {(policyWarnings.get(policy.id)?.length ?? 0) > 0 && (
                    <ConfigurationWarnings warnings={policyWarnings.get(policy.id) ?? []} />
                  )}
                  <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 xl:items-end">
                    <div><p className="font-semibold">{AI_FEATURE_LABELS[policy.task_type] ?? policy.task_type}</p><p className="text-xs text-muted-foreground">{tiers.find((tier) => tier.id === policy.tier_id)?.display_name ?? 'Plan'}</p></div>
                    <div className="space-y-2"><Label>Mode</Label><Select value={policy.routing_mode} onValueChange={(value) => setPolicies((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, routing_mode: value as RoutingMode } : item))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(ROUTING_MODE_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
                    <ModelSelect label="Principal" value={policy.primary_model_id} models={activeModelsAllowedForTier(tiers.find((tier) => tier.id === policy.tier_id), activeModels)} onChange={(value) => setPolicies((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, primary_model_id: value ?? '' } : item))} />
                    <ModelSelect label="Secours" value={policy.fallback_model_id} models={activeModelsAllowedForTier(tiers.find((tier) => tier.id === policy.tier_id), activeModels).filter((model) => model.id !== policy.primary_model_id)} allowNone onChange={(value) => setPolicies((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, fallback_model_id: value } : item))} />
                    <div className="space-y-2"><Label>Raisonnement</Label><ReasoningSelect value={policy.reasoning_effort} onChange={(value) => setPolicies((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, reasoning_effort: value } : item))} /></div>
                    <NumberField label="Tokens sortie" value={policy.max_output_tokens} onChange={(value) => setPolicies((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, max_output_tokens: value ?? 0 } : item))} />
                    <div className="space-y-2"><Label>Max / appel (USD)</Label><Input inputMode="decimal" value={usdMicrosToInput(policy.max_cost_usd_micros)} onChange={(event) => { const micros = usdInputToMicros(event.target.value); if (micros !== null) setPolicies((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, max_cost_usd_micros: micros } : item)); }} /></div>
                    <div className="flex h-10 items-center justify-between gap-2 rounded-lg border px-3"><Label htmlFor={`policy-${policy.id}`}>Active</Label><Switch id={`policy-${policy.id}`} checked={policy.enabled} onCheckedChange={(checked) => setPolicies((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, enabled: checked } : item))} /></div>
                    <Button size="icon" onClick={() => void savePolicy(policy)} disabled={busyAction === `policy:${policy.id}`} aria-label="Enregistrer la règle"><Save className="h-4 w-4" /></Button>
                  </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </TabsContent>

          <TabsContent id="parametres" value="modes" className="scroll-mt-32 space-y-4">
            <SectionHeading title="Routage automatique" description="La sécurité financière et les droits d’abonnement restent prioritaires sur le mode choisi." />
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {Object.entries(ROUTING_MODE_LABELS).map(([mode, label]) => (
                <Card key={mode} className={settings.default_routing_mode === mode ? 'border-primary shadow-sm' : ''}>
                  <CardHeader><CardTitle className="text-lg">{label}</CardTitle><CardDescription>{mode === 'manual' ? 'Choix explicite parmi les modèles autorisés.' : mode === 'automatic' ? 'Sélection selon la tâche et sa complexité.' : mode === 'economic' ? 'Priorité au coût compatible le plus faible.' : 'Qualité maximale dans les limites autorisées.'}</CardDescription></CardHeader>
                </Card>
              ))}
            </div>
            <Card><CardContent className="grid gap-4 pt-6 sm:grid-cols-2 sm:items-end"><div className="space-y-2"><Label>Mode par défaut</Label><Select value={settings.default_routing_mode} onValueChange={(value) => setSettings((current) => ({ ...current, default_routing_mode: value as RoutingMode }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(ROUTING_MODE_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div><div className="flex items-center justify-between rounded-lg border p-3"><Label>Afficher les noms techniques aux clients</Label><Switch checked={settings.expose_model_names_to_clients} onCheckedChange={(checked) => setSettings((current) => ({ ...current, expose_model_names_to_clients: checked }))} /></div><Button onClick={() => void saveSettings()} disabled={busyAction === 'settings'}><Save className="mr-2 h-4 w-4" />Enregistrer</Button></CardContent></Card>
          </TabsContent>

          <TabsContent id="consommation" value="usage" className="scroll-mt-32 space-y-4">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><SectionHeading title="Consommation et coûts" description="Estimations Devizia dérivées des tokens et tarifs du catalogue. Elles ne constituent pas une facture fournisseur." /><div className="flex gap-2"><Select value={usagePeriod} onValueChange={(value) => { setUsagePeriod(value); setUsagePage(0); }}><SelectTrigger className="w-36"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="1">24 heures</SelectItem><SelectItem value="7">7 jours</SelectItem><SelectItem value="30">30 jours</SelectItem><SelectItem value="90">90 jours</SelectItem></SelectContent></Select><Button variant="outline" onClick={exportUsage}><Download className="mr-2 h-4 w-4" />CSV</Button></div></div>
            <Alert><CircleDollarSign className="h-4 w-4" /><AlertTitle>Rapprochement fournisseur</AlertTitle><AlertDescription><span className="block">Coût facturé vérifié : indisponible</span><span className="block">Crédits promotionnels : voir le relevé OpenAI</span></AlertDescription></Alert>
            <Card><CardHeader><CardTitle>Diagnostics des échecs IA</CardTitle><CardDescription>Références sûres à communiquer au support. Les détails internes et données de chantier restent masqués.</CardDescription></CardHeader><CardContent className="overflow-x-auto">{diagnosticLoadError ? <p className="text-sm text-destructive">Les diagnostics ne sont pas disponibles.</p> : failureDiagnostics.length === 0 ? <p className="text-sm text-muted-foreground">Aucun échec corrélé récent.</p> : <Table><TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Fonction</TableHead><TableHead>Code</TableHead><TableHead>Référence</TableHead></TableRow></TableHeader><TableBody>{failureDiagnostics.map((diagnostic) => <TableRow key={diagnostic.id}><TableCell className="whitespace-nowrap">{formatDate(diagnostic.created_at)}</TableCell><TableCell>{diagnostic.endpoint}</TableCell><TableCell><Badge variant="destructive">{diagnostic.code}</Badge></TableCell><TableCell className="font-mono text-xs">{diagnostic.correlationId}</TableCell></TableRow>)}</TableBody></Table>}</CardContent></Card>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"><MetricCard label="Requêtes" value={usageSummary.requests.toLocaleString('fr-FR')} detail={`${usageSummary.failures} erreur(s)`} /><MetricCard label="Coût calculé avant appel" value={formatUsdMicros(usageSummary.estimatedCostUsdMicros)} detail="Estimation tokens et catalogue" /><MetricCard label="Coût recalculé après appel" value={formatUsdMicros(usageSummary.actualCostUsdMicros)} detail={`${Math.round(usageSummary.actualCostCoverage * 100)} % des appels avec tokens finaux · hors facture OpenAI`} /><MetricCard label="Coût moyen par devis" value={formatUsdMicros(averageQuoteCost)} detail="Générations de devis enregistrées" /><MetricCard label="Coût moyen par entreprise" value={formatUsdMicros(averageOrganizationCost)} detail={`${organizationCount} entreprise(s) avec usage`} /><MetricCard label="Latence moyenne" value={`${usageSummary.averageLatencyMs} ms`} detail={`${(usageSummary.inputTokens + usageSummary.outputTokens).toLocaleString('fr-FR')} tokens`} /></div>
            <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3"><BreakdownCard title="Par abonnement" rows={usageByTier} /><BreakdownCard title="Par fonctionnalité" rows={usageByFeature} /><BreakdownCard title="Par modèle" rows={usageByModel} /><BreakdownCard title="Par entreprise" rows={usageByOrganization} /><BreakdownCard title="Par utilisateur" rows={usageByUser} /></div>
            <Card>
              <CardHeader><CardTitle>Rentabilité IA par abonnement</CardTitle><CardDescription>Estimation analytique du revenu commercial moins le seul coût IA calculé. Hors facture et crédits OpenAI, TVA, Stripe, support, infrastructure et autres coûts d’exploitation.</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 sm:items-end"><div className="space-y-2"><Label htmlFor="fx-usd-per-eur">Taux manuel : 1 EUR en USD</Label><Input id="fx-usd-per-eur" inputMode="decimal" value={fxUsdPerEurInput} placeholder="Ex. 1,08" onChange={(event) => setFxUsdPerEurInput(event.target.value)} /><p className="text-xs text-muted-foreground">Valeur positive, saisie pour cette analyse uniquement.</p></div><div className="space-y-2"><Label htmlFor="fx-date">Date du taux</Label><Input id="fx-date" type="date" value={fxDate} onChange={(event) => setFxDate(event.target.value)} /></div></div>
                <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Abonnement</TableHead><TableHead>Actifs</TableHead><TableHead>Revenu mensuel (EUR)</TableHead><TableHead>Coût calculé (USD)</TableHead><TableHead>Coût converti (EUR)</TableHead><TableHead>Marge après coût IA estimée</TableHead></TableRow></TableHeader><TableBody>{planEconomics.map((row) => {
                  const margin = estimateAiMargin({ revenueEur: row.monthlyRevenueEur, apiCostUsdMicros: row.apiCostUsdMicros, usdPerEur: fxUsdPerEur, fxDate });
                  return <TableRow key={row.key}><TableCell className="font-medium">{row.key}</TableCell><TableCell>{row.subscriptions}</TableCell><TableCell>{formatEur(row.monthlyRevenueEur)}</TableCell><TableCell>{formatUsdMicros(row.apiCostUsdMicros)}</TableCell><TableCell>{margin ? formatEur(margin.apiCostEur) : 'Taux et date requis'}</TableCell><TableCell>{margin ? <><span className="font-medium">{formatEur(margin.marginEur)}</span><span className="ml-1 text-xs text-muted-foreground">{margin.marginPercent === null ? '— pourcentage non calculable, revenu nul' : `(${margin.marginPercent.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %)`}</span></> : <span className="text-muted-foreground">Taux et date requis</span>}</TableCell></TableRow>;
                })}</TableBody></Table></div>
              </CardContent>
            </Card>
            <Card><CardHeader><CardTitle>Historique des requêtes</CardTitle><CardDescription>{filteredUsage.length} événement(s), page {usagePage + 1} sur {usagePageCount}</CardDescription></CardHeader><CardContent className="space-y-4 overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Fonctionnalité</TableHead><TableHead>Modèle</TableHead><TableHead>Tokens</TableHead><TableHead>Avant appel</TableHead><TableHead>Après appel</TableHead><TableHead>État</TableHead></TableRow></TableHeader><TableBody>{visibleUsage.map((event) => <TableRow key={event.id}><TableCell className="whitespace-nowrap">{formatDate(event.created_at)}</TableCell><TableCell>{AI_FEATURE_LABELS[event.feature_key] ?? event.feature_key}</TableCell><TableCell className="font-mono text-xs">{models.find((model) => model.id === event.model_id)?.model_id ?? event.model_id ?? '—'}</TableCell><TableCell>{(event.input_tokens + event.output_tokens).toLocaleString('fr-FR')}</TableCell><TableCell>{formatUsdMicros(event.estimated_cost_usd_micros)}</TableCell><TableCell>{event.actual_cost_usd_micros === null ? 'Non calculé' : formatUsdMicros(event.actual_cost_usd_micros)}</TableCell><TableCell><Badge variant={event.status === 'success' ? 'secondary' : 'destructive'}>{event.status}</Badge></TableCell></TableRow>)}</TableBody></Table><div className="flex justify-end gap-2"><Button variant="outline" size="sm" disabled={usagePage === 0} onClick={() => setUsagePage((page) => page - 1)}>Précédent</Button><Button variant="outline" size="sm" disabled={usagePage + 1 >= usagePageCount} onClick={() => setUsagePage((page) => page + 1)}>Suivant</Button></div></CardContent></Card>
          </TabsContent>

          <TabsContent id="budgets" value="budgets" className="scroll-mt-32 space-y-4">
            <SectionHeading title="Budgets et sécurité financière" description="Le montant initial est de 30 USD. Aucune recharge ni aucun achat n’est déclenché par Devizia." />
            <div className="grid gap-4 lg:grid-cols-2">
              <Card><CardHeader><CardTitle>Budget global mensuel</CardTitle><CardDescription>Coût Devizia recalculé après appel, ou estimé à défaut, et réservations du mois UTC — hors facture et crédits OpenAI</CardDescription></CardHeader><CardContent className="space-y-4"><div className="flex items-end justify-between"><div><span className="text-3xl font-bold">{formatUsdMicros(monthlyAppliedCostMicros + currentMonthHoldMicros)}</span><p className="text-xs text-muted-foreground">dont {formatUsdMicros(currentMonthHoldMicros)} réservé</p></div><span className="text-sm text-muted-foreground">sur {formatUsdMicros(globalBudget?.monthly_limit_usd_micros)}</span></div><Progress value={budgetPercent} /><p className="text-sm text-muted-foreground">Alertes à {(globalBudget?.alert_thresholds ?? [50, 75, 90, 100]).join(' %, ')} %.</p>{globalBudget && <><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-2"><Label>Plafond mensuel (USD)</Label><Input inputMode="decimal" value={usdMicrosToInput(globalBudget.monthly_limit_usd_micros)} onChange={(event) => { const micros = usdInputToMicros(event.target.value); if (micros !== null) setBudgets((current) => current.map((budget) => budget.id === globalBudget.id ? { ...budget, monthly_limit_usd_micros: micros } : budget)); }} /></div><div className="space-y-2"><Label>Plafond par appel (USD)</Label><Input inputMode="decimal" value={usdMicrosToInput(globalBudget.per_request_limit_usd_micros)} onChange={(event) => { const micros = usdInputToMicros(event.target.value); if (micros !== null) setBudgets((current) => current.map((budget) => budget.id === globalBudget.id ? { ...budget, per_request_limit_usd_micros: micros } : budget)); }} /></div></div><Button onClick={() => void saveBudget(globalBudget)} disabled={busyAction === `budget:${globalBudget.id}`}><Save className="mr-2 h-4 w-4" />Enregistrer le budget</Button></>}</CardContent></Card>
              <Card id="securite" className={`scroll-mt-32 ${settings.emergency_stop ? 'border-destructive bg-destructive/5' : ''}`}><CardHeader><CardTitle>Arrêt d’urgence</CardTitle><CardDescription>Bloque côté serveur toute nouvelle réservation de budget IA.</CardDescription></CardHeader><CardContent className="space-y-6"><div className="flex items-center justify-between rounded-lg border bg-background p-4"><div><p className="font-medium">Couper les appels IA</p><p className="text-sm text-muted-foreground">Les fonctionnalités déterministes restent disponibles.</p></div><Switch checked={settings.emergency_stop} onCheckedChange={(checked) => setSettings((current) => ({ ...current, emergency_stop: checked }))} /></div><Button variant={settings.emergency_stop ? 'danger' : 'primary'} onClick={() => void saveSettings()} disabled={busyAction === 'settings'}><Save className="mr-2 h-4 w-4" />Appliquer les garde-fous</Button></CardContent></Card>
            </div>
            <Card><CardHeader><CardTitle>Réservations expirées à examiner</CardTitle><CardDescription>Une réservation inconnue reste bloquée. Seule une preuve opérateur permet de confirmer l’absence d’appel ou de saisir l’usage réellement observé ; chaque décision est auditée.</CardDescription></CardHeader><CardContent className="space-y-4">{staleReservations.length === 0 ? <p className="text-sm text-muted-foreground">Aucune réservation expirée en attente.</p> : staleReservations.map((reservation) => <StaleReservationEditor key={reservation.id} reservation={reservation} model={models.find((model) => model.id === reservation.model_id)} tier={tiers.find((tier) => tier.id === reservation.tier_id)} draft={reconciliationDrafts[reservation.id] ?? EMPTY_RECONCILIATION} busy={busyAction === `reconcile:${reservation.id}`} onChange={(patch) => updateReconciliationDraft(reservation.id, patch)} onSubmit={() => void reconcileStaleReservation(reservation)} />)}</CardContent></Card>
            <Card><CardHeader><CardTitle>Ajouter un plafond</CardTitle><CardDescription>Entreprise, abonnement ou utilisateur. La base empêche les doublons par périmètre.</CardDescription></CardHeader><CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"><div className="space-y-2"><Label>Périmètre</Label><Select value={budgetDraft.scopeType} onValueChange={(scopeType) => setBudgetDraft((current) => ({ ...current, scopeType: scopeType as 'organization' | 'tier' | 'user', subjectId: '' }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="organization">Entreprise</SelectItem><SelectItem value="tier">Abonnement</SelectItem><SelectItem value="user">Utilisateur</SelectItem></SelectContent></Select></div><div className="space-y-2"><Label>Cible</Label><Select value={budgetDraft.subjectId} onValueChange={(subjectId) => setBudgetDraft((current) => ({ ...current, subjectId }))}><SelectTrigger><SelectValue placeholder="Sélectionner" /></SelectTrigger><SelectContent>{(budgetDraft.scopeType === 'organization' ? organizations : budgetDraft.scopeType === 'tier' ? tiers.map((tier) => ({ id: tier.id, label: tier.display_name })) : users).map((item) => <SelectItem key={item.id} value={item.id}>{item.label}</SelectItem>)}</SelectContent></Select></div><div className="space-y-2"><Label>Mensuel (USD)</Label><Input inputMode="decimal" value={budgetDraft.monthlyUsd} onChange={(event) => setBudgetDraft((current) => ({ ...current, monthlyUsd: event.target.value }))} /></div><div className="space-y-2"><Label>Par appel (USD)</Label><Input inputMode="decimal" value={budgetDraft.perRequestUsd} onChange={(event) => setBudgetDraft((current) => ({ ...current, perRequestUsd: event.target.value }))} /></div><Button onClick={() => void createBudget()} disabled={busyAction === 'create-budget'}>Ajouter</Button></CardContent></Card>
            <Card><CardHeader><CardTitle>Plafonds configurés</CardTitle><CardDescription>Les plafonds les plus restrictifs s’appliquent en cas de cumul.</CardDescription></CardHeader><CardContent className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Périmètre</TableHead><TableHead>Mensuel</TableHead><TableHead>Par appel</TableHead><TableHead>Arrêt strict</TableHead><TableHead>Actif</TableHead><TableHead /></TableRow></TableHeader><TableBody>{budgets.map((budget) => <TableRow key={budget.id}><TableCell className="capitalize">{budget.scope_type}</TableCell><TableCell>{formatUsdMicros(budget.monthly_limit_usd_micros)}</TableCell><TableCell>{budget.per_request_limit_usd_micros ? formatUsdMicros(budget.per_request_limit_usd_micros) : 'Hérité'}</TableCell><TableCell><Switch aria-label={`Arrêt strict ${budget.scope_type}`} checked={budget.hard_stop} onCheckedChange={(checked) => setBudgets((current) => current.map((item) => item.id === budget.id ? { ...item, hard_stop: checked } : item))} /></TableCell><TableCell><Switch aria-label={`Activer le budget ${budget.scope_type}`} checked={budget.enabled} onCheckedChange={(checked) => setBudgets((current) => current.map((item) => item.id === budget.id ? { ...item, enabled: checked } : item))} /></TableCell><TableCell><Button size="sm" variant="outline" onClick={() => void saveBudget(budget)} disabled={busyAction === `budget:${budget.id}`}>Enregistrer</Button></TableCell></TableRow>)}</TableBody></Table></CardContent></Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}

function SectionHeading({ title, description }: { title: string; description: string }) {
  return <div><h2 className="text-2xl font-bold tracking-tight">{title}</h2><p className="mt-1 text-sm text-muted-foreground">{description}</p></div>;
}

function ConfigurationWarnings({ warnings }: { warnings: string[] }) {
  return (
    <Alert className="border-amber-500/60 bg-amber-50 text-amber-950">
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>Configuration à vérifier</AlertTitle>
      <AlertDescription>
        <ul className="list-disc space-y-1 pl-4">
          {warnings.map((warning) => <li key={warning}>{warning}</li>)}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

function MetricCard({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <Card><CardHeader className="pb-2"><CardDescription>{label}</CardDescription><CardTitle className="text-2xl">{value}</CardTitle></CardHeader><CardContent><p className="text-xs text-muted-foreground">{detail}</p></CardContent></Card>;
}

function BreakdownCard({ title, rows }: { title: string; rows: AiUsageBreakdown[] }) {
  return <Card><CardHeader><CardTitle className="text-base">{title}</CardTitle></CardHeader><CardContent><div className="space-y-3">{rows.slice(0, 6).map((row) => <div key={row.key} className="flex items-center justify-between gap-3 text-sm"><div className="min-w-0"><p className="truncate font-medium">{row.key}</p><p className="text-xs text-muted-foreground">{row.requests} appel(s)</p></div><span className="shrink-0 font-medium">{formatUsdMicros(row.estimatedCostUsdMicros)}</span></div>)}{rows.length === 0 && <p className="text-sm text-muted-foreground">Aucune consommation</p>}</div></CardContent></Card>;
}

function ModelPerformance({ events }: { events: AiUsageEvent[] }) {
  const summary = summarizeAiUsage(events);
  const averageCost = summary.requests > 0 ? summary.estimatedCostUsdMicros / summary.requests : 0;
  const errorRate = summary.requests > 0 ? Math.round((summary.failures / summary.requests) * 100) : 0;
  return <div className="grid grid-cols-3 gap-3 rounded-lg bg-muted/40 p-3 text-sm"><div><p className="text-xs text-muted-foreground">Appels mesurés</p><p className="font-medium">{summary.requests}</p></div><div><p className="text-xs text-muted-foreground">Latence moyenne</p><p className="font-medium">{summary.averageLatencyMs} ms</p></div><div><p className="text-xs text-muted-foreground">Erreur · coût moyen</p><p className="font-medium">{errorRate} % · {formatUsdMicros(averageCost)}</p></div></div>;
}

function StaleReservationEditor({ reservation, model, tier, draft, busy, onChange, onSubmit }: {
  reservation: StaleAiBudgetReservation;
  model: AiModel | undefined;
  tier: SubscriptionTier | undefined;
  draft: ReservationReconciliationDraft;
  busy: boolean;
  onChange: (patch: Partial<ReservationReconciliationDraft>) => void;
  onSubmit: () => void;
}) {
  const observed = draft.resolution === 'confirmed_observed';
  const tokenFields = [
    ['inputTokens', 'Tokens entrée'],
    ['outputTokens', 'Tokens sortie'],
    ['cachedInputTokens', 'Tokens cache'],
    ['reasoningTokens', 'Tokens raisonnement'],
  ] as const;

  return (
    <div className="space-y-4 rounded-lg border p-4">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
        <div><p className="font-mono text-xs text-muted-foreground">{reservation.request_id}</p><p className="font-medium">{AI_FEATURE_LABELS[reservation.feature_key] ?? reservation.feature_key} · {model?.display_name ?? reservation.model_id}</p><p className="text-sm text-muted-foreground">{tier?.display_name ?? reservation.tier_id} · réservée {formatUsdMicros(reservation.estimated_cost_usd_micros)} / {reservation.estimated_tokens.toLocaleString('fr-FR')} tokens</p></div>
        <div className="text-xs text-muted-foreground sm:text-right"><p>Créée {formatDate(reservation.created_at)}</p><p>Expirée {formatDate(reservation.expires_at)}</p></div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-2"><Label>Décision opérateur</Label><Select value={draft.resolution} onValueChange={(resolution) => onChange({ resolution: resolution as ReservationReconciliationDraft['resolution'] })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="confirmed_not_dispatched">Appel non envoyé — libérer</SelectItem><SelectItem value="confirmed_observed">Usage observé — finaliser</SelectItem></SelectContent></Select></div>
        <div className="space-y-2"><Label htmlFor={`evidence-${reservation.id}`}>Preuve vérifiable</Label><Input id={`evidence-${reservation.id}`} value={draft.evidenceReference} placeholder="ticket:INC-123 ou log:req-456" onChange={(event) => onChange({ evidenceReference: event.target.value })} /></div>
      </div>
      {observed && <div className="space-y-3 rounded-lg bg-muted/40 p-3"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><div className="space-y-2"><Label>État constaté</Label><Select value={draft.usageStatus} onValueChange={(usageStatus) => onChange({ usageStatus: usageStatus as ReservationReconciliationDraft['usageStatus'] })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{['success', 'error', 'timeout', 'rate_limited', 'cancelled'].map((status) => <SelectItem key={status} value={status}>{status}</SelectItem>)}</SelectContent></Select></div><div className="space-y-2"><Label>Mode constaté</Label><Select value={draft.routingMode} onValueChange={(routingMode) => onChange({ routingMode: routingMode as RoutingMode })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(ROUTING_MODE_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div><div className="space-y-2"><Label>Coût observé calculé (USD)</Label><Input type="number" min="0" step="0.000001" value={draft.actualCostUsd} onChange={(event) => onChange({ actualCostUsd: event.target.value })} /></div></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{tokenFields.map(([field, label]) => <div key={field} className="space-y-2"><Label>{label}</Label><Input type="number" min="0" step="1" value={draft[field]} onChange={(event) => onChange({ [field]: event.target.value } as Partial<ReservationReconciliationDraft>)} /></div>)}</div></div>}
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center"><p className="text-xs text-muted-foreground">Sans preuve suffisante, ne validez pas : la réservation restera en attente.</p><Button variant="outline" disabled={busy} onClick={onSubmit}>{observed ? 'Confirmer l’usage' : 'Confirmer l’absence d’appel'}</Button></div>
    </div>
  );
}

function PlanQuotaSummary({ tier, events, reservations }: { tier: SubscriptionTier; events: AiUsageEvent[]; reservations: AiBudgetReservation[] }) {
  const summary = summarizeAiUsage(events);
  const activeHolds = reservations.filter((reservation) => reservation.status === 'reserved');
  const heldTokens = activeHolds.reduce((total, reservation) => total + reservation.estimated_tokens, 0);
  const heldCost = activeHolds.reduce((total, reservation) => total + reservation.estimated_cost_usd_micros, 0);
  const tokenCount = summary.inputTokens + summary.outputTokens + summary.reasoningTokens + heldTokens;
  const requestCount = summary.requests + activeHolds.length;
  const cost = events.reduce(
    (total, event) => total + (event.actual_cost_usd_micros ?? event.estimated_cost_usd_micros),
    0,
  ) + heldCost;
  const percentages = [
    tier.ai_monthly_request_limit ? requestCount / tier.ai_monthly_request_limit : 0,
    tier.ai_monthly_token_limit ? tokenCount / tier.ai_monthly_token_limit : 0,
    tier.ai_monthly_budget_usd_micros ? cost / tier.ai_monthly_budget_usd_micros : 0,
  ];
  const usedPercent = Math.min(100, Math.round(Math.max(...percentages) * 100));
  const alertLevel = [100, 90, 75, 50].find((threshold) => usedPercent >= threshold);

  return <div className="space-y-2 rounded-lg border bg-muted/30 p-3"><div className="flex items-center justify-between text-sm"><span>Quota du mois UTC</span>{alertLevel ? <Badge variant={alertLevel >= 100 ? 'destructive' : 'outline'}>{alertLevel >= 100 ? 'Plafond atteint' : `Alerte ${alertLevel} %`}</Badge> : <span className="text-muted-foreground">{usedPercent} %</span>}</div><Progress value={usedPercent} /><p className="text-xs text-muted-foreground">{requestCount.toLocaleString('fr-FR')} requêtes · {tokenCount.toLocaleString('fr-FR')} tokens · {formatUsdMicros(cost)} · réservations incluses</p></div>;
}

function MoneyField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return <div className="space-y-2"><Label>{label} (USD)</Label><Input type="number" min="0" step="0.000001" value={value} onChange={(event) => onChange(Number(event.target.value))} /></div>;
}

function NumberField({ label, value, onChange }: { label: string; value: number | null; onChange: (value: number | null) => void }) {
  return <div className="space-y-2"><Label>{label}</Label><Input type="number" min="0" value={value ?? ''} onChange={(event) => onChange(event.target.value === '' ? null : Number(event.target.value))} /></div>;
}

function ReasoningSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <Select value={value} onValueChange={onChange}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Aucun</SelectItem><SelectItem value="minimal">Minimal</SelectItem><SelectItem value="low">Faible</SelectItem><SelectItem value="medium">Moyen</SelectItem><SelectItem value="high">Élevé</SelectItem><SelectItem value="xhigh">Très élevé</SelectItem><SelectItem value="max">Maximum</SelectItem></SelectContent></Select>;
}

function ModelSelect({ label, value, models, allowNone = false, onChange }: { label: string; value: string | null; models: AiModel[]; allowNone?: boolean; onChange: (value: string | null) => void }) {
  const selectValue = value ?? (allowNone ? 'none' : undefined);
  return <div className="space-y-2"><Label>{label}</Label><Select value={selectValue} onValueChange={(selected) => onChange(selected === 'none' ? null : selected)}><SelectTrigger aria-label={label}><SelectValue placeholder="Sélectionner" /></SelectTrigger><SelectContent>{allowNone && <SelectItem value="none">Aucun</SelectItem>}{models.map((model) => <SelectItem key={model.id} value={model.id}>{model.display_name}</SelectItem>)}</SelectContent></Select></div>;
}
