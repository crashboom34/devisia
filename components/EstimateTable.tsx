'use client';
/* eslint-disable react/no-unescaped-entities, @next/next/no-img-element */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AutoGrowingTextarea } from '@/components/ui/auto-growing-textarea';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Download, ChevronDown, ChevronUp, Edit2, Save, X, Trash2, BriefcaseBusiness, Plus, Copy, ArrowUp, ArrowDown, AlertTriangle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import EditableEstimateRow from './EditableEstimateRow';
import DuplicateQuoteDialog from './DuplicateQuoteDialog';
import AssemblyPickerDialog from './library/AssemblyPickerDialog';
import SaveLineAsAssemblyDialog from './library/SaveLineAsAssemblyDialog';
import QuoteMarginPanel from './QuoteMarginPanel';
import QuoteRadarPanel from './QuoteRadarPanel';
import { lineCost, quoteMarginSummary } from '@/lib/quote-margin';
import { changeLineCost, costBasisOf, scaleLineCosts, type CostBasis } from '@/supabase/functions/_shared/quote-line-costs';
import QuoteAiCommand from './QuoteAiCommand';
import { toast } from 'sonner';
import { buildClientEstimateExport, normalizeStoredCommercialCategories } from '@/lib/client-estimate-export';
import { estimateTtcAfterDiscount, isValidManualEstimate, recalculateManualEstimate, withStableCostLineKeys } from '@/lib/manual-estimate';
import {
  calculateLineAmounts,
  calculateMargin,
  formatCurrencyEUR as formatCurrency,
  recalculateEstimateTotals,
  type EstimateItem,
  type EstimateCategory,
} from '@/lib/pricing/engine';

type ViewMode = 'client' | 'detailed' | 'internal';

interface EstimateData {
  id: string;
  revision: number;
  scenario_type: string;
  estimate_number?: string;
  quote_title?: string | null;
  client_name?: string;
  client_address?: string | null;
  project_address?: string | null;
  estimate_date?: string;
  validity_days?: number;
  payment_terms?: string;
  execution_delay?: string;
  deposit_required?: number;
  special_conditions?: string;
  options_not_included?: string | null;
  categories: EstimateCategory[];
  total_ht: number;
  total_tva: number;
  total_ttc: number;
  discount_amount?: number;
  discount_percent?: number;
  model_used?: string;
  scenario_justification?: string;
  quote_status?: 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired';
  quote_document_settings_snapshot?: QuoteDocumentSettings | null;
}

interface EstimateTableProps {
  estimate: EstimateData;
  projectTitle?: string;
  projectId: string;
  projectClientName?: string | null;
  canDuplicateQuote?: boolean;
  canUseAiCommand?: boolean;
  projectDescription?: string;
  onRegenerate?: () => void;
  canCreateJob?: boolean;
  showAiModelName?: boolean;
  initialView?: ViewMode;
  /** Organization of the quote, needed for the assembly library. */
  organizationId?: string;
  /** Library entitlement and admin role, both checked again by the database. */
  canUseLibrary?: boolean;
  /** Commercial right to internal quote costs (`cost_engine_basic`), as required by quote_cost_items RLS. */
  canSeeMargins?: boolean;
  /** Right of this person to internal costs. Without it the server has already removed them from the quote. */
  internalCostsVisible?: boolean;
  /** Owners and administrators only, as required by the update policy on quotes. */
  canEdit?: boolean;
  /** Commercial right to the deterministic radar anti-oubli (`quote_gap_review`). */
  canUseRadar?: boolean;
}

interface QuoteDocumentSettings {
  name?: string;
  company_address?: string;
  company_vat_number?: string;
  company_website?: string;
  company_phone?: string;
  company_logo_url?: string;
  brand_color?: string;
  company_legal_details?: string;
  company_insurance_details?: string;
  quote_payment_terms?: string;
  quote_special_conditions?: string;
  project_address?: string;
}

export default function EstimateTable({ estimate, projectTitle, projectId, projectClientName, canDuplicateQuote, canUseAiCommand = false, projectDescription, onRegenerate, canCreateJob = false, showAiModelName = false, initialView = 'detailed', organizationId, canUseLibrary = false, canSeeMargins = false, internalCostsVisible = false, canEdit = false, canUseRadar = false }: EstimateTableProps) {
  const router = useRouter();
  const normalizedEstimate = useMemo(() => {
    const canDeriveTotals = estimate.categories.every((category) => category.items.every((item) =>
      [item.quantity, item.unit_price_ht, item.tva_percent].every(Number.isFinite)
    ));
    if (estimate.quote_status === 'accepted') {
      return { ...estimate, categories: normalizeStoredCommercialCategories(estimate.categories) };
    }
    return canDeriveTotals
      ? { ...estimate, categories: recalculateEstimateTotals(estimate.categories).categories }
      : estimate;
  }, [estimate]);
  const [viewMode, setViewMode] = useState<ViewMode>(initialView);
  const [expandedCategories, setExpandedCategories] = useState<Set<number>>(new Set([0]));
  const [isEditing, setIsEditing] = useState(false);
  const [editedEstimate, setEditedEstimate] = useState<EstimateData>(normalizedEstimate);
  const [isSaving, setIsSaving] = useState(false);
  const [isAccepting, setIsAccepting] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  // Costs of each edited line at the last quantity they were known for, by line key.
  const costBases = useRef(new Map<string, CostBasis>());
  const [documentSettings, setDocumentSettings] = useState<QuoteDocumentSettings>(() => estimate.quote_document_settings_snapshot ?? {});
  const [documentClientAddress, setDocumentClientAddress] = useState<string | undefined>(() => estimate.client_address?.trim() || undefined);
  const [documentProjectAddress, setDocumentProjectAddress] = useState<string | undefined>(() => estimate.project_address?.trim() || undefined);
  const [documentOptionsNotIncluded, setDocumentOptionsNotIncluded] = useState<string | undefined>(() => estimate.options_not_included?.trim() || undefined);
  const [hasFrozenDocumentSettings, setHasFrozenDocumentSettings] = useState(Boolean(estimate.quote_document_settings_snapshot));
  const [projectAddress, setProjectAddress] = useState<string>();
  const [documentSettingsLoading, setDocumentSettingsLoading] = useState(true);

  const withTotals = recalculateManualEstimate;

  const clientExport = buildClientEstimateExport({
    companyName: documentSettings.name,
    companyAddress: documentSettings.company_address,
    companyVatNumber: documentSettings.company_vat_number,
    companyWebsite: documentSettings.company_website,
    companyPhone: documentSettings.company_phone,
    companyLegalDetails: documentSettings.company_legal_details,
    companyInsuranceDetails: documentSettings.company_insurance_details,
    companyLogoUrl: documentSettings.company_logo_url,
    brandColor: documentSettings.brand_color,
    estimateNumber: estimate.estimate_number,
    projectTitle,
    projectAddress: estimate.quote_status === 'accepted' ? projectAddress : documentProjectAddress || projectAddress,
    clientName: estimate.client_name,
    clientAddress: documentClientAddress,
    estimateDate: estimate.estimate_date,
    validityDays: estimate.validity_days,
    paymentTerms: estimate.payment_terms || documentSettings.quote_payment_terms,
    executionDelay: estimate.execution_delay,
    depositRequired: estimate.deposit_required,
    specialConditions: estimate.special_conditions || documentSettings.quote_special_conditions,
    optionsNotIncluded: documentOptionsNotIncluded,
    totalHt: estimate.total_ht,
    totalTva: estimate.total_tva,
    totalTtc: estimate.total_ttc,
    discountAmount: estimate.discount_amount,
    categories: normalizedEstimate.categories,
    preserveStoredAmounts: estimate.quote_status === 'accepted',
  });
  const isLegacyAcceptedQuote = estimate.quote_status === 'accepted' && !documentSettingsLoading && !hasFrozenDocumentSettings;
  const historicalMissingInformation = isLegacyAcceptedQuote
    ? Array.from(new Set(clientExport.missingInformation))
    : [];

  useEffect(() => {
    if (!isEditing) setViewMode(initialView);
  }, [initialView, isEditing]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { data: quoteDocument } = await supabase.from('estimates')
          .select('client_address,project_address,options_not_included,quote_document_settings_snapshot')
          .eq('id', estimate.id).maybeSingle();
        if (active && typeof quoteDocument?.client_address === 'string') {
          setDocumentClientAddress(quoteDocument.client_address.trim() || undefined);
        }
        if (active && typeof quoteDocument?.options_not_included === 'string') {
          setDocumentOptionsNotIncluded(quoteDocument.options_not_included.trim() || undefined);
        }
        if (active && typeof quoteDocument?.project_address === 'string') {
          setDocumentProjectAddress(quoteDocument.project_address.trim() || undefined);
        }
        const frozenSettings = quoteDocument?.quote_document_settings_snapshot ?? estimate.quote_document_settings_snapshot;
        if (estimate.quote_status === 'accepted') {
          if (active && frozenSettings && typeof frozenSettings === 'object') {
            setDocumentSettings(frozenSettings as QuoteDocumentSettings);
            setHasFrozenDocumentSettings(true);
            const frozenProjectAddress = (frozenSettings as QuoteDocumentSettings).project_address;
            if (typeof frozenProjectAddress === 'string') setProjectAddress(frozenProjectAddress.trim() || undefined);
          }
          return;
        }
        const { data: project } = await supabase.from('projects').select('organization_id,client_address').eq('id', projectId).maybeSingle();
        if (active && typeof project?.client_address === 'string') setProjectAddress(project.client_address.trim() || undefined);
        if (!project?.organization_id) return;
        const { data: organization } = await supabase.from('organizations')
          .select('name,company_address,company_vat_number,company_website,company_phone,company_logo_url,brand_color,company_legal_details,company_insurance_details,quote_payment_terms,quote_special_conditions')
          .eq('id', project.organization_id).maybeSingle();
        if (active && organization) setDocumentSettings(organization);
      } finally {
        if (active) setDocumentSettingsLoading(false);
      }
    })();
    return () => { active = false; };
  }, [estimate.id, estimate.quote_document_settings_snapshot, estimate.quote_status, projectId]);

  useEffect(() => {
    if (!isPrinting) return;
    document.body.classList.add('client-estimate-printing');
    const timer = window.setTimeout(() => {
      window.print();
      setIsPrinting(false);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      document.body.classList.remove('client-estimate-printing');
    };
  }, [isPrinting]);

  const handleAcceptQuote = async () => {
    setIsAccepting(true);
    try {
      const { data, error } = await supabase.rpc('accept_estimate_and_create_job', { p_estimate_id: estimate.id });
      if (error) throw error;
      toast.success('Devis accepté. Le budget initial du chantier est figé.');
      router.push(`/dashboard/jobs/${data}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Impossible de créer le chantier');
    } finally {
      setIsAccepting(false);
    }
  };

  const toggleCategory = (index: number) => {
    const newExpanded = new Set(expandedCategories);
    if (newExpanded.has(index)) {
      newExpanded.delete(index);
    } else {
      newExpanded.add(index);
    }
    setExpandedCategories(newExpanded);
  };

  const getScenarioLabel = (type: string) => {
    switch (type) {
      case 'eco':
        return 'Économique';
      case 'standard':
        return 'Standard';
      case 'premium':
        return 'Premium';
      default:
        return type;
    }
  };

  const getScenarioBadgeColor = (type: string) => {
    switch (type) {
      case 'eco':
        return 'bg-green-100 text-green-700 border-green-300';
      case 'standard':
        return 'bg-blue-100 text-blue-700 border-blue-300';
      case 'premium':
        return 'bg-purple-100 text-purple-700 border-purple-300';
      default:
        return 'bg-gray-100 text-gray-700 border-gray-300';
    }
  };

  const formatDate = (dateString?: string) => {
    if (!dateString) return new Date().toLocaleDateString('fr-FR');
    return new Date(dateString).toLocaleDateString('fr-FR');
  };

  // Same cost rule as the margin panel: a line with an unknown component has no margin.
  const displayMargin = (item: EstimateItem) => calculateMargin({ cost_price: lineCost(item), sell_price: item.sell_price ?? item.amount_ht });
  // Stable cost keys are attached before any AI operation can move or remove a line.
  const aiCommandCategories = useMemo(() => withStableCostLineKeys(normalizedEstimate.categories), [normalizedEstimate.categories]);

  /** Opens the manual editor, optionally on a confirmed AI proposal; saving stays revision-guarded. */
  const startEditing = (categories?: EstimateCategory[], discountPercent?: number) => {
    costBases.current.clear();
    const base: EstimateData = {
      ...normalizedEstimate,
      client_address: documentClientAddress,
      project_address: documentProjectAddress,
      options_not_included: documentOptionsNotIncluded,
      categories: withStableCostLineKeys(normalizedEstimate.categories),
    };
    if (categories) {
      const discount = discountPercent ?? base.discount_percent ?? 0;
      setEditedEstimate(withTotals({
        ...base,
        discount_percent: discount,
        discount_amount: discount === 0 && (base.discount_percent ?? 0) === 0 ? base.discount_amount : 0,
      }, categories));
    } else {
      setEditedEstimate(base);
    }
    setViewMode('detailed');
    setIsEditing(true);
  };

  const handleDeleteItem = (categoryIndex: number, itemIndex: number) => {
    setEditedEstimate((current) => {
      const categories = current.categories.map((category, index) => index === categoryIndex
        ? { ...category, items: category.items.filter((_, index) => index !== itemIndex) } : category)
        .filter((category) => category.items.length > 0);
      return withTotals(current, categories);
    });
  };

  const duplicateItem = (categoryIndex: number, itemIndex: number) => {
    setEditedEstimate((current) => {
      const categories = current.categories.map((category, index) => {
        if (index !== categoryIndex) return category;
        const items = [...category.items];
        const source = items[itemIndex];
        items.splice(itemIndex + 1, 0, { ...source, cost_line_key: `copy-${crypto.randomUUID()}` });
        return { ...category, items };
      });
      return withTotals(current, categories);
    });
  };

  const moveItem = (categoryIndex: number, itemIndex: number, direction: -1 | 1) => {
    setEditedEstimate((current) => {
      const categories = current.categories.map((category, index) => {
        if (index !== categoryIndex) return category;
        const destination = itemIndex + direction;
        if (destination < 0 || destination >= category.items.length) return category;
        const items = [...category.items];
        [items[itemIndex], items[destination]] = [items[destination], items[itemIndex]];
        return { ...category, items };
      });
      return withTotals(current, categories);
    });
  };

  /** `undefined` clears an internal cost, which becomes unknown again. */
  const handleItemChange = (categoryIndex: number, itemIndex: number, field: keyof EstimateItem, value: string | number | undefined) => {
    setEditedEstimate((current) => {
      const categories = current.categories.map((category, index) => index === categoryIndex ? {
        ...category,
        items: category.items.map((item, row) => {
          if (row !== itemIndex) return item;
          const key = item.cost_line_key ?? '';
          if (field === 'materials_cost' || field === 'labor_cost') {
            const costed = changeLineCost(item, field, typeof value === 'number' ? value : undefined);
            const basis = costBasisOf(costed);
            if (basis) costBases.current.set(key, basis); else costBases.current.delete(key);
            return costed;
          }
          const updated = { ...item, [field]: value };
          if (field === 'quantity') {
            const basis = costBases.current.get(key) ?? costBasisOf(item);
            if (basis) {
              costBases.current.set(key, basis);
              Object.assign(updated, scaleLineCosts(basis, Number(value)));
            }
          }
          if (field === 'quantity' || field === 'unit_price_ht') {
            if (updated.sell_price !== null && updated.sell_price !== undefined) updated.sell_price = calculateLineAmounts(updated).amount_ht;
          }
          return updated;
        }),
      } : category);
      return withTotals(current, categories);
    });
  };

  const handleCategoryChange = (categoryIndex: number, field: 'name' | 'description', value: string) => {
    setEditedEstimate((current) => withTotals(current, current.categories.map((category, index) => index === categoryIndex ? { ...category, [field]: value } : category)));
  };

  const addItem = (categoryIndex: number) => {
    setEditedEstimate((current) => {
      const categories = current.categories.map((category, index) => index === categoryIndex ? {
        ...category,
        items: [...category.items, { cost_line_key: `new-${crypto.randomUUID()}`, poste: '', description: '', quantity: 1, unit: 'u', unit_price_ht: 0, amount_ht: 0, tva_percent: 20, tva_amount: 0, amount_ttc: 0 }],
      } : category);
      return withTotals(current, categories);
    });
    setExpandedCategories((current) => new Set(current).add(categoryIndex));
  };

  const insertLine = (categoryIndex: number, line: EstimateItem) => {
    setEditedEstimate((current) => withTotals(current, current.categories.map((category, index) => index === categoryIndex
      ? { ...category, items: [...category.items, line] } : category)));
    setExpandedCategories((current) => new Set(current).add(categoryIndex));
  };

  const addCategory = () => {
    const name = newCategoryName.trim();
    if (!name) return;
    setEditedEstimate((current) => withTotals(current, [...current.categories, {
      name, description: '', items: [{ cost_line_key: `new-${crypto.randomUUID()}`, poste: '', description: '', quantity: 1, unit: 'u', unit_price_ht: 0, amount_ht: 0, tva_percent: 20, tva_amount: 0, amount_ttc: 0 }],
      subtotal_ht: 0, subtotal_tva: 0, subtotal_ttc: 0,
    }]));
    setExpandedCategories((current) => new Set(current).add(editedEstimate.categories.length));
    setNewCategoryName('');
  };

  const handleSaveChanges = async () => {
    if (estimate.quote_status !== 'draft') return toast.error('Seul un devis brouillon peut être modifié. Pour un devis accepté, utilisez un avenant.');
    if (!Number.isSafeInteger(estimate.revision)) return toast.error('Rechargez ce devis avant de le modifier.');
    if (!isValidManualEstimate(editedEstimate)) {
      return toast.error('Vérifiez les postes, quantités, prix, TVA, remise et acompte avant d’enregistrer.');
    }
    const finalized = recalculateManualEstimate(editedEstimate, editedEstimate.categories);
    setIsSaving(true);
    try {
      const { data, error } = await supabase
        .from('estimates')
        .update({
          categories: finalized.categories,
          total_ht: finalized.total_ht,
          total_tva: finalized.total_tva,
          total_ttc: finalized.total_ttc,
          total_amount: finalized.total_ttc,
          discount_percent: finalized.discount_percent ?? 0,
          discount_amount: finalized.discount_amount,
          client_name: finalized.client_name || null,
          client_address: finalized.client_address?.trim() || null,
          project_address: finalized.project_address?.trim() || null,
          quote_title: finalized.quote_title?.trim() || null,
          payment_terms: finalized.payment_terms || null,
          execution_delay: finalized.execution_delay || null,
          deposit_required: finalized.deposit_required ?? 0,
          special_conditions: finalized.special_conditions || null,
          options_not_included: finalized.options_not_included?.trim() || null,
        })
        .eq('id', estimate.id)
        .eq('quote_status', 'draft')
        .eq('revision', estimate.revision)
        .select('id')
        .maybeSingle();

      if (error) {
        console.error('Supabase error:', error);
        throw error;
      }
      if (!data) throw new Error('Ce devis a changé ou ne peut plus être modifié. Rechargez la page.');

      setIsEditing(false);
      window.location.reload();
    } catch (err) {
      console.error('Error saving changes:', err);
      const errorMessage = err instanceof Error ? err.message : 'Erreur inconnue';
      toast.error(`Erreur lors de la sauvegarde: ${errorMessage}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancelEdit = () => {
    setEditedEstimate(normalizedEstimate);
    setIsEditing(false);
  };

  const displayEstimate = isEditing ? editedEstimate : normalizedEstimate;
  const marginSummary = useMemo(() => quoteMarginSummary(displayEstimate), [displayEstimate]);

  return (
    <Card className="estimate-workspace w-full bg-brand-darkCard border-gray-800">
      <CardHeader className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="break-words text-lg sm:text-xl text-white">{displayEstimate.quote_title || `Scénario ${getScenarioLabel(estimate.scenario_type)}`}</CardTitle>
              <Badge className={`${getScenarioBadgeColor(estimate.scenario_type)} text-sm sm:text-base whitespace-nowrap`}>
                {formatCurrency(estimateTtcAfterDiscount(displayEstimate))}
              </Badge>
              {isEditing && estimateTtcAfterDiscount(displayEstimate) !== estimateTtcAfterDiscount(estimate) && (
                <Badge variant="outline" className="text-xs sm:text-sm">
                  Modifié
                </Badge>
              )}
            </div>
            {projectTitle && (
              <CardDescription className="text-sm sm:text-base text-gray-400">
                <span className="font-semibold text-gray-300">Chantier :</span> {projectTitle}
              </CardDescription>
            )}
            {estimate.estimate_number && (
              <CardDescription className="break-all text-xs sm:text-sm flex flex-col sm:flex-wrap sm:flex-row sm:gap-2 text-gray-400">
                <span><span className="font-semibold text-gray-300">Devis</span> {estimate.estimate_number}</span>
                <span><span className="font-semibold text-gray-300">Émis le</span> {formatDate(estimate.estimate_date)}</span>
                <span><span className="font-semibold text-gray-300">Validité</span> {estimate.validity_days ? `${estimate.validity_days} jours` : isLegacyAcceptedQuote ? 'non renseignée' : 'à compléter'}</span>
              </CardDescription>
            )}
            {showAiModelName && estimate.model_used && (
              <CardDescription className="text-xs sm:text-sm text-gray-400">
                <span className="font-semibold text-gray-300">Généré par:</span> {estimate.model_used}
              </CardDescription>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {canDuplicateQuote && !isEditing && <DuplicateQuoteDialog estimateId={estimate.id} projectId={projectId}
              projectTitle={projectTitle} quoteTitle={estimate.quote_title}
              clientName={estimate.client_name || projectClientName} />}
            {(estimate.quote_status === 'draft' || estimate.quote_status === 'sent') && canCreateJob && (
              <Button
                variant="primary"
                size="sm"
                onClick={handleAcceptQuote}
                disabled={isAccepting || isEditing}
                className="text-xs sm:text-sm"
              >
                <BriefcaseBusiness className="h-3 w-3 sm:h-4 sm:w-4 mr-2" />
                {isAccepting ? 'Création…' : 'Accepter et créer le chantier'}
              </Button>
            )}
            {(estimate.quote_status === 'draft' || estimate.quote_status === 'sent') && !canCreateJob && (
              <Badge className="bg-amber-500/10 text-amber-300 border-amber-500/30">Chantiers · offre Business</Badge>
            )}
            {estimate.quote_status === 'accepted' && (
              <Badge className="bg-emerald-500/10 text-emerald-300 border-emerald-500/30">Chantier créé</Badge>
            )}
            {!isEditing ? (
              <>
                {canUseAiCommand && estimate.quote_status === 'draft' && !documentSettingsLoading && (
                  <QuoteAiCommand
                    estimate={{
                      id: estimate.id,
                      revision: estimate.revision,
                      categories: aiCommandCategories,
                      discount_percent: normalizedEstimate.discount_percent,
                      discount_amount: normalizedEstimate.discount_amount,
                    }}
                    showMargin={canSeeMargins}
                    onApply={({ categories, discountPercent }) => {
                      startEditing(categories, discountPercent);
                      toast.success('Modifications placées dans l’éditeur. Vérifiez puis enregistrez.');
                    }}
                    className="text-xs sm:text-sm"
                  />
                )}
                {canEdit && internalCostsVisible && <Button
                  variant="outline"
                  size="sm"
                  onClick={() => startEditing()}
                  disabled={estimate.quote_status !== 'draft' || documentSettingsLoading}
                  className="text-xs sm:text-sm"
                >
                  <Edit2 className="h-3 w-3 sm:h-4 sm:w-4 mr-2" />
                  {estimate.quote_status === 'draft' ? 'Modifier' : 'Devis figé'}
                </Button>}
              </>
            ) : (
              <>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleSaveChanges}
                  disabled={isSaving}
                  className="text-xs sm:text-sm"
                >
                  {isSaving ? (
                    <>
                      <Save className="h-3 w-3 sm:h-4 sm:w-4 mr-2 animate-spin" />
                      Enregistrement...
                    </>
                  ) : (
                    <>
                      <Save className="h-3 w-3 sm:h-4 sm:w-4 mr-2" />
                      Enregistrer
                    </>
                  )}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleCancelEdit}
                  disabled={isSaving}
                  className="text-xs sm:text-sm"
                >
                  <X className="h-3 w-3 sm:h-4 sm:w-4 mr-2" />
                  Annuler
                </Button>
              </>
            )}
          </div>
        </div>

        {isEditing && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3 sm:p-4">
          <div><Label htmlFor={`estimate-title-${estimate.id}`}>Titre du devis</Label><Input id={`estimate-title-${estimate.id}`}
            value={editedEstimate.quote_title ?? ''} maxLength={160}
            onChange={(event) => setEditedEstimate((current) => ({ ...current, quote_title: event.target.value }))}
            className="bg-brand-dark border-gray-700 text-white" /></div>
          <div><Label htmlFor="estimate-client-name">Client</Label><Input id="estimate-client-name" value={editedEstimate.client_name || ''} onChange={(event) => setEditedEstimate((current) => ({ ...current, client_name: event.target.value }))} className="bg-brand-dark border-gray-700 text-white" /></div>
          <div><Label htmlFor="estimate-client-address">Adresse du client</Label><Input id="estimate-client-address" value={editedEstimate.client_address || ''} onChange={(event) => setEditedEstimate((current) => ({ ...current, client_address: event.target.value }))} className="bg-brand-dark border-gray-700 text-white" /></div>
          <div><Label htmlFor="estimate-project-address">Adresse du chantier</Label><Input id="estimate-project-address" value={editedEstimate.project_address || ''} placeholder={projectAddress} onChange={(event) => setEditedEstimate((current) => ({ ...current, project_address: event.target.value }))} className="bg-brand-dark border-gray-700 text-white" /></div>
          <div><Label htmlFor="estimate-discount">Remise (%)</Label><Input id="estimate-discount" type="number" inputMode="decimal" min="0" max="100" step="0.1" value={editedEstimate.discount_percent ?? 0} onChange={(event) => setEditedEstimate((current) => withTotals({ ...current, discount_percent: Number(event.target.value), discount_amount: Number(event.target.value) === 0 ? 0 : current.discount_amount }, current.categories))} className="bg-brand-dark border-gray-700 text-white" /></div>
          {(editedEstimate.discount_percent ?? 0) === 0 && <div><Label htmlFor="estimate-fixed-discount">Remise fixe (€ TTC)</Label><Input id="estimate-fixed-discount" type="number" inputMode="decimal" min="0" step="0.01" value={editedEstimate.discount_amount ?? 0} onChange={(event) => setEditedEstimate((current) => ({ ...current, discount_amount: Number(event.target.value) }))} className="bg-brand-dark border-gray-700 text-white" /></div>}
          <div><Label htmlFor="estimate-payment">Conditions de paiement</Label><Input id="estimate-payment" value={editedEstimate.payment_terms || ''} onChange={(event) => setEditedEstimate((current) => ({ ...current, payment_terms: event.target.value }))} className="bg-brand-dark border-gray-700 text-white" /></div>
          <div><Label htmlFor="estimate-delay">Délai d’exécution</Label><Input id="estimate-delay" value={editedEstimate.execution_delay || ''} onChange={(event) => setEditedEstimate((current) => ({ ...current, execution_delay: event.target.value }))} className="bg-brand-dark border-gray-700 text-white" /></div>
          <div><Label htmlFor="estimate-deposit">Acompte (%)</Label><Input id="estimate-deposit" type="number" inputMode="decimal" min="0" max="100" step="0.1" value={editedEstimate.deposit_required ?? 0} onChange={(event) => setEditedEstimate((current) => ({ ...current, deposit_required: Number(event.target.value) }))} className="bg-brand-dark border-gray-700 text-white" /></div>
          <div><Label htmlFor="estimate-conditions">Conditions particulières</Label><Input id="estimate-conditions" value={editedEstimate.special_conditions || ''} onChange={(event) => setEditedEstimate((current) => ({ ...current, special_conditions: event.target.value }))} className="bg-brand-dark border-gray-700 text-white" /></div>
          <div className="sm:col-span-2"><Label htmlFor="estimate-options-not-included">Options non comprises</Label><Input id="estimate-options-not-included" value={editedEstimate.options_not_included || ''} onChange={(event) => setEditedEstimate((current) => ({ ...current, options_not_included: event.target.value }))} placeholder="Ex. Remplacement des menuiseries, à chiffrer séparément" className="bg-brand-dark border-gray-700 text-white" /></div>
        </div>}

        {displayEstimate.scenario_justification && (
          <div className="bg-brand-green/10 border border-brand-green/30 rounded-lg p-3 sm:p-4">
            <p className="text-xs sm:text-sm text-gray-300">
              <span className="font-semibold text-brand-green">💡 Pourquoi ce scénario?</span> {estimate.scenario_justification}
            </p>
          </div>
        )}

        <Tabs value={viewMode} onValueChange={(v) => setViewMode(v as ViewMode)} className="w-full">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <TabsList className={`grid w-full sm:w-auto ${internalCostsVisible ? 'grid-cols-3' : 'grid-cols-2'} bg-brand-darkLight border-gray-800`}>
              <TabsTrigger value="client" className="text-xs sm:text-sm data-[state=active]:bg-brand-green data-[state=active]:text-white">Devis client</TabsTrigger>
              <TabsTrigger value="detailed" className="text-xs sm:text-sm data-[state=active]:bg-brand-green data-[state=active]:text-white">Chiffrage</TabsTrigger>
              {internalCostsVisible && <TabsTrigger value="internal" className="text-xs sm:text-sm data-[state=active]:bg-brand-green data-[state=active]:text-white">Rentabilité</TabsTrigger>}
            </TabsList>
            <Button type="button" variant="outline" size="sm" disabled={isEditing || isPrinting || documentSettingsLoading} onClick={() => { if (isLegacyAcceptedQuote) toast.warning('Copie historique reconstituée : elle ne remplace pas l’original signé.'); else if (clientExport.missingInformation.length) toast.warning('Le document contient des informations à compléter avant envoi.'); setIsPrinting(true); }} className="w-full sm:w-auto text-xs sm:text-sm border-gray-700 text-gray-300 hover:bg-brand-darkLight">
              <Download className="h-3 w-3 sm:h-4 sm:w-4 mr-2" />
              {documentSettingsLoading ? 'Chargement du document…' : isLegacyAcceptedQuote ? 'Imprimer la copie historique' : 'Exporter PDF'}
            </Button>
          </div>
        </Tabs>
      </CardHeader>

      <CardContent className="space-y-4 sm:space-y-6 px-2 sm:px-6">
        {viewMode === 'client' && !isLegacyAcceptedQuote && clientExport.missingInformation.length > 0 && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100" role="status">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div><p className="font-semibold">Informations à compléter avant envoi</p><p className="mt-1 text-xs text-amber-100/80">{clientExport.missingInformation.join(' · ')}</p></div>
          </div>
        )}
        {viewMode === 'client' && isLegacyAcceptedQuote && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100" role="status">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div><p className="font-semibold">Copie historique reconstituée</p><p className="mt-1 text-xs text-amber-100/80">Cette copie utilise uniquement les données conservées et ne constitue pas l’original signé. Les mentions absentes restent explicitement non renseignées.</p></div>
          </div>
        )}
        <div className={viewMode === 'client' ? 'hidden' : 'contents'}>
        {displayEstimate.categories.map((category, catIndex) => {
          const isExpanded = expandedCategories.has(catIndex);

          return (
            <div key={catIndex} className="space-y-2 sm:space-y-3">
              <button
                onClick={() => toggleCategory(catIndex)}
                className="w-full bg-brand-darkLight px-3 sm:px-4 py-2 sm:py-3 rounded-md hover:bg-brand-dark transition-colors border border-gray-800"
              >
                <div className="flex items-center justify-between">
                  <div className="text-left flex-1">
                    <h3 className="font-bold text-sm sm:text-lg text-white">{category.name}</h3>
                    {category.description && (
                      <p className="text-xs sm:text-sm text-gray-400 mt-0.5 sm:mt-1">{category.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 sm:gap-3">
                    <span className="font-bold text-xs sm:text-base text-brand-green whitespace-nowrap">
                      {formatCurrency(category.subtotal_ttc)}
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="h-4 w-4 sm:h-5 sm:w-5 flex-shrink-0 text-gray-400" />
                    ) : (
                      <ChevronDown className="h-4 w-4 sm:h-5 sm:w-5 flex-shrink-0 text-gray-400" />
                    )}
                  </div>
                </div>
              </button>

              {isEditing && <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg border border-gray-800 p-3"><div><Label htmlFor={`category-name-${catIndex}`}>Nom de la catégorie</Label><Input id={`category-name-${catIndex}`} value={category.name} onChange={(event) => handleCategoryChange(catIndex, 'name', event.target.value)} className="bg-brand-dark border-gray-700 text-white" /></div><div><Label htmlFor={`category-description-${catIndex}`}>Description de la catégorie</Label><Input id={`category-description-${catIndex}`} value={category.description} onChange={(event) => handleCategoryChange(catIndex, 'description', event.target.value)} className="bg-brand-dark border-gray-700 text-white" /></div></div>}

              {isExpanded && (
                <>
                  {/* Desktop Table View */}
                  <div className="hidden lg:block overflow-x-auto">
                    <table className={`w-full table-fixed border-collapse ${viewMode === 'internal' ? 'min-w-[1320px]' : 'min-w-[980px]'}`}>
                      <colgroup>
                        <col className={viewMode === 'internal' ? 'w-[30%]' : 'w-[42%]'} />
                        <col className="w-20" />
                        <col className="w-20" />
                        <col className="w-28" />
                        <col className="w-28" />
                        <col className="w-20" />
                        <col className="w-28" />
                        {viewMode === 'internal' && <><col className="w-28" /><col className="w-28" /><col className="w-24" /><col className="w-24" /></>}
                        {isEditing && <col className="w-40" />}
                      </colgroup>
                      <thead>
                        <tr className="bg-brand-darkLight border-b-2 border-gray-800">
                          <th className="text-left p-3 font-semibold text-sm text-gray-300">Poste et description technique</th>
                          <th className="text-center p-3 font-semibold text-sm text-gray-300">Qté</th>
                          <th className="text-center p-3 font-semibold text-sm text-gray-300">Unité</th>
                          <th className="text-right p-3 font-semibold text-sm text-gray-300">PU HT</th>
                          <th className="text-right p-3 font-semibold text-sm text-gray-300">Montant HT</th>
                          <th className="text-center p-3 font-semibold text-sm text-gray-300">TVA</th>
                          <th className="text-right p-3 font-semibold text-sm text-gray-300">Montant TTC</th>
                          {viewMode === 'internal' && (
                            <>
                              <th className="text-right p-3 font-semibold text-sm text-gray-300">Matériaux</th>
                              <th className="text-right p-3 font-semibold text-sm text-gray-300">Main-d’œuvre</th>
                              <th className="text-right p-3 font-semibold text-sm text-gray-300">Marge €</th>
                              <th className="text-right p-3 font-semibold text-sm text-gray-300">Marge %</th>
                            </>
                          )}
                          {isEditing && <th className="text-center p-3 font-semibold text-sm w-12 text-gray-300"></th>}
                        </tr>
                      </thead>
                      <tbody>
                        {displayEstimate.categories[catIndex].items.map((item, itemIndex) => (
                          <EditableEstimateRow
                            key={itemIndex}
                            item={item}
                            itemIndex={itemIndex}
                            categoryIndex={catIndex}
                            isEditing={isEditing}
                            viewMode={viewMode}
                            onItemChange={handleItemChange}
                            onDelete={handleDeleteItem}
                            formatCurrency={formatCurrency}
                            calculateMargin={displayMargin}
                            onDuplicate={duplicateItem}
                            onMove={moveItem}
                            canMoveUp={itemIndex > 0}
                            canMoveDown={itemIndex < displayEstimate.categories[catIndex].items.length - 1}
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Card View */}
                  <div className="lg:hidden space-y-2">
                    {category.items.map((item, itemIndex) => {
                      const margin = viewMode === 'internal' ? displayMargin(item) : null;
                      return (
                        <div
                          key={itemIndex}
                          className="bg-brand-darkLight border border-gray-800 rounded-lg p-3 space-y-2"
                        >
                          <div className="flex flex-wrap justify-between items-start gap-2">
                            <div className="flex-1 min-w-0">
                              {isEditing ? <div className="space-y-2"><Label htmlFor={`poste-${catIndex}-${itemIndex}`}>Poste</Label><AutoGrowingTextarea id={`poste-${catIndex}-${itemIndex}`} value={item.poste} rows={2} onChange={(event) => handleItemChange(catIndex, itemIndex, 'poste', event.target.value)} placeholder="Ex. Fourniture et pose" className="min-h-14 bg-brand-dark border-gray-700 text-white" /><Label htmlFor={`description-${catIndex}-${itemIndex}`}>Description technique</Label><AutoGrowingTextarea id={`description-${catIndex}-${itemIndex}`} value={item.description} rows={2} onChange={(event) => handleItemChange(catIndex, itemIndex, 'description', event.target.value)} className="min-h-14 bg-brand-dark border-gray-700 text-white" /></div> : <><p className="text-[11px] font-medium text-gray-500">{catIndex + 1}.{itemIndex + 1}</p><h4 className="whitespace-pre-wrap break-words text-sm font-semibold leading-5 text-white">{item.poste}</h4>{item.description && <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-gray-400">{item.description}</p>}</>}
                            </div>
                            <span className="font-bold text-brand-green text-sm break-words">
                              {formatCurrency(item.amount_ttc)}
                            </span>
                          </div>

                          {isEditing && <div className="grid grid-cols-2 gap-3 border-t border-gray-800 pt-3 text-xs"><div><Label htmlFor={`quantity-${catIndex}-${itemIndex}`}>Quantité</Label><Input id={`quantity-${catIndex}-${itemIndex}`} type="number" inputMode="decimal" min="0.01" step="0.01" value={item.quantity} onChange={(event) => handleItemChange(catIndex, itemIndex, 'quantity', Number(event.target.value))} className="bg-brand-dark border-gray-700 text-white" /></div><div><Label htmlFor={`unit-${catIndex}-${itemIndex}`}>Unité</Label><Input id={`unit-${catIndex}-${itemIndex}`} value={item.unit} onChange={(event) => handleItemChange(catIndex, itemIndex, 'unit', event.target.value)} className="bg-brand-dark border-gray-700 text-white" /></div><div><Label htmlFor={`price-${catIndex}-${itemIndex}`}>Prix unitaire HT (€)</Label><Input id={`price-${catIndex}-${itemIndex}`} type="number" inputMode="decimal" min="0" step="0.01" value={item.unit_price_ht} onChange={(event) => handleItemChange(catIndex, itemIndex, 'unit_price_ht', Number(event.target.value))} className="bg-brand-dark border-gray-700 text-white" /></div><div><Label htmlFor={`vat-${catIndex}-${itemIndex}`}>TVA (%)</Label><Input id={`vat-${catIndex}-${itemIndex}`} type="number" inputMode="decimal" min="0" max="100" step="0.1" value={item.tva_percent} onChange={(event) => handleItemChange(catIndex, itemIndex, 'tva_percent', Number(event.target.value))} className="bg-brand-dark border-gray-700 text-white" /></div></div>}
                          {!isEditing && viewMode !== 'client' && (
                            <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-gray-800">
                              <div>
                                <span className="text-gray-500">Quantité:</span>
                                <span className="ml-1 font-medium text-gray-300">{item.quantity} {item.unit}</span>
                              </div>
                              <div>
                                <span className="text-gray-500">PU HT:</span>
                                <span className="ml-1 font-medium text-gray-300">{formatCurrency(item.unit_price_ht)}</span>
                              </div>
                              <div>
                                <span className="text-gray-500">Montant HT:</span>
                                <span className="ml-1 font-medium text-gray-300">{formatCurrency(item.amount_ht)}</span>
                              </div>
                              <div>
                                <span className="text-gray-500">TVA:</span>
                                <span className="ml-1 font-medium text-gray-300">{item.tva_percent}%</span>
                              </div>
                            </div>
                          )}

                          {isEditing && <div className="grid grid-cols-4 gap-2"><Button type="button" variant="outline" size="sm" aria-label="Monter la ligne" disabled={itemIndex === 0} onClick={() => moveItem(catIndex, itemIndex, -1)} className="min-h-11"><ArrowUp className="h-4 w-4" /></Button><Button type="button" variant="outline" size="sm" aria-label="Descendre la ligne" disabled={itemIndex === category.items.length - 1} onClick={() => moveItem(catIndex, itemIndex, 1)} className="min-h-11"><ArrowDown className="h-4 w-4" /></Button><Button type="button" variant="outline" size="sm" aria-label="Dupliquer la ligne" onClick={() => duplicateItem(catIndex, itemIndex)} className="min-h-11"><Copy className="h-4 w-4" /></Button><Button type="button" variant="outline" size="sm" aria-label="Supprimer la ligne" onClick={() => handleDeleteItem(catIndex, itemIndex)} className="min-h-11 text-red-300"><Trash2 className="h-4 w-4" /></Button></div>}

                          {internalCostsVisible && viewMode === 'detailed' && !isEditing && (typeof item.materials_cost === 'number' || typeof item.labor_cost === 'number') && (
                            <div className="text-xs text-gray-500 pt-2 border-t border-gray-800 space-y-1">
                              {typeof item.materials_cost === 'number' && (
                                <div className="text-gray-400">Matériaux: {formatCurrency(item.materials_cost)}</div>
                              )}
                              {typeof item.labor_cost === 'number' && (
                                <div className="text-gray-400">Main-d'œuvre: {formatCurrency(item.labor_cost)}</div>
                              )}
                            </div>
                          )}

                          {viewMode === 'internal' && (
                            <div className="text-xs pt-2 border-t grid grid-cols-2 gap-2">
                              <div>
                                <span className="text-gray-500">Matériaux:</span>
                                {isEditing ? <Input type="number" min="0" step="0.01" inputMode="decimal" aria-label={`Coût matériaux, ligne ${catIndex + 1}.${itemIndex + 1}`} placeholder="Inconnu" value={item.materials_cost ?? ''} onChange={(event) => handleItemChange(catIndex, itemIndex, 'materials_cost', event.target.value === '' ? undefined : Number(event.target.value))} className="mt-1 h-11 bg-brand-dark border-gray-700 text-white" /> : <span className="ml-1 text-gray-300">{typeof item.materials_cost === 'number' ? formatCurrency(item.materials_cost) : '—'}</span>}
                              </div>
                              <div>
                                <span className="text-gray-500">Main-d’œuvre:</span>
                                {isEditing ? <Input type="number" min="0" step="0.01" inputMode="decimal" aria-label={`Coût main-d’œuvre, ligne ${catIndex + 1}.${itemIndex + 1}`} placeholder="Inconnu" value={item.labor_cost ?? ''} onChange={(event) => handleItemChange(catIndex, itemIndex, 'labor_cost', event.target.value === '' ? undefined : Number(event.target.value))} className="mt-1 h-11 bg-brand-dark border-gray-700 text-white" /> : <span className="ml-1 text-gray-300">{typeof item.labor_cost === 'number' ? formatCurrency(item.labor_cost) : '—'}</span>}
                              </div>
                              <div>
                                <span className="text-gray-500">Marge:</span>
                                <span className="ml-1 font-semibold text-green-700">
                                  {margin ? formatCurrency(margin.margin) : '—'}
                                </span>
                              </div>
                              <div>
                                <span className="text-gray-500">Marge %:</span>
                                <span className="ml-1 font-semibold text-brand-green">
                                  {margin ? `${margin.marginPercent.toFixed(1)}%` : '—'}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {isEditing && <Button type="button" variant="outline" onClick={() => addItem(catIndex)} className="w-full min-h-11 border-dashed border-cyan-600/50 text-cyan-300"><Plus className="h-4 w-4 mr-2" />Ajouter une ligne dans {category.name}</Button>}
                  {isEditing && canUseLibrary && organizationId && <div className="space-y-2"><AssemblyPickerDialog organizationId={organizationId} categoryName={category.name} onInsert={(line) => insertLine(catIndex, line)} /><SaveLineAsAssemblyDialog organizationId={organizationId} categoryName={category.name} items={category.items} /></div>}

                  <div className="bg-brand-darkLight px-3 sm:px-4 py-2 sm:py-3 rounded font-bold border-t-2 border-gray-800">
                    <div className="flex justify-between items-center text-sm sm:text-base">
                      <span className="text-white">Sous-total {category.name}</span>
                      <div className="flex flex-col items-end gap-0.5 sm:gap-1">
                        <div className="text-xs sm:text-sm text-gray-400">
                          HT {formatCurrency(category.subtotal_ht)} · TVA {formatCurrency(category.subtotal_tva)}
                        </div>
                        <span className="text-brand-green">{formatCurrency(category.subtotal_ttc)}</span>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          );
        })}

        {isEditing && <div className="rounded-lg border border-dashed border-cyan-600/50 bg-brand-darkLight p-3 sm:p-4 space-y-2"><Label htmlFor="new-estimate-category" className="text-sm text-white">Nouvelle catégorie</Label><div className="flex flex-col sm:flex-row gap-2"><Input id="new-estimate-category" value={newCategoryName} onChange={(event) => setNewCategoryName(event.target.value)} placeholder="Ex. Travaux supplémentaires" className="bg-brand-dark border-gray-700 text-white" /><Button type="button" variant="outline" onClick={addCategory} disabled={!newCategoryName.trim()} className="min-h-11 whitespace-nowrap"><Plus className="h-4 w-4 mr-2" />Ajouter</Button></div></div>}

        <div className="bg-brand-darkCard p-4 sm:p-6 rounded-lg border-2 border-gray-800 space-y-2 sm:space-y-3">
          <h3 className="font-bold text-lg sm:text-xl mb-3 sm:mb-4 text-white">Récapitulatif</h3>
          <div className="flex justify-between text-sm sm:text-lg text-gray-300">
            <span>Total HT</span>
            <span className="font-semibold text-white">{formatCurrency(displayEstimate.total_ht)}</span>
          </div>
          <div className="flex justify-between text-sm sm:text-lg text-gray-300">
            <span>Total TVA</span>
            <span className="font-semibold text-white">{formatCurrency(displayEstimate.total_tva)}</span>
          </div>
          {typeof displayEstimate.discount_amount === 'number' && Number.isFinite(displayEstimate.discount_amount) && displayEstimate.discount_amount > 0 && (
            <>
              <div className="flex justify-between text-sm sm:text-lg text-brand-green">
                <span>{displayEstimate.discount_percent ? `Remise (${displayEstimate.discount_percent}%)` : 'Remise fixe'}:</span>
                <span className="font-semibold">- {formatCurrency(displayEstimate.discount_amount)}</span>
              </div>
              <div className="border-t border-gray-800 pt-2"></div>
            </>
          )}
          <div className="flex flex-wrap justify-between gap-2 text-xl sm:text-2xl font-bold text-brand-green pt-2 border-t-2 border-gray-700">
            <span>Total TTC:</span>
            <span>{formatCurrency(estimateTtcAfterDiscount(displayEstimate))}</span>
          </div>
        </div>

        {viewMode !== 'client' && canSeeMargins && <QuoteMarginPanel summary={marginSummary} editing={isEditing} />}

        {viewMode !== 'client' && canUseRadar && <QuoteRadarPanel estimateId={estimate.id} revision={estimate.revision} input={displayEstimate} />}

        {(displayEstimate.payment_terms || displayEstimate.execution_delay || displayEstimate.deposit_required || displayEstimate.special_conditions) && (
          <div className="bg-brand-darkCard p-4 sm:p-6 rounded-lg border border-gray-800 space-y-2 sm:space-y-3">
            <h3 className="font-bold text-base sm:text-lg mb-2 sm:mb-3 text-white">Informations Devis</h3>
            {displayEstimate.payment_terms && (
              <div className="text-sm sm:text-base">
                <span className="font-semibold text-gray-300">Conditions de paiement:</span>
                <p className="text-gray-400 mt-1">{displayEstimate.payment_terms}</p>
              </div>
            )}
            {displayEstimate.execution_delay && (
              <div className="text-sm sm:text-base">
                <span className="font-semibold text-gray-300">Délai d'exécution:</span>
                <p className="text-gray-400 mt-1">{displayEstimate.execution_delay}</p>
              </div>
            )}
            {typeof displayEstimate.deposit_required === 'number' && Number.isFinite(displayEstimate.deposit_required) && displayEstimate.deposit_required > 0 && (
              <div className="text-sm sm:text-base">
                <span className="font-semibold text-gray-300">Acompte demandé:</span>
                <p className="text-gray-400 mt-1">{displayEstimate.deposit_required}% à la commande</p>
              </div>
            )}
            {displayEstimate.special_conditions && (
              <div className="text-sm sm:text-base">
                <span className="font-semibold text-gray-300">Conditions particulières:</span>
                <p className="text-gray-400 mt-1">{displayEstimate.special_conditions}</p>
              </div>
            )}
          </div>
        )}
        </div>
      </CardContent>

      <section
        className={`client-estimate-print${viewMode === 'client' ? ' client-estimate-print-preview' : ''}${isPrinting ? ' client-estimate-print-active' : ''}`}
        aria-label={viewMode === 'client' ? 'Aperçu du devis client' : undefined}
        aria-hidden={!isPrinting && viewMode !== 'client'}
      >
        {isLegacyAcceptedQuote && <div className="client-estimate-historical-copy mb-5 border border-amber-700 bg-amber-50 p-3 text-xs text-amber-950"><strong>Copie historique reconstituée — ne constitue pas l’original signé.</strong><span className="mt-1 block">Données ou mentions non conservées : {historicalMissingInformation.length ? historicalMissingInformation.join(' · ') : 'aucune identifiée'}.</span></div>}
        {!isLegacyAcceptedQuote && clientExport.missingInformation.length > 0 && <div className="client-estimate-draft mb-5 border border-amber-700 bg-amber-50 p-3 text-xs text-amber-950"><strong>Brouillon à compléter avant envoi.</strong> {clientExport.missingInformation.join(' · ')}</div>}
        <header className="client-estimate-header mb-8 border-b-2 border-slate-900 pb-5" style={{ borderBottomColor: clientExport.brandColor || undefined }}>
          <div className="flex items-start justify-between gap-6">
            <div className="flex items-start gap-3">
              {clientExport.companyLogoUrl && <img src={clientExport.companyLogoUrl} alt="" className="h-14 w-14 object-contain" />}
              <div><p className="text-2xl font-bold">{clientExport.companyName || (isLegacyAcceptedQuote ? 'Identité de l’entreprise non conservée' : 'Entreprise à compléter')}</p><p className="text-sm text-slate-600">{clientExport.companyAddress || (isLegacyAcceptedQuote ? 'Adresse de l’entreprise non conservée' : 'Adresse à compléter')}</p>{(clientExport.companyPhone || clientExport.companyWebsite) && <p className="text-[10px] text-slate-500">{[clientExport.companyPhone, clientExport.companyWebsite].filter(Boolean).join(' · ')}</p>}{clientExport.companyLegalDetails && <p className="mt-1 text-[10px] text-slate-500">{clientExport.companyLegalDetails}</p>}{clientExport.companyVatNumber && <p className="text-[10px] text-slate-500">TVA intracommunautaire : {clientExport.companyVatNumber}</p>}</div>
            </div>
            <div className="text-right text-sm">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Devis</p>
              <p className="text-lg font-bold">{clientExport.estimateNumber || 'Numéro à compléter'}</p>
              <p>Émis le {formatDate(clientExport.estimateDate)}</p>
              {clientExport.validityDays ? <p>Validité : {clientExport.validityDays} jours</p> : <p>Validité {isLegacyAcceptedQuote ? 'non renseignée' : 'à compléter'}</p>}
            </div>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-8 text-sm">
            <div><p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Chantier</p><p className="font-semibold">{estimate.quote_title || clientExport.projectTitle || 'Travaux'}</p>
              {estimate.quote_title && clientExport.projectTitle && <p className="break-words text-slate-600">{clientExport.projectTitle}</p>}
              <p className="text-slate-600">{clientExport.projectAddress || (isLegacyAcceptedQuote ? 'Adresse du chantier non conservée dans ce devis historique' : 'Adresse du chantier à compléter')}</p>
            </div>
            <div><p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Client</p><p className="font-semibold">{clientExport.clientName || (isLegacyAcceptedQuote ? 'Nom du client non conservé' : 'Nom à compléter')}</p><p className="text-slate-600">{clientExport.clientAddress || (isLegacyAcceptedQuote ? 'Adresse du client non conservée' : 'Adresse à compléter')}</p></div>
          </div>
        </header>

        {clientExport.categories.map((category, categoryIndex) => (
          <div key={`${category.name}-${categoryIndex}`} className="client-estimate-lot mb-6">
            <h2 className="client-estimate-lot-title mb-2 border-l-4 border-slate-800 pl-2 text-base font-bold" style={{ borderLeftColor: clientExport.brandColor || undefined }}>{categoryIndex + 1}. {category.name}</h2>
            {category.description && <p className="client-estimate-lot-description mb-2 text-xs text-slate-600">{category.description}</p>}
            <table className="client-estimate-table w-full border-collapse text-xs">
              <thead><tr className="border-y border-slate-400 bg-slate-100"><th className="w-7 p-2 text-left">N°</th><th className="p-2 text-left">Désignation</th><th className="p-2 text-right">Qté</th><th className="p-2 text-right">PU HT</th><th className="p-2 text-right">Total HT</th><th className="p-2 text-right">TVA</th></tr></thead>
              <tbody>{category.items.map((item, itemIndex) => <tr key={`${item.poste}-${itemIndex}`} className="client-estimate-row border-b border-slate-200"><td className="p-2 align-top text-slate-500">{categoryIndex + 1}.{itemIndex + 1}</td><td className="p-2 align-top"><p className="whitespace-pre-wrap break-words font-medium">{item.poste}</p>{item.description && <p className="whitespace-pre-wrap break-words text-[10px] leading-relaxed text-slate-600">{item.description}</p>}</td><td className="whitespace-nowrap p-2 text-right">{item.quantity} {item.unit}</td><td className="whitespace-nowrap p-2 text-right">{formatCurrency(item.unitPriceHt)}</td><td className="whitespace-nowrap p-2 text-right font-medium">{formatCurrency(item.amountHt)}</td><td className="whitespace-nowrap p-2 text-right">{item.vatPercent} %</td></tr>)}</tbody>
              <tfoot><tr className="border-t border-slate-500 font-semibold"><td className="p-2" colSpan={4}>Sous-total du lot</td><td className="p-2 text-right">{formatCurrency(category.subtotalHt)}</td><td className="p-2 text-right">{formatCurrency(category.subtotalTva)}</td></tr></tfoot>
            </table>
          </div>
        ))}

        <div className="client-estimate-totals ml-auto w-80 break-inside-avoid space-y-1 border-t-2 border-slate-900 pt-3 text-sm">
          <div className="flex justify-between"><span>Total HT</span><strong>{formatCurrency(clientExport.totalHt)}</strong></div>
          <div className="flex justify-between"><span>Total TVA</span><strong>{formatCurrency(clientExport.totalTva)}</strong></div>
          {clientExport.vatBreakdown.map((vat) => <div key={vat.rate} className="flex justify-between text-xs text-slate-600"><span>TVA {vat.rate} % sur {formatCurrency(vat.baseHt)}</span><strong>{formatCurrency(vat.vatAmount)}</strong></div>)}
          {clientExport.discountAmount ? <div className="flex justify-between"><span>Remise</span><strong>- {formatCurrency(clientExport.discountAmount)}</strong></div> : null}
          <div className="flex justify-between border-t border-slate-400 pt-2 text-lg"><span>Total TTC</span><strong>{formatCurrency(clientExport.totalTtc - (clientExport.discountAmount || 0))}</strong></div>
        </div>

        <div className="client-estimate-contract mt-8 break-inside-avoid border-t border-slate-300 pt-4 text-xs text-slate-700">
          {clientExport.optionsNotIncluded && <div className="mb-3 border-l-2 border-slate-400 pl-3"><p className="font-semibold">Options non comprises dans le total</p><p className="whitespace-pre-line">{clientExport.optionsNotIncluded}</p></div>}
          {clientExport.paymentTerms && <p><strong>Paiement :</strong> {clientExport.paymentTerms}</p>}
          {clientExport.executionDelay && <p><strong>Délai :</strong> {clientExport.executionDelay}</p>}
          {clientExport.depositRequired ? <p><strong>Acompte :</strong> {clientExport.depositRequired} % à la commande</p> : null}
          {clientExport.specialConditions && <p><strong>Conditions particulières :</strong> {clientExport.specialConditions}</p>}
          {clientExport.companyInsuranceDetails && <p><strong>Assurance professionnelle :</strong> {clientExport.companyInsuranceDetails}</p>}
          <div className="mt-8 grid grid-cols-2 gap-12"><div><p className="border-t border-slate-400 pt-2">Date et signature de l’entreprise</p></div><div><p className="border-t border-slate-400 pt-2">Bon pour accord, date et signature du client</p></div></div>
        </div>
        <footer className="client-estimate-page-footer">{isLegacyAcceptedQuote ? 'Copie historique reconstituée · ' : 'Document généré avec Devisia · '}{clientExport.estimateNumber || (isLegacyAcceptedQuote ? 'Numéro non conservé' : 'Brouillon')}</footer>
      </section>

    </Card>
  );
}
