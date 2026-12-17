'use client';

import { initialPlan } from '@/lib/plans-metres/initial-plan';

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  FileImage,
  FileText,
  Focus,
  Loader2,
  MousePointer2,
  Plus,
  Ruler,
  ScanLine,
  Shapes,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import {
  PLAN_CLASSIFICATIONS,
  type MeasurementKind,
  type MeasurementMethod,
  type NormalizedPoint,
  type PlanClassification,
  type PlanCapability,
  type PlanDocumentVersion,
  type PlanMeasurement,
  type PlanScanStatus,
} from '@/lib/plans-metres/types';
import {
  calculateQuantity,
  clampPoint,
  requiredPointCount,
  type PageCalibration,
} from '@/lib/plans-metres/geometry';
import { openPdfPreview, type PdfPagePreview } from '@/lib/plans-metres/pdf';
import PlanAnalysisHistory from './PlanAnalysisHistory';
import PlanPricingBasis from './PlanPricingBasis';
import { PlanDossier } from './PlanDossier';
import { dossierPageKey, uniquePageFact, type DossierHeightSuggestion, type DossierPage } from '@/lib/plans-metres/dossier';
import { ProjectKnowledgePanel } from './ProjectKnowledgePanel';
import { PlanPurchasingList } from './PlanPurchasingList';
import type { KnownPurchasePrice } from '@/lib/plans-metres/purchasing';
import { PlanVolumeView } from './PlanVolumeView';
import { ProjectPlanVolume } from './ProjectPlanVolume';
import { PlanReaderToolbar } from './PlanReaderToolbar';
import type { PlanAction } from '@/lib/workspace';
import { ProjectKnowledgeDemoRefinement } from './ProjectKnowledgeDemoRefinement';
import { currentKnowledgeFacts, draftFromPlanFact, sameKnowledgeSubject, type KnowledgeDraft, type KnowledgeFact } from '@/lib/plans-metres/project-knowledge';
import {
  heightKnowledge, volumeFromKnowledge, syntheticVolumeScene, SYNTHETIC_KNOWLEDGE_DOCUMENT,
  SYNTHETIC_KNOWLEDGE_SHA, SYNTHETIC_KNOWLEDGE_VERSION,
} from '@/lib/plans-metres/knowledge-workflow';
import { readPlanDimensions } from '@/lib/plans-metres/dimensions';
import {
  analyzePlanTakeoff,
  extractPdfTakeoffInput,
  type TakeoffAnalysis,
  type TakeoffFact,
  type TakeoffInput,
  type TakeoffMeasurement,
  type TakeoffPageSize,
} from '@/lib/plans-metres/takeoff';
import { RectangleReview } from './RectangleReview';
import { readPlanZone } from '@/lib/plans-metres/ocr-zone';
import { mergeOcrTextRuns, recognizePlanCanvas } from '@/lib/plans-metres/ocr';
import { recordedVisionBySha256 } from '@/lib/plans-metres/recorded-vision';
import {
  buildPricingBasisDraft,
  preparePricingInputsForQuoteProposal,
  type PricingBasisInputs,
} from '@/lib/plans-metres/pricing-basis';
import {
  createPlanQuoteProposal,
  createPlanUpload,
  deletePlanDocument,
  finalizePlanUpload,
  listPlanScanStatuses,
  listPlansAndMeasurements,
  listProjectKnowledge,
  listProjectPurchasePrices,
  saveProjectKnowledge,
  savePlanMeasurement,
  applyPlanQuoteProposal,
  uploadPlanFile,
  validatePlanMeasurement,
} from '@/lib/plans-metres/api-client';
import {
  DEFAULT_PLAN_VIEW,
  panPlanView,
  pinchPlanView,
  rotatePlanView,
  suggestPlanRotation,
  zoomPlanView,
  type PlanViewTransform,
} from '@/lib/plans-metres/view-transform';

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 16_000_000;
const ACCEPTED_TYPES = ['application/pdf', 'image/png', 'image/jpeg'] as const;
const REFUSED_PLAN_MESSAGE = 'Le fichier a été refusé par le contrôle de sécurité.';
const SCAN_STATUS_LABELS: Record<PlanScanStatus, string> = {
  waiting: 'En attente de contrôle',
  scanning: 'Contrôle en cours',
  worker_unavailable: 'Contrôle indisponible',
  expired: 'Contrôle indisponible',
};

const CLASSIFICATION_LABELS: Record<PlanClassification, string> = {
  architectural_plan: "Plan d'architecte",
  site_plan: 'Plan de masse',
  floor_plan: 'Plan de niveau',
  section: 'Coupe',
  facade: 'Façade',
  foundation: 'Fondations',
  photo: 'Photo',
  other: 'Autre',
};

const TOOL_LABELS: Record<MeasurementKind, string> = {
  length: 'Longueur',
  area: 'Surface',
  count: 'Comptage',
  volume: 'Volume',
};

type Tool = 'select' | 'zone' | 'calibrate' | MeasurementKind;

const PLAN_WORKFLOW_STEPS = [
  ['Documents', 'atelier-documents'],
  ['Analyse intelligente', 'atelier-analysis'],
  ['Métrés', 'atelier-measures'],
  ['Vérifications', 'atelier-verifications'],
  ['Affinage', 'atelier-refinement'],
  ['Achats', 'atelier-purchases'],
  ['Visualisation 3D', 'atelier-volume'],
  ['Transfert vers le devis', 'atelier-quote'],
] as const;

interface LocalPlanDocument {
  id: string;
  versionId: string;
  file: File;
  sizeBytes: number;
  name: string;
  classification: PlanClassification;
  version: number;
  pageCount: number;
  status: 'ready' | 'uploading' | 'quarantined' | 'rejected' | 'error';
  scanStatus?: PlanScanStatus;
  error?: string;
  previewUrl?: string;
}

interface WorkspaceMeasurement extends PlanMeasurement {
  lot: string;
}

interface PlansMetresWorkspaceProps {
  projectId: string;
  intent?: PlanAction;
  mode?: 'project' | 'demo';
  initialSampleUrl?: string;
  additionalSampleUrl?: string;
  liveCapability?: PlanCapability;
}

interface VisualPlanObservation {
  kind: string;
  text: string;
  zone: [number, number, number, number];
  evidence?: 'written' | 'visual' | 'uncertain';
}

interface VisualPlanAnalysis {
  actualCost?: string;
  observations: VisualPlanObservation[];
  questions: string[];
  cached: boolean;
}

interface RemoteAnalysisAdmission {
  remoteProcessing: true;
  provider: 'openai';
  store: false;
  maxAbuseMonitoringDays: number;
  transmission: 'selected_excerpts' | 'validated_single_page';
  costCeilingUsdMicros: number;
  estimatedCostUsdMicros: number;
  requiresConsentVersion: string;
}

interface LocalTakeoffCapabilities {
  autoTakeoff: boolean;
  localOcr: boolean;
  loaded: boolean;
  documentAi?: boolean;
  purchasing?: boolean;
  volumeView?: boolean;
}

const PLAN_VISION_ENABLED = false;

function uid(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function bytesLabel(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} Ko`
    : `${(bytes / (1024 * 1024)).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;
}

function quantityLabel(quantity: number, unit: string) {
  return `${quantity.toLocaleString('fr-FR', { maximumFractionDigits: unit === 'u' ? 0 : 2 })} ${unit}`;
}

function costOfRun(cached: unknown, cost: unknown) {
  if (cached === true) return 'Réutilisation du résultat, sans nouveau coût IA.';
  return typeof cost === 'number' && Number.isSafeInteger(cost) && cost >= 0
    ? 'Coût réel de cette analyse · ' + usdMicrosLabel(cost)
    : 'Coût réel à rapprocher du journal IA.';
}

function usdMicrosLabel(value: number) {
  return `${(value / 1_000_000).toLocaleString('fr-FR', { minimumFractionDigits: 6, maximumFractionDigits: 6 })} USD`;
}

function parseRemoteAdmission(value: unknown): RemoteAnalysisAdmission {
  const admission = value && typeof value === 'object' && 'admission' in value
    ? (value as { admission?: Partial<RemoteAnalysisAdmission> }).admission
    : undefined;
  if (!admission || admission.remoteProcessing !== true || admission.provider !== 'openai' || admission.store !== false
    || !Number.isSafeInteger(admission.estimatedCostUsdMicros) || !Number.isSafeInteger(admission.costCeilingUsdMicros)
    || admission.requiresConsentVersion !== 'plan-document-remote-openai-v1'
    || !['selected_excerpts', 'validated_single_page'].includes(admission.transmission ?? '')) {
    throw new Error("L'estimation distante reçue est incomplète.");
  }
  return admission as RemoteAnalysisAdmission;
}

function defaultClassification(file: File): PlanClassification {
  if (file.type.startsWith('image/')) return 'photo';
  const name = file.name.toLowerCase();
  if (name.includes('masse')) return 'site_plan';
  if (name.includes('coupe')) return 'section';
  if (name.includes('façade') || name.includes('facade')) return 'facade';
  if (name.includes('fondation')) return 'foundation';
  return 'floor_plan';
}

function listDocument(version: PlanDocumentVersion): LocalPlanDocument {
  const ready = version.validationStatus === 'validated';
  return {
    id: version.documentId,
    versionId: version.id,
    file: new File([], version.fileName, { type: version.mediaType }),
    sizeBytes: version.fileSizeBytes,
    name: version.fileName,
    classification: version.classification,
    version: version.versionNumber,
    pageCount: version.pageCount ?? 1,
    status: version.validationStatus === 'validated' ? 'ready' : version.validationStatus,
    scanStatus: version.scanStatus,
    previewUrl: ready ? version.previewUrl : undefined,
  };
}

function documentStatusLabel(document: LocalPlanDocument) {
  switch (document.status) {
    case 'ready': return 'Disponible';
    case 'uploading': return 'Import en cours';
    case 'quarantined': return document.scanStatus ? SCAN_STATUS_LABELS[document.scanStatus] : 'Import non confirmé';
    case 'rejected': return REFUSED_PLAN_MESSAGE;
    case 'error': return document.error;
  }
}

function hasActivePlanScan(document: LocalPlanDocument) {
  return document.status === 'quarantined' && document.scanStatus !== undefined && document.scanStatus !== 'expired';
}

function scanInstructions(status: PlanScanStatus) {
  if (status === 'expired') return 'Le plan reste en quarantaine. Importez à nouveau le fichier pour relancer le contrôle.';
  if (status === 'worker_unavailable') return 'Le plan reste en quarantaine. Vous pouvez continuer à travailler sur le chantier.';
  return 'L’aperçu sera disponible après validation. Vous pouvez continuer à travailler sur le chantier.';
}

export default function PlansMetresWorkspace({ projectId, mode = 'project', initialSampleUrl, additionalSampleUrl, liveCapability, intent }: PlansMetresWorkspaceProps) {
  const [documents, setDocuments] = useState<LocalPlanDocument[]>([]);
  const [selectedDocumentId, setSelectedDocumentId] = useState<string>();
  const [page, setPage] = useState(1);
  const [tool, setTool] = useState<Tool>('select');
  const [draftPoints, setDraftPoints] = useState<NormalizedPoint[]>([]);
  const [selectedZone, setSelectedZone] = useState<NormalizedPoint[]>([]);
  const [zoneBusy, setZoneBusy] = useState(false);
  const [zoneReading, setZoneReading] = useState<{
    points: NormalizedPoint[];
    key: string;
    lines: Awaited<ReturnType<typeof readPlanZone>>;
    message: string;
    focus?: number;
  }>();
  const [viewTransform, setViewTransform] = useState<PlanViewTransform>(DEFAULT_PLAN_VIEW);
  const [overlaysVisible, setOverlaysVisible] = useState(true);
  const [readerFullscreen, setReaderFullscreen] = useState(false);
  const [renderedPageSize, setRenderedPageSize] = useState<{ width: number; height: number }>();
  const [readerViewportSize, setReaderViewportSize] = useState<{ width: number; height: number }>();
  const [calibrations, setCalibrations] = useState<Record<string, PageCalibration>>({});
  const [knownDistance, setKnownDistance] = useState('6');
  const [label, setLabel] = useState('Mur périphérique');
  const [lot, setLot] = useState('Maçonnerie');
  const [measurements, setMeasurements] = useState<WorkspaceMeasurement[]>([]);
  const [selectedMeasurementId, setSelectedMeasurementId] = useState<string>();
  const [textOrigin, setTextOrigin] = useState<'pdf' | 'ocr'>('pdf');
  const [pageText, setPageText] = useState<string[]>([]);
  const [selectedExcerptIndices, setSelectedExcerptIndices] = useState<Set<number>>(new Set());
  const [analysis, setAnalysis] = useState<{ actualCost: string; observations: Array<{ excerpt: number; label: string; sourceText: string }>; questions: string[] }>();
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisPreviewing, setAnalysisPreviewing] = useState(false);
  const [analysisAdmission, setAnalysisAdmission] = useState<RemoteAnalysisAdmission>();
  const [analysisConsentFor, setAnalysisConsentFor] = useState<string>();
  const [analysisError, setAnalysisError] = useState<string>();
  const [pageTakeoff, setTakeoffAnalysis] = useState<TakeoffAnalysis>();
  const [dossierSource, setDossierSource] = useState<{ page: DossierPage; factId?: string; measurementId?: string }>();
  const [dossierBlocked, setDossierBlocked] = useState<Set<string>>(new Set());
  const [dossierBlockedMeasurements, setDossierBlockedMeasurements] = useState<Set<string>>(new Set());
  const [dossierPages, setDossierPages] = useState<DossierPage[]>([]);
  const [knowledgeFacts, setKnowledgeFacts] = useState<KnowledgeFact[]>([]);
  const [knowledgeSource, setKnowledgeSource] = useState<KnowledgeFact>();
  const [knowledgeWorking, setKnowledgeWorking] = useState(false);
  const [verifiedFixture, setVerifiedFixture] = useState(false);
  const [knownPrices, setKnownPrices] = useState<KnownPurchasePrice[]>([]);
  const [takeoffStatus, setTakeoffStatus] = useState<string>();
  const [takeoffProgress, setTakeoffProgress] = useState(0);
  const [takeoffAnalyzing, setTakeoffAnalyzing] = useState(false);
  const [takeoffExpanded, setTakeoffExpanded] = useState(false);
  const [selectedTakeoffId, setSelectedTakeoffId] = useState<string>();
  const [selectedTakeoffFactId, setSelectedTakeoffFactId] = useState<string>();
  const [localTakeoffPageSize, setTakeoffPageSize] = useState<TakeoffPageSize>();
  const [visualAnalysis, setVisualAnalysis] = useState<VisualPlanAnalysis>();
  const [visualAnalysisError, setVisualAnalysisError] = useState<string>();
  const [visualAnalyzing, setVisualAnalyzing] = useState(false);
  const [visualPreviewing, setVisualPreviewing] = useState(false);
  const [visualAdmission, setVisualAdmission] = useState<RemoteAnalysisAdmission>();
  const [visionConsentFor, setVisionConsentFor] = useState<string>();
  const [recordedVision, setRecordedVision] = useState<(typeof recordedVisionBySha256)[string]>();
  const [visualAnalysisRecorded, setVisualAnalysisRecorded] = useState(false);
  const [proposalCreated, setProposalCreated] = useState(false);
  const [proposalId, setProposalId] = useState<string>();
  const [draftEstimateId, setDraftEstimateId] = useState<string>();
  const [pricingInputs, setPricingInputs] = useState<PricingBasisInputs>({});
  const [correctionQuantity, setCorrectionQuantity] = useState('');
  const [saving, setSaving] = useState(false);
  const [capabilityEnabled, setCapabilityEnabled] = useState(mode === 'demo');
  const [loadedCapabilities, setLocalCapabilities] = useState<LocalTakeoffCapabilities>({
    autoTakeoff: mode === 'demo',
    localOcr: mode === 'demo',
    loaded: mode === 'demo',
  });
  const grantedCapabilities = liveCapability ? {
    ...liveCapability, loaded: true,
  } : loadedCapabilities;
  // Lot A is strictly local regardless of tenant configuration.
  const localCapabilities = { ...grantedCapabilities, documentAi: false };
  const purchasingEnabled = mode === 'demo' || localCapabilities.purchasing === true;
  const [dragging, setDragging] = useState(false);
  const [loadingPage, setLoadingPage] = useState(false);
  const [notice, setNotice] = useState<string>();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const versionInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pdfRef = useRef<PdfPagePreview | undefined>(undefined);
  const imageUrlRef = useRef<string | undefined>(undefined);
  const proposalOperationKeyRef = useRef<string | undefined>(undefined);
  const applyOperationKeyRef = useRef<string | undefined>(undefined);
  const analysisRequestRef = useRef(0);
  const takeoffRequestRef = useRef(0);
  const visualAnalysisRequestRef = useRef(0);
  const pendingDossierPage = useRef<number | undefined>(undefined);
  const planViewRef = useRef<HTMLDivElement>(null);
  const readerFullscreenRef = useRef<HTMLDivElement>(null);
  const readerViewportRef = useRef<HTMLDivElement>(null);
  const panGestureRef = useRef(new Map<number, { x: number; y: number }>());

  const selectedListDocument = documents.find((document) => document.versionId === selectedDocumentId);
  const selectedDocument = selectedListDocument?.status === 'ready' ? selectedListDocument : undefined;
  const hasPendingScan = documents.some(hasActivePlanScan);
  const selectedFile = selectedDocument?.file;
  const selectedPreviewUrl = selectedDocument?.previewUrl;
  const visited = useRef(false);
  const volumeReady = !!(localCapabilities.volumeView && selectedDocument
    && ['floor_plan', 'architectural_plan'].includes(selectedDocument.classification)
    && !documents.some(item => item.id === selectedDocument.id && item.version > selectedDocument.version && item.status === 'ready'));
  const guide = !intent || intent === 'import' ? null
    : intent === 'purchases' && !purchasingEnabled ? 'Les achats ne sont pas ouverts pour cette entreprise.'
    : intent === 'volume' && !localCapabilities.volumeView ? 'La maquette 3D n’est pas ouverte pour cette entreprise.'
    : !selectedDocument ? 'Importez ou sélectionnez un document validé pour continuer.'
    : intent === 'volume' && !volumeReady ? 'Pour ouvrir la maquette 3D, choisissez la dernière version validée d’un plan d’étage ou d’architecture.'
    : null;
  useEffect(() => {
    if (!intent || visited.current || !capabilityEnabled || !loadedCapabilities.loaded) return;
    const target = document.getElementById(guide ? 'atelier-guide' : 'atelier-' + intent);
    if (!target) return;
    visited.current = true;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
  }, [intent, capabilityEnabled, loadedCapabilities.loaded, guide]);
  const selectedVersionId = selectedDocument?.versionId;
  const selectedName = selectedDocument?.name;
  const pageKey = selectedDocument ? `${selectedDocument.versionId}:${page}` : '';
  const calibration = pageKey ? calibrations[pageKey] : undefined;
  const selectedMeasurement = measurements.find((measurement) => measurement.id === selectedMeasurementId);
  const openedDossier = dossierSource?.page.key === pageKey ? dossierSource : undefined;
  const takeoffAnalysis = pageTakeoff ?? openedDossier?.page.analysis;
  const takeoffPageSize = localTakeoffPageSize ?? openedDossier?.page.pageSize;
  const pageBlocked = dossierBlocked.has(pageKey);
  const validatedMeasurements = measurements.filter((measurement) =>
    measurement.status === 'validated' && measurement.lot !== 'Données géométriques');
  const pricingMeasurements = validatedMeasurements.map((measurement) => ({
    id: measurement.id,
    label: measurement.label,
    lot: measurement.lot,
    quantity: Math.round(measurement.quantity * 1_000_000) / 1_000_000,
    unit: measurement.unit,
  }));
  const activeTakeoffId = selectedTakeoffId ?? (!selectedTakeoffFactId && !pageTakeoff ? openedDossier?.measurementId : undefined);
  const selectedTakeoff = takeoffAnalysis?.measurements.find((measurement) => measurement.id === activeTakeoffId);
  const activeFactId = selectedTakeoffFactId ?? (!activeTakeoffId && !pageTakeoff ? openedDossier?.factId : undefined);
  const selectedTakeoffFact = takeoffAnalysis?.facts.find((fact) => fact.id === activeFactId);
  const suggestedRotation = suggestPlanRotation(renderedPageSize, readerViewportSize);
  const allowZone = capabilityEnabled && localCapabilities.loaded && localCapabilities.autoTakeoff
    && localCapabilities.localOcr && !!selectedFile?.size && !!renderedPageSize && !loadingPage;
  const zoneKey = pageKey + ':' + viewTransform.rotation;
  const activeZone = allowZone && tool === 'zone' && zoneReading?.points === selectedZone && zoneReading.key === zoneKey
    ? zoneReading : undefined;
  const zoneHighlight = activeZone?.focus === undefined ? undefined : activeZone.lines[activeZone.focus]?.bounds;
  const submittedExcerpts = pageText
    .map((text, index) => ({ text, index }))
    .filter(({ index }) => selectedExcerptIndices.has(index))
    .slice(0, 32)
    .map(({ text }) => text.slice(0, 160));
  const analysisConsentKey = `${pageKey}:${submittedExcerpts.join('\u001f')}`;
  const measurementsByLot = useMemo(() => {
    const groups = new Map<string, WorkspaceMeasurement[]>();
    for (const measurement of measurements) {
      groups.set(measurement.lot, [...(groups.get(measurement.lot) ?? []), measurement]);
    }
    return Array.from(groups.entries());
  }, [measurements]);
  const activeKnowledge = currentKnowledgeFacts(knowledgeFacts);
  const volumeScene = useMemo(() => syntheticVolumeScene(measurements, verifiedFixture), [measurements, verifiedFixture]);

  const automaticReadingAllowed = localCapabilities.autoTakeoff
    && (selectedFile?.type === 'application/pdf' || localCapabilities.localOcr);

  useEffect(() => {
    const viewport = readerViewportRef.current;
    if (!viewport) return;
    const update = () => setReaderViewportSize({ width: viewport.clientWidth, height: viewport.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [selectedVersionId]);

  useEffect(() => {
    const update = () => setReaderFullscreen(document.fullscreenElement === readerFullscreenRef.current);
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);

  useEffect(() => {
    setCorrectionQuantity(selectedMeasurement ? String(selectedMeasurement.quantity).replace('.', ',') : '');
  }, [selectedMeasurement]);

  useEffect(() => {
    if (mode !== 'demo' || !selectedFile?.size) {
      setRecordedVision(undefined);
      return;
    }
    let active = true;
    void selectedFile.arrayBuffer().then((bytes) => crypto.subtle.digest('SHA-256', bytes)).then((digest) => {
      if (!active) return;
      const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      setRecordedVision(recordedVisionBySha256[hash]);
    }).catch(() => {
      if (active) setRecordedVision(undefined);
    });
    return () => { active = false; };
  }, [mode, selectedFile]);

  useEffect(() => {
    if (mode !== 'project') return;
    let active = true;
    const controller = new AbortController();
    void listPlansAndMeasurements(projectId, controller.signal).then((snapshot) => {
      if (!active) return;
      setCapabilityEnabled(snapshot.capability.enabled);
      if (snapshot.capability.enabled) void listProjectKnowledge(projectId).then((facts) => {
        if (active) setKnowledgeFacts(facts);
      }).catch(() => { if (active) setNotice('Les informations du chantier ne peuvent pas être chargées.'); });
      setDocuments(snapshot.documents.map(listDocument));
      setMeasurements(snapshot.measurements.map((measurement) => ({ ...measurement, lot: measurement.source.lot || 'Autre' })));
      const first = initialPlan(snapshot.documents, new URLSearchParams(window.location.search).get('plan'));
      if (first) setSelectedDocumentId(first.id);
      setLocalCapabilities({
        autoTakeoff: snapshot.capability.autoTakeoff === true,
        localOcr: snapshot.capability.localOcr === true,
        documentAi: snapshot.capability.documentAi,
        purchasing: snapshot.capability.purchasing,
        volumeView: snapshot.capability.volumeView,
        loaded: true,
      });
    }).catch((error) => {
      if (active) setNotice(error instanceof Error ? error.message : 'Le module ne peut pas être chargé.');
    });
    return () => { active = false; controller.abort(); };
  }, [mode, projectId]);

  const pollPlanScans = useEffectEvent(async (signal: AbortSignal) => {
    const pending = documents.filter(hasActivePlanScan);
    if (!pending.length) return false;
    const result = await listPlanScanStatuses(projectId, signal);
    signal.throwIfAborted();
    const statuses = new Map(result.documents.map((version) => [version.id, version]));
    const refresh = new Set<string>();
    const updates = new Map<string, PlanScanStatus>();
    for (const document of pending) {
      const version = statuses.get(document.versionId);
      if (version?.validationStatus === 'quarantined' && version.scanStatus && version.scanStatus !== 'expired') {
        if (version.scanStatus !== document.scanStatus) updates.set(version.id, version.scanStatus);
      } else {
        refresh.add(document.versionId);
      }
    }
    if (updates.size) {
      setDocuments((current) => current.map((document) => {
        const scanStatus = updates.get(document.versionId);
        return document.status === 'quarantined' && scanStatus ? { ...document, scanStatus } : document;
      }));
    }
    if (refresh.size && !signal.aborted) {
      const snapshot = await listPlansAndMeasurements(projectId, signal);
      signal.throwIfAborted();
      const versions = new Map(snapshot.documents.filter((version) => refresh.has(version.id)).map((version) => [version.id, listDocument(version)]));
      setDocuments((current) => current.flatMap((document) => {
        if (document.status !== 'quarantined' || !refresh.has(document.versionId)) return [document];
        const version = versions.get(document.versionId);
        return version ? [version] : [];
      }));
      setSelectedDocumentId((current) => current && refresh.has(current) && !versions.has(current) ? undefined : current);
    }
    return Array.from(updates.values()).some((status) => status !== 'worker_unavailable') || refresh.size > 0;
  });

  useEffect(() => {
    if (mode !== 'project' || !capabilityEnabled || !hasPendingScan) return;
    let active = true;
    let timer: number | undefined;
    let request: AbortController | undefined;
    let quietChecks = 0;

    function schedule(delay: number) {
      window.clearTimeout(timer);
      if (!active || document.visibilityState === 'hidden') return;
      timer = window.setTimeout(() => { void check(); }, delay);
    }

    async function check() {
      if (!active || request || document.visibilityState === 'hidden') return;
      const controller = new AbortController();
      request = controller;
      let timedOut = false;
      const requestTimeout = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 10_000);
      try {
        const changed = await pollPlanScans(controller.signal);
        quietChecks = changed ? 0 : quietChecks + 1;
      } catch {
        if (timedOut || !controller.signal.aborted) quietChecks += 1;
      } finally {
        window.clearTimeout(requestTimeout);
        request = undefined;
        schedule(quietChecks >= 3 ? 30_000 : 5_000);
      }
    }

    function visibilityChanged() {
      if (document.visibilityState === 'hidden') {
        window.clearTimeout(timer);
        request?.abort();
      } else {
        schedule(5_000);
      }
    }

    schedule(5_000);
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => {
      active = false;
      request?.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibilityChanged);
    };
  }, [capabilityEnabled, hasPendingScan, mode, projectId]);

  useEffect(() => {
    if (mode !== 'project' || !purchasingEnabled) return;
    let active = true;
    void listProjectPurchasePrices(projectId).then((prices) => {
      if (active) setKnownPrices(prices);
    }).catch(() => { if (active) setKnownPrices([]); });
    return () => { active = false; };
  }, [mode, projectId, purchasingEnabled]);

  const clearPreviewResources = useCallback(async () => {
    const pdf = pdfRef.current;
    pdfRef.current = undefined;
    if (pdf) await pdf.destroy();
    if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
    imageUrlRef.current = undefined;
  }, []);

  const addFiles = useCallback((files: File[], existingDocumentId?: string) => {
    if (!capabilityEnabled) {
      setNotice("Plans & métrés n'est pas activé pour cette entreprise.");
      return;
    }
    const accepted: LocalPlanDocument[] = [];
    const problems: string[] = [];
    for (const file of files) {
      if (!ACCEPTED_TYPES.includes(file.type as (typeof ACCEPTED_TYPES)[number])) {
        problems.push(`${file.name} : format refusé`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        problems.push(`${file.name} : plus de 20 Mo`);
        continue;
      }
      const documentId = crypto.randomUUID();
      accepted.push({
        id: existingDocumentId ?? documentId,
        versionId: crypto.randomUUID(),
        file,
        sizeBytes: file.size,
        name: file.name,
        classification: defaultClassification(file),
        version: 1,
        pageCount: 1,
        status: mode === 'project' ? 'uploading' : 'ready',
      });
    }
    setDocuments((current) => [...current, ...accepted]);
    if (accepted[0]) setSelectedDocumentId((current) => current ?? accepted[0].versionId);
    setNotice(problems.length ? problems.join(' · ') : undefined);
    if (mode === 'project') {
      accepted.forEach((localDocument) => {
        void (async () => {
          try {
            const created = await createPlanUpload(projectId, {
              fileName: localDocument.file.name,
              mediaType: localDocument.file.type as 'application/pdf' | 'image/png' | 'image/jpeg',
              sizeBytes: localDocument.file.size,
              classification: localDocument.classification,
              documentId: existingDocumentId,
            });
            await uploadPlanFile(created.upload, localDocument.file);
            const finalized = await finalizePlanUpload(projectId, created.versionId);
            setDocuments((current) => current.map((document) => document.versionId === localDocument.versionId ? {
              ...document,
              id: created.documentId,
              versionId: created.versionId,
              version: created.versionNumber,
              pageCount: finalized.version.pageCount ?? document.pageCount,
              file: finalized.version.validationStatus === 'validated'
                ? document.file : new File([], document.name, { type: document.file.type }),
              status: finalized.version.validationStatus === 'validated' ? 'ready' : finalized.version.validationStatus,
              scanStatus: finalized.queued ? 'waiting' : undefined,
            } : document));
            setSelectedDocumentId((current) => current === localDocument.versionId ? created.versionId : current);
          } catch (error) {
            const message = error instanceof Error ? error.message : "L'import n'a pas abouti.";
            setDocuments((current) => current.map((document) => document.versionId === localDocument.versionId ? {
              ...document, file: new File([], document.name, { type: document.file.type }), status: 'error', error: message,
            } : document));
            setNotice(message);
          }
        })();
      });
    }
  }, [capabilityEnabled, mode, projectId]);

  useEffect(() => {
    if (mode !== 'demo' || !initialSampleUrl || documents.length) return;
    let active = true;
    const sampleUrls = [initialSampleUrl, additionalSampleUrl].filter((value): value is string => Boolean(value));
    void Promise.all(sampleUrls.map(async (url) => {
      const response = await fetch(url, { credentials: 'same-origin', cache: 'force-cache' });
      if (!response.ok) throw new Error('Échantillon indisponible');
      const blob = await response.blob();
      return new File([blob], url.split('/').at(-1) || 'plan-demo.pdf', { type: 'application/pdf' });
    }))
      .then((samples) => {
        if (active) addFiles(samples);
      })
      .catch(() => {
        if (active) setNotice("L'échantillon n'est pas disponible. Vous pouvez importer un PDF local.");
      });
    return () => { active = false; };
  }, [addFiles, additionalSampleUrl, documents.length, initialSampleUrl, mode]);

  useEffect(() => {
    setPage(pendingDossierPage.current ?? 1);
    pendingDossierPage.current = undefined;
    setDraftPoints([]);
    setSelectedZone([]);
    setViewTransform(DEFAULT_PLAN_VIEW);
    setTool('select');
    setAnalysis(undefined);
    setAnalysisAdmission(undefined);
    setAnalysisConsentFor(undefined);
    setAnalysisError(undefined);
    setAnalyzing(false);
    setTakeoffAnalysis(undefined);
    setTakeoffStatus(undefined);
    setTakeoffAnalyzing(false);
    setTakeoffExpanded(false);
    setSelectedTakeoffId(undefined);
    setSelectedTakeoffFactId(undefined);
    setTakeoffPageSize(undefined);
    setVisualAnalysis(undefined);
    setVisualAdmission(undefined);
    setVisionConsentFor(undefined);
    setVisualAnalysisError(undefined);
    setVisualAnalyzing(false);
    setVisualAnalysisRecorded(false);
    analysisRequestRef.current += 1;
    takeoffRequestRef.current += 1;
    visualAnalysisRequestRef.current += 1;
  }, [selectedDocumentId]);

  useEffect(() => {
    setDraftPoints([]);
    setSelectedZone([]);
    setViewTransform(DEFAULT_PLAN_VIEW);
    setAnalysis(undefined);
    setAnalysisAdmission(undefined);
    setAnalysisConsentFor(undefined);
    setAnalysisError(undefined);
    setAnalyzing(false);
    setTakeoffAnalysis(undefined);
    setTakeoffStatus(undefined);
    setTakeoffAnalyzing(false);
    setTakeoffExpanded(false);
    setSelectedTakeoffId(undefined);
    setSelectedTakeoffFactId(undefined);
    setTakeoffPageSize(undefined);
    setVisualAnalysis(undefined);
    setVisualAdmission(undefined);
    setVisionConsentFor(undefined);
    setVisualAnalysisError(undefined);
    setVisualAnalyzing(false);
    setVisualAnalysisRecorded(false);
    analysisRequestRef.current += 1;
    takeoffRequestRef.current += 1;
    visualAnalysisRequestRef.current += 1;
  }, [page]);

  useEffect(() => {
    if (!selectedFile || !selectedVersionId || !canvasRef.current) return;
    if (!selectedFile.size && selectedPreviewUrl) {
      let active = true;
      setLoadingPage(true);
      void fetch(selectedPreviewUrl, { credentials: 'omit', cache: 'no-store' }).then(async (response) => {
        if (!response.ok) throw new Error('Aperçu temporaire expiré. Rechargez la page.');
        const blob = await response.blob();
        if (!active) return;
        setDocuments((current) => current.map((document) => document.versionId === selectedVersionId
          ? { ...document, file: new File([blob], selectedName || document.name, { type: blob.type || selectedFile.type }) }
          : document));
      }).catch((error) => active && setNotice(error instanceof Error ? error.message : "L'aperçu ne peut pas être chargé."))
        .finally(() => active && setLoadingPage(false));
      return () => { active = false; };
    }
    let active = true;
    const canvas = canvasRef.current;
    const context = canvas.getContext('2d');
    if (context) context.clearRect(0, 0, canvas.width, canvas.height);
    setLoadingPage(true);
    setRenderedPageSize(undefined);
    setTextOrigin('pdf');
    setPageText([]);

    void clearPreviewResources().then(async () => {
      if (!active) return;
      try {
        if (selectedFile.type === 'application/pdf') {
          const preview = await openPdfPreview(await selectedFile.arrayBuffer());
          if (!active) {
            await preview.destroy();
            return;
          }
          pdfRef.current = preview;
          setDocuments((current) => current.map((document) =>
            document.versionId === selectedVersionId && document.pageCount !== preview.pageCount
              ? { ...document, pageCount: preview.pageCount }
              : document));
          const excerpts = await preview.renderPage(Math.min(page, preview.pageCount), canvas);
          if (active) {
            setPageText(excerpts);
            setRenderedPageSize({ width: canvas.width, height: canvas.height });
          }
        } else {
          const url = URL.createObjectURL(selectedFile);
          imageUrlRef.current = url;
          const image = new Image();
          image.onload = () => {
            if (!active) return;
            if (image.naturalWidth * image.naturalHeight > MAX_IMAGE_PIXELS) {
              setNotice("Cette image dépasse la limite de 16 millions de pixels.");
              setLoadingPage(false);
              return;
            }
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;
            canvas.getContext('2d', { alpha: false })?.drawImage(image, 0, 0);
            setRenderedPageSize({ width: canvas.width, height: canvas.height });
            setLoadingPage(false);
          };
          image.onerror = () => active && setNotice("Cette image ne peut pas être affichée.");
          image.src = url;
        }
      } catch (error) {
        if (active) setNotice(error instanceof Error ? error.message : "Le document ne peut pas être lu.");
      } finally {
        if (active && selectedFile.type === 'application/pdf') setLoadingPage(false);
      }
    });
    return () => {
      active = false;
    };
  }, [clearPreviewResources, page, selectedFile, selectedName, selectedPreviewUrl, selectedVersionId]);

  useEffect(() => () => { void clearPreviewResources(); }, [clearPreviewResources]);

  const overlayMeasurements = useMemo(() => selectedDocument
    ? measurements.filter((measurement) =>
        measurement.documentVersionId === selectedDocument.versionId && measurement.pageNumber === page)
    : [], [measurements, page, selectedDocument]);
  const dimensionRead = useMemo(() => readPlanDimensions(pageText, textOrigin), [pageText, textOrigin]);

  useEffect(() => {
    setSelectedExcerptIndices(new Set(dimensionRead.candidates.map((candidate) => candidate.excerptIndex)));
  }, [dimensionRead]);

  useEffect(() => {
    setAnalysisAdmission(undefined);
    setAnalysisConsentFor(undefined);
  }, [analysisConsentKey]);

  async function removeDocument(document: LocalPlanDocument) {
    if (mode === 'project') {
      setSaving(true);
      try {
        await deletePlanDocument(projectId, document.id);
      } catch (error) {
        setNotice(error instanceof Error ? error.message : 'Ce document ne peut pas être supprimé.');
        setSaving(false);
        return;
      }
      setSaving(false);
    }
    setDocuments((current) => current.filter((candidate) => candidate.id !== document.id));
    setSelectedDocumentId((current) => current === document.versionId ? undefined : current);
  }

  function handleCanvasClick(event: React.MouseEvent<SVGSVGElement>) {
    if (tool === 'select' || !selectedDocument) return;
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return;
    const cursor = event.currentTarget.createSVGPoint();
    cursor.x = event.clientX;
    cursor.y = event.clientY;
    const source = cursor.matrixTransform(matrix.inverse());
    const point = clampPoint({
      x: source.x / 1000,
      y: source.y / 1000,
    });
    if (tool === 'zone') {
      setSelectedZone((current) => current.length >= 2 ? [point] : [...current, point]);
      return;
    }
    setDraftPoints((current) => {
      if (tool === 'calibrate') return current.length >= 2 ? [point] : [...current, point];
      return [...current, point];
    });
  }

  function beginPan(event: React.PointerEvent<HTMLDivElement>) {
    const fingers = panGestureRef.current;
    if (tool !== 'select' || event.button !== 0 || fingers.size >= 2) return;
    if (fingers.size && event.pointerType !== 'touch') return;
    event.currentTarget.setPointerCapture(event.pointerId);
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  function movePan(event: React.PointerEvent<HTMLDivElement>) {
    const fingers = panGestureRef.current;
    const previous = fingers.get(event.pointerId);
    if (!previous || tool !== 'select') return;
    const next = { x: event.clientX, y: event.clientY };
    fingers.set(event.pointerId, next);
    const other = Array.from(fingers.values()).find(point => point !== next);
    if (!other) {
      setViewTransform(current => panPlanView(current, next.x - previous.x, next.y - previous.y));
      return;
    }
    const bounds = canvasRef.current?.parentElement?.getBoundingClientRect();
    if (!bounds) return;
    const relative = (point: { x: number; y: number }) => ({
      x: point.x - bounds.left - bounds.width / 2 + viewTransform.panX,
      y: point.y - bounds.top - bounds.height / 2 + viewTransform.panY,
    });
    const anchor = relative(other);
    setViewTransform(current => pinchPlanView(current, [relative(previous), anchor], [relative(next), anchor]));
  }

  function endPan(event: React.PointerEvent<HTMLDivElement>) {
    if (!panGestureRef.current.delete(event.pointerId)) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function zoomWithWheel(event: React.WheelEvent<HTMLDivElement>) {
    if (!event.ctrlKey) return;
    event.preventDefault();
    setViewTransform((current) => zoomPlanView(current, event.deltaY < 0 ? 1.1 : 0.9));
  }

  async function toggleReaderFullscreen() {
    try {
      if (document.fullscreenElement === readerFullscreenRef.current) await document.exitFullscreen();
      else await readerFullscreenRef.current?.requestFullscreen();
    } catch {
      setNotice("Le plein écran n'est pas disponible dans ce navigateur.");
    }
  }

  function saveCalibration() {
    const distance = Number(knownDistance.replace(',', '.'));
    if (draftPoints.length !== 2 || !Number.isFinite(distance) || distance <= 0 || !pageKey) {
      setNotice('Placez deux points puis indiquez une distance positive.');
      return;
    }
    setCalibrations((current) => ({
      ...current,
      [pageKey]: {
        page,
        points: [draftPoints[0], draftPoints[1]],
        knownDistance: distance,
        unit: 'm',
        pageSize: {
          width: canvasRef.current?.width || 1,
          height: canvasRef.current?.height || 1,
        },
      },
    }));
    setDraftPoints([]);
    setTool('length');
    setNotice(`Page calibrée sur ${distance.toLocaleString('fr-FR')} m.`);
  }

  async function saveMeasurement() {
    if (!selectedDocument || !(['length', 'area', 'count'] as Tool[]).includes(tool)) return;
    const kind = tool as MeasurementKind;
    if (draftPoints.length < requiredPointCount(kind)) {
      setNotice(`${TOOL_LABELS[kind]} : ${requiredPointCount(kind)} point(s) minimum.`);
      return;
    }
    try {
      const quantity = calculateQuantity(kind, draftPoints, calibration);
      const unit = kind === 'length' ? 'm' : kind === 'area' ? 'm²' : 'u';
      const method: MeasurementMethod = kind === 'count' ? 'manual' : 'geometric';
      const measurement: WorkspaceMeasurement = {
        id: uid('measurement'),
        documentVersionId: selectedDocument.versionId,
        pageNumber: page,
        kind,
        label: label.trim() || TOOL_LABELS[kind],
        lot: lot.trim() || 'Autre',
        quantity,
        unit,
        method,
        source: {
          page,
          lot: lot.trim() || 'Autre',
          normalizedPoints: draftPoints,
          pageSize: {
            width: canvasRef.current?.width || 1,
            height: canvasRef.current?.height || 1,
            unit: 'px',
          },
          scale: calibration ? {
            referencePoints: calibration.points,
            drawingUnits: Math.hypot(
              (calibration.points[1].x - calibration.points[0].x) * calibration.pageSize.width,
              (calibration.points[1].y - calibration.points[0].y) * calibration.pageSize.height,
            ),
            realUnits: calibration.knownDistance,
            unit: 'm',
          } : undefined,
        },
        assumptions: kind === 'count' ? [] : ['Échelle calibrée par l’utilisateur sur cette page.'],
        status: 'needs_review',
        validatedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setSaving(true);
      const persisted = mode === 'project'
        ? (await savePlanMeasurement(projectId, {
            documentVersionId: measurement.documentVersionId,
            pageNumber: measurement.pageNumber,
            kind: measurement.kind,
            label: measurement.label,
            quantity: measurement.quantity,
            unit: measurement.unit,
            method: measurement.method,
            source: measurement.source,
            assumptions: measurement.assumptions,
          })).measurement
        : measurement;
      const workspaceMeasurement = { ...persisted, lot: persisted.source.lot || measurement.lot };
      setMeasurements((current) => [...current, workspaceMeasurement]);
      setSelectedMeasurementId(workspaceMeasurement.id);
      setDraftPoints([]);
      setProposalCreated(false);
      setNotice('Métré ajouté. Il reste à vérifier.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Ce métré ne peut pas être calculé.');
    } finally {
      setSaving(false);
    }
  }

  async function validateMeasurement(id: string) {
    setSaving(true);
    try {
      const currentMeasurement = measurements.find((measurement) => measurement.id === id);
      if (!currentMeasurement) return;
      const persisted = mode === 'project'
        ? (await validatePlanMeasurement(projectId, id, true)).measurement
        : { ...currentMeasurement, status: 'validated' as const, validatedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      setMeasurements((current) => current.map((measurement) => measurement.id === id ? { ...persisted, lot: measurement.lot } : measurement));
      setProposalCreated(false);
      setNotice('Métré validé.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'La validation a échoué.');
    } finally {
      setSaving(false);
    }
  }

  async function correctMeasurement() {
    if (!selectedMeasurement || selectedMeasurement.source.knowledgeFactId) return;
    const quantity = Number(correctionQuantity.replace(',', '.'));
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setNotice('Saisissez une quantité positive.');
      return;
    }
    setSaving(true);
    try {
      const corrected = {
        ...selectedMeasurement,
        quantity,
        method: 'manual' as const,
        status: 'needs_review' as const,
        validatedAt: null,
        assumptions: [...selectedMeasurement.assumptions, 'Quantité corrigée manuellement par un utilisateur.'],
        source: { ...selectedMeasurement.source, lot: selectedMeasurement.lot },
        updatedAt: new Date().toISOString(),
      };
      const persisted = mode === 'project'
        ? (await savePlanMeasurement(projectId, {
            measurementId: corrected.id,
            documentVersionId: corrected.documentVersionId,
            pageNumber: corrected.pageNumber,
            kind: corrected.kind,
            label: corrected.label,
            quantity: corrected.quantity,
            unit: corrected.unit,
            method: corrected.method,
            source: corrected.source,
            assumptions: corrected.assumptions,
          })).measurement
        : corrected;
      setMeasurements((current) => current.map((measurement) => measurement.id === corrected.id ? { ...persisted, lot: persisted.source.lot || measurement.lot } : measurement));
      setProposalCreated(false);
      setProposalId(undefined);
      setDraftEstimateId(undefined);
      setNotice('Correction enregistrée. Une nouvelle validation est nécessaire.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "La correction n'a pas été enregistrée.");
    } finally {
      setSaving(false);
    }
  }

  async function addExplicitDimension(candidate: ReturnType<typeof readPlanDimensions>['candidates'][number]) {
    if (!selectedDocument || candidate.conflict) return;
    const kind: MeasurementKind = candidate.unit === 'm²' ? 'area' : candidate.unit === 'u' ? 'count' : 'length';
    const now = new Date().toISOString();
    const measurement: WorkspaceMeasurement = {
      id: uid('measurement'),
      documentVersionId: selectedDocument.versionId,
      pageNumber: page,
      kind,
      label: candidate.label,
      lot: lot.trim() || 'Autre',
      quantity: candidate.value,
      unit: candidate.unit,
      method: 'explicit_dimension',
      source: {
        page,
        lot: lot.trim() || 'Autre',
        pageSize: { width: canvasRef.current?.width || 1, height: canvasRef.current?.height || 1, unit: 'px' },
        normalizedPoints: [],
        explicitText: candidate.text,
      },
      assumptions: ['Valeur lue dans le texte du document. À rapprocher visuellement de l’ouvrage.'],
      status: 'needs_review',
      validatedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    setSaving(true);
    try {
      const persisted = mode === 'project'
        ? (await savePlanMeasurement(projectId, {
            documentVersionId: measurement.documentVersionId,
            pageNumber: measurement.pageNumber,
            kind: measurement.kind,
            label: measurement.label,
            quantity: measurement.quantity,
            unit: measurement.unit,
            method: measurement.method,
            source: measurement.source,
            assumptions: measurement.assumptions,
          })).measurement
        : measurement;
      setMeasurements((current) => [...current, { ...persisted, lot: persisted.source.lot || measurement.lot }]);
      setNotice('Cote ajoutée comme proposition à vérifier.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "La cote n'a pas pu être ajoutée.");
    } finally {
      setSaving(false);
    }
  }

  async function readSelectedZone() {
    if (!allowZone || selectedZone.length !== 2 || !canvasRef.current || takeoffAnalyzing || zoneBusy) return;
    setZoneBusy(true);
    setZoneReading(undefined);
    const selection = { points: selectedZone, key: zoneKey };
    try {
      const lines = await readPlanZone(canvasRef.current, selectedZone, viewTransform.rotation);
      setZoneReading({ ...selection, lines, message: lines.length
        ? 'Repères OCR à vérifier. Sélectionnez une ligne pour la situer. Aucun transfert au devis.'
        : 'Aucun texte lisible. Ajustez la zone ou tournez le plan.' });
    } catch (error) {
      setZoneReading({ ...selection, lines: [], message: error instanceof Error ? error.message : 'Lecture locale interrompue.' });
    } finally {
      setZoneBusy(false);
    }
  }

  async function analyzeCurrentPage() {
    if (zoneBusy) return;
    if (!selectedDocument || !selectedFile || !canvasRef.current || loadingPage) return;
    if (!localCapabilities.autoTakeoff) {
      setTakeoffStatus('Les propositions automatiques ne sont pas ouvertes pour cette entreprise. La mesure manuelle reste disponible.');
      return;
    }
    if (selectedFile.type !== 'application/pdf' && !localCapabilities.localOcr) {
      setTakeoffStatus("L’OCR local n’est pas ouvert pour cette entreprise. L’image reste mesurable manuellement.");
      return;
    }
    const requestId = takeoffRequestRef.current + 1;
    takeoffRequestRef.current = requestId;
    setTakeoffAnalysis(undefined);
    setSelectedTakeoffId(undefined);
    setSelectedTakeoffFactId(undefined);
    setTakeoffProgress(0);
    setTakeoffAnalyzing(true);
    setTakeoffStatus(selectedFile.type === 'application/pdf' ? 'Lecture de la structure du PDF…' : 'Lecture OCR locale de la page…');
    try {
      let input: TakeoffInput;
      if (selectedFile.type === 'application/pdf') {
        const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString();
        input = await extractPdfTakeoffInput(new Uint8Array(await selectedFile.arrayBuffer()), {
          documentId: selectedDocument.id,
          versionId: selectedDocument.versionId,
          page,
        });
        if (input.textRuns.length < 2) {
          if (!localCapabilities.localOcr) {
            setTakeoffStatus("Cette page est un scan. L’OCR local n’est pas ouvert pour cette entreprise ; aucun texte n’a été lu.");
            return;
          }
          setTakeoffStatus('Page scannée détectée · OCR local en cours…');
          const ocr = await recognizePlanCanvas(canvasRef.current, setTakeoffProgress, input.vectorPaths?.length);
          input = mergeOcrTextRuns(input, ocr.textRuns);
          if (takeoffRequestRef.current !== requestId) return;
          setTextOrigin('ocr');
          setPageText(ocr.textRuns.map((run) => run.text));
          setTakeoffStatus(`${ocr.textRuns.length} ligne(s) lue(s) localement · analyse des cotes…`);
        } else {
          setTakeoffStatus('Analyse déterministe des textes et contours…');
        }
      } else {
        const ocr = await recognizePlanCanvas(canvasRef.current, setTakeoffProgress);
        input = {
          documentId: selectedDocument.id,
          versionId: selectedDocument.versionId,
          page,
          pageSize: { width: canvasRef.current.width, height: canvasRef.current.height, unit: 'px' as const },
          textRuns: ocr.textRuns,
        };
        if (takeoffRequestRef.current !== requestId) return;
        setTextOrigin('ocr');
        setPageText(ocr.textRuns.map((run) => run.text));
        setTakeoffStatus(`${ocr.textRuns.length} ligne(s) lue(s) localement · analyse des cotes…`);
      }
      const result = await analyzePlanTakeoff(input);
      if (takeoffRequestRef.current !== requestId) return;
      setTakeoffAnalysis(result);
      setTakeoffPageSize(input.pageSize);
      setSelectedTakeoffId(result.measurements[0]?.id);
      setTakeoffStatus(result.measurements.length
        ? `${result.measurements.length} proposition(s) à contrôler sur le plan.`
        : 'Aucune quantité fiable proposée. Les données manquantes sont précisées ci-dessous.');
    } catch (error) {
      if (takeoffRequestRef.current === requestId) {
        setTakeoffStatus(error instanceof Error ? error.message : "L’analyse locale n’a pas abouti.");
      }
    } finally {
      if (takeoffRequestRef.current === requestId) {
        setTakeoffProgress(0);
        setTakeoffAnalyzing(false);
      }
    }
  }

  async function loadKnowledgeSample() {
    try {
      const response = await fetch('/plans-takeoff-corpus/chantier-temoin-v133.pdf');
      if (!response.ok) throw new Error('Dossier témoin indisponible.');
      const bytes = await response.arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (hash !== SYNTHETIC_KNOWLEDGE_SHA) throw new Error('Dossier témoin non reconnu.');
      const name = 'chantier-temoin-v133.pdf';
      setDocuments((current) => current.some((document) => document.versionId === SYNTHETIC_KNOWLEDGE_VERSION) ? current : [...current, {
        id: SYNTHETIC_KNOWLEDGE_DOCUMENT, versionId: SYNTHETIC_KNOWLEDGE_VERSION,
        file: new File([bytes], name, { type: 'application/pdf' }), name, sizeBytes: bytes.byteLength,
        classification: 'floor_plan', version: 1, pageCount: 4, status: 'ready',
      }]);
      setSelectedDocumentId(SYNTHETIC_KNOWLEDGE_VERSION);
      setVerifiedFixture(true);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Dossier témoin indisponible.');
    }
  }

  async function writeKnowledge(draft: KnowledgeDraft, previousId?: string) {
    if (knowledgeWorking) return undefined;
    const previous = activeKnowledge.find((fact) => fact.id === previousId);
    if (previousId && !previous) return undefined;
    if (typeof draft.value === 'number' && (!Number.isFinite(draft.value) || draft.value < 0
      || (draft.unit !== 'u' && draft.value <= 0) || (draft.kind === 'ceiling_height' && draft.value > 100)
      || (draft.unit === 'u' && !Number.isSafeInteger(draft.value)))) {
      setNotice('Vérifiez la valeur et son unité.');
      return undefined;
    }
    const existing = !previousId && activeKnowledge.find((fact) => sameKnowledgeSubject(fact, draft) && fact.status === draft.status);
    if (existing && existing.value === draft.value) return existing;
    setKnowledgeWorking(true);
    try {
      let result: KnowledgeFact | undefined;
      if (mode === 'project') {
        const id = await saveProjectKnowledge(projectId, crypto.randomUUID(), draft, previousId);
        const facts = await listProjectKnowledge(projectId);
        setKnowledgeFacts(facts);
        result = facts.find((fact) => fact.id === id);
      } else {
        const version = previous?.source_version_id ?? draft.sourceVersionId;
        const document = documents.find((item) => item.versionId === version);
        result = {
          id: crypto.randomUUID(), previous_id: previous?.id ?? null, revision: (previous?.revision ?? 0) + 1,
          kind: draft.kind, label: draft.label, value: draft.value, unit: draft.unit ?? null,
          method: previous?.value === draft.value ? previous.method : draft.method, status: draft.status,
          level: previous?.level ?? draft.level ?? null, room: previous?.room ?? draft.room ?? null,
          work: previous?.work ?? draft.work ?? null, source_version_id: version ?? null,
          source_page: previous?.source_page ?? draft.sourcePage ?? null,
          source_zone: previous?.source_zone ?? draft.sourceZone ?? null,
          hypotheses: draft.hypotheses ?? null, document_name: document?.name ?? null,
          document_id: document?.id ?? null, document_revision: document?.version ?? null,
          source_available: !version || !!document, created_at: new Date().toISOString(),
        };
        const written = result;
        setKnowledgeFacts((current) => [written, ...current]);
      }
      if (previous) {
        setMeasurements((current) => current.map((measurement) =>
          measurement.source.knowledgeFactId === previous.id
            ? { ...measurement, status: 'rejected', validatedAt: null } : measurement));
        setProposalCreated(false);
        setProposalId(undefined);
        proposalOperationKeyRef.current = undefined;
        applyOperationKeyRef.current = undefined;
      }
      setNotice(previous ? 'Nouvelle version enregistrée. Recalculez les volumes liés avant de les valider.' : 'Information enregistrée.');
      return result;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Information indisponible.');
      return undefined;
    } finally {
      setKnowledgeWorking(false);
    }
  }

  function goToPlan(versionId: string, pageNumber: number) {
    if (versionId !== selectedDocumentId) pendingDossierPage.current = pageNumber;
    setSelectedDocumentId(versionId);
    setPage(pageNumber);
    planViewRef.current?.scrollIntoView({ block: 'start' });
  }

  function openKnowledgeSource(fact: KnowledgeFact) {
    if (!fact.source_version_id || !fact.source_page) return;
    setKnowledgeSource(fact);
    const dossierPage = dossierPages.find((item) =>
      item.document.versionId === fact.source_version_id && item.page === fact.source_page);
    if (dossierPage) openDossierPage(dossierPage);
    else goToPlan(fact.source_version_id, fact.source_page);
  }

  async function applyHeightSuggestion(suggestion: DossierHeightSuggestion) {
    if (knowledgeWorking || saving) return;
    const draft = heightKnowledge(suggestion);
    const candidates = activeKnowledge.filter((fact) => sameKnowledgeSubject(fact, draft)
      && fact.status === 'validated' && fact.source_available);
    if (new Set(candidates.map((fact) => fact.value)).size > 1) {
      setNotice('Plusieurs hauteurs sont validées pour cette source. Corrigez la contradiction dans les informations.');
      return;
    }
    const fact = candidates[0] ?? await writeKnowledge(draft);
    if (!fact) return;
    const proposal = volumeFromKnowledge(suggestion, fact);
    openDossierPage(suggestion.areaSource.page, undefined, suggestion.areaSource.measurement.id);
    await addAutomaticProposal(proposal, suggestion.areaSource.page.pageSize, fact.id);
  }

  function automaticProposalAlreadyAdded(proposalId: string) {
    return measurements.some((measurement) => measurement.assumptions.includes(`Proposition automatique ${proposalId}.`));
  }

  function openDossierPage(sourcePage: DossierPage, factId?: string, measurementId?: string) {
    if (!documents.some(({ versionId, status }) => versionId === sourcePage.document.versionId && status === 'ready')) return;
    if (sourcePage.document.versionId !== selectedDocumentId) pendingDossierPage.current = sourcePage.page;
    setSelectedDocumentId(sourcePage.document.versionId);
    setPage(sourcePage.page);
    setTakeoffAnalysis(undefined);
    setTakeoffPageSize(undefined);
    setSelectedTakeoffId(measurementId);
    setSelectedTakeoffFactId(factId);
    setDossierSource({ page: sourcePage, factId, measurementId });
    planViewRef.current?.scrollIntoView({ block: 'start' });
  }

  async function addAutomaticProposal(proposal: TakeoffMeasurement, sourcePageSize = takeoffPageSize, knowledgeFactId?: string) {
    const sourceDocument = documents.find((document) => document.versionId === proposal.source.documentVersionId);
    if (!sourceDocument || proposal.status === 'blocked' || dossierBlockedMeasurements.has(proposal.id)
      || dossierBlocked.has(dossierPageKey(proposal.source.documentVersionId, proposal.source.page))
      || automaticProposalAlreadyAdded(proposal.id)) return;
    const now = new Date().toISOString();
    const canVerifyGeometry = (proposal.method === 'vector_geometry' || proposal.heightMeters !== undefined)
      && Boolean(proposal.source.scale && sourcePageSize);
    const method: MeasurementMethod = canVerifyGeometry ? 'geometric' : 'explicit_dimension';
    const heightMeters = proposal.heightMeters;
    const pageSize = sourcePageSize ?? { width: canvasRef.current?.width || 1, height: canvasRef.current?.height || 1, unit: 'px' as const };
    const measurement: WorkspaceMeasurement = {
      id: uid('measurement'),
      documentVersionId: sourceDocument.versionId,
      pageNumber: proposal.source.page,
      kind: proposal.kind,
      label: proposal.label,
      lot: proposal.lot,
      quantity: proposal.exactQuantity ?? proposal.quantity,
      unit: proposal.unit,
      method,
      source: {
        page: proposal.source.page,
        lot: proposal.lot,
        pageSize,
        normalizedPoints: proposal.source.normalizedPoints,
        explicitText: proposal.source.excerpt,
        heightMeters,
        knowledgeFactId,
        scale: canVerifyGeometry && proposal.source.scale ? {
          referencePoints: [{ x: 0, y: 0 }, { x: 1 / pageSize.width, y: 0 }],
          drawingUnits: 1,
          realUnits: proposal.source.scale.metersPerPoint,
          unit: 'm',
        } : undefined,
      },
      assumptions: [
        ...proposal.assumptions,
        `Proposition automatique ${proposal.id}.`,
        `Méthode source : ${proposal.method} · confiance ${(proposal.confidence * 100).toFixed(0)} %.`,
        ...(heightMeters ? [`Facteur hauteur : ${heightMeters.toFixed(3)} m.`] : []),
        ...(proposal.gross !== undefined ? [`Quantité brute : ${proposal.gross} ${proposal.unit} · déductions : ${proposal.deductions ?? 0} ${proposal.unit} · nette : ${proposal.net ?? proposal.quantity} ${proposal.unit}.`] : []),
      ],
      status: 'needs_review',
      validatedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    setSaving(true);
    try {
      const persisted = mode === 'project'
        ? (await savePlanMeasurement(projectId, {
            documentVersionId: measurement.documentVersionId,
            pageNumber: measurement.pageNumber,
            kind: measurement.kind,
            label: measurement.label,
            quantity: measurement.quantity,
            unit: measurement.unit,
            method: measurement.method,
            source: measurement.source,
            assumptions: measurement.assumptions,
          })).measurement
        : measurement;
      const workspaceMeasurement = { ...persisted, lot: persisted.source.lot || measurement.lot };
      setMeasurements((current) => [...current, workspaceMeasurement]);
      setSelectedMeasurementId(workspaceMeasurement.id);
      setProposalCreated(false);
      setNotice('Proposition ajoutée aux métrés. Contrôlez-la puis validez-la.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "La proposition n’a pas été ajoutée.");
    } finally {
      setSaving(false);
    }
  }

  async function validateLot(lotName: string) {
    const pending = measurements.filter((measurement) => measurement.lot === lotName && measurement.status !== 'validated' && measurement.status !== 'rejected');
    if (!pending.length) return;
    setSaving(true);
    try {
      if (mode === 'project') {
        const results: WorkspaceMeasurement[] = [];
        for (const measurement of pending) {
          const persisted = (await validatePlanMeasurement(projectId, measurement.id, true)).measurement;
          results.push({ ...persisted, lot: persisted.source.lot || measurement.lot });
        }
        const byId = new Map(results.map((measurement) => [measurement.id, measurement]));
        setMeasurements((current) => current.map((measurement) => byId.get(measurement.id) ?? measurement));
      } else {
        const ids = new Set(pending.map((measurement) => measurement.id));
        const now = new Date().toISOString();
        setMeasurements((current) => current.map((measurement) => ids.has(measurement.id)
          ? { ...measurement, status: 'validated', validatedAt: now, updatedAt: now }
          : measurement));
      }
      setProposalCreated(false);
      setNotice(`${pending.length} métré(s) du lot « ${lotName} » validé(s).`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'La validation du lot a échoué. Les validations déjà enregistrées sont conservées.');
      if (mode === 'project') {
        void listPlansAndMeasurements(projectId).then((snapshot) => {
          setMeasurements(snapshot.measurements.map((measurement) => ({ ...measurement, lot: measurement.source.lot || 'Autre' })));
        });
      }
    } finally {
      setSaving(false);
    }
  }

  async function previewPageVisualAnalysis() {
    if (!selectedDocument || !localCapabilities.documentAi || mode !== 'project' || !PLAN_VISION_ENABLED || selectedDocument.pageCount !== 1 || page !== 1) return;
    setVisualPreviewing(true);
    setVisualAdmission(undefined);
    setVisionConsentFor(undefined);
    setVisualAnalysisError(undefined);
    try {
      const { data, error } = await supabase.functions.invoke('analyze-plan-visual', {
        body: { action: 'preview', projectId, versionId: selectedDocument.versionId, page: 1 },
      });
      if (error) throw error;
      setVisualAdmission(parseRemoteAdmission(data));
    } catch (error) {
      setVisualAnalysisError(visualAnalysisFailureMessage(error));
    } finally {
      setVisualPreviewing(false);
    }
  }

  async function analyzePageVisually() {
    if (!selectedDocument || !visualAdmission || !localCapabilities.documentAi || visionConsentFor !== pageKey || mode !== 'project' || !PLAN_VISION_ENABLED || selectedDocument.pageCount !== 1 || page !== 1) return;
    setVisionConsentFor(undefined);
    const requestId = visualAnalysisRequestRef.current + 1;
    visualAnalysisRequestRef.current = requestId;
    setVisualAnalyzing(true);
    setVisualAnalysis(undefined);
    setVisualAnalysisRecorded(false);
    setVisualAnalysisError(undefined);
    try {
      const { data, error } = await supabase.functions.invoke('analyze-plan-visual', {
        body: {
          action: 'analyze', projectId, versionId: selectedDocument.versionId, page: 1,
          consent: { accepted: true, provider: 'openai', version: visualAdmission.requiresConsentVersion },
        },
      });
      if (error) throw error;
      if (visualAnalysisRequestRef.current !== requestId) return;
      const observations = Array.isArray(data?.observations)
        ? data.observations.filter((observation: VisualPlanObservation) => (
            typeof observation?.kind === 'string'
            && typeof observation?.text === 'string'
            && Array.isArray(observation?.zone)
            && observation.zone.length === 4
            && observation.zone.every(Number.isFinite)
          )).map((observation: VisualPlanObservation) => ({
            kind: observation.kind.slice(0, 80),
            text: observation.text.slice(0, 500),
            evidence: observation.evidence,
            zone: observation.zone.map((value) => Math.min(1, Math.max(0, value))) as [number, number, number, number],
          }))
        : [];
      setVisualAnalysis({
        actualCost: costOfRun(data?.cached, data?.processing?.actualCostUsdMicros),
        observations,
        questions: Array.isArray(data?.questions) ? data.questions.filter((question: unknown) => typeof question === 'string').slice(0, 12) : [],
        cached: data?.cached === true,
      });
    } catch (error) {
      if (visualAnalysisRequestRef.current !== requestId) return;
      setVisualAnalysisError(visualAnalysisFailureMessage(error));
    } finally {
      if (visualAnalysisRequestRef.current === requestId) setVisualAnalyzing(false);
    }
  }

  function showRecordedVisualAnalysis() {
    if (!recordedVision) return;
    setVisualAnalysis({
      observations: recordedVision.observations.flatMap((observation): VisualPlanObservation[] => {
        if (observation.zone.length !== 4 || !observation.zone.every(Number.isFinite)) return [];
        return [{
          kind: observation.kind,
          text: observation.text,
          zone: observation.zone.map((value) => Math.min(1, Math.max(0, value))) as [number, number, number, number],
        }];
      }),
      questions: recordedVision.questions,
      cached: true,
    });
    setVisualAnalysisRecorded(true);
    setVisualAnalysisError(undefined);
  }

  async function createQuoteProposal() {
    if (!validatedMeasurements.length) return;
    setSaving(true);
    try {
      if (mode === 'project') {
        proposalOperationKeyRef.current ??= crypto.randomUUID();
        const draft = buildPricingBasisDraft(validatedMeasurements.map((measurement) => measurement.id), pricingInputs);
        const pricing = purchasingEnabled ? preparePricingInputsForQuoteProposal(draft) : undefined;
        const result = await createPlanQuoteProposal(projectId, draft.selectedMeasurementIds, proposalOperationKeyRef.current, pricing);
        setProposalId(result.proposal.id);
      } else {
        setProposalId('demo-proposal');
      }
      setProposalCreated(true);
      setNotice(undefined);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "La proposition n'a pas pu être créée.");
    } finally {
      setSaving(false);
    }
  }

  async function createDraftEstimate() {
    if (!proposalId) return;
    setSaving(true);
    try {
      if (mode === 'project') {
        applyOperationKeyRef.current ??= crypto.randomUUID();
        const result = await applyPlanQuoteProposal(projectId, proposalId, applyOperationKeyRef.current);
        setDraftEstimateId(result.estimate.id);
      } else {
        setDraftEstimateId('demo-draft');
      }
      setNotice(undefined);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Le brouillon n'a pas pu être créé.");
    } finally {
      setSaving(false);
    }
  }

  async function previewTextExcerpts() {
    if (!selectedDocument || !localCapabilities.documentAi || !submittedExcerpts.length || mode === 'demo') return;
    setAnalysisPreviewing(true);
    setAnalysisAdmission(undefined);
    setAnalysisConsentFor(undefined);
    setAnalysisError(undefined);
    try {
      const { data, error } = await supabase.functions.invoke('analyze-plan-page', {
        body: { action: 'preview', projectId, versionId: selectedDocument.versionId, page, excerpts: submittedExcerpts },
      });
      if (error) throw error;
      setAnalysisAdmission(parseRemoteAdmission(data));
    } catch {
      setAnalysisError("L'estimation de l'analyse distante n'a pas abouti. Aucun extrait ne peut être envoyé.");
    } finally {
      setAnalysisPreviewing(false);
    }
  }

  async function analyzeTextExcerpts() {
    if (!selectedDocument || !analysisAdmission || analysisConsentFor !== analysisConsentKey || !localCapabilities.documentAi || !submittedExcerpts.length || mode === 'demo') return;
    const requestId = analysisRequestRef.current + 1;
    analysisRequestRef.current = requestId;
    setAnalysisConsentFor(undefined);
    setAnalyzing(true);
    setAnalysisError(undefined);
    try {
      const { data, error } = await supabase.functions.invoke('analyze-plan-page', {
        body: {
          action: 'analyze', projectId,
          versionId: selectedDocument.versionId,
          page,
          excerpts: submittedExcerpts,
          consent: { accepted: true, provider: 'openai', version: analysisAdmission.requiresConsentVersion },
        },
      });
      if (error) throw error;
      if (analysisRequestRef.current !== requestId) return;
      setAnalysis({
        actualCost: costOfRun(data?.cached, data?.processing?.actualCostUsdMicros),
        observations: Array.isArray(data?.observations) ? data.observations.map((observation: { excerpt: number; label: string }) => ({
          ...observation,
          sourceText: submittedExcerpts[observation.excerpt] ?? 'Extrait source indisponible',
        })) : [],
        questions: Array.isArray(data?.questions) ? data.questions : [],
      });
    } catch {
      if (analysisRequestRef.current === requestId) setAnalysisError("L'analyse n'a pas abouti. Aucun métré n'a été modifié.");
    } finally {
      if (analysisRequestRef.current === requestId) setAnalyzing(false);
    }
  }

  const measurementTool = (['length', 'area', 'count', 'volume'] as Tool[]).includes(tool)
    ? tool as MeasurementKind
    : undefined;
  const hasEnoughPoints = measurementTool !== undefined
    && draftPoints.length >= requiredPointCount(measurementTool);

  return (
    <div className="min-w-0 max-w-full space-y-4" data-testid="plans-workspace">
      {mode === 'demo' && (
        <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-4 py-3 text-sm text-cyan-100">
          Démonstration locale. Les documents restent dans ce navigateur et aucun service IA n’est appelé.
        </div>
      )}
      {mode === 'project' && !loadedCapabilities.loaded && !notice && <p role="status">Vérification des documents…</p>}
      {guide && capabilityEnabled && <p id="atelier-guide" tabIndex={-1} role="status" className="scroll-mt-24 rounded-lg bg-slate-800 p-4 text-slate-100">{guide}</p>}
      {mode === 'project' && loadedCapabilities.loaded && !capabilityEnabled && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
          Plans & métrés reste désactivé pour cette entreprise. Aucun import ni appel IA ne peut partir.
        </div>
      )}

      <Card id="atelier-documents" tabIndex={-1} className="scroll-mt-24 border-slate-800 bg-brand-darkCard">
        <CardHeader className="pb-3">
          <div>
            <CardTitle className="text-xl text-white">Plans & métrés</CardTitle>
            <p className="mt-1 text-sm text-slate-400">Du document source au devis, chaque quantité reste contrôlable.</p>
          </div>
          <nav className="-mx-1 overflow-x-auto px-1 pb-1" aria-label="Parcours Plans et métrés">
            <ol className="flex min-w-max gap-2 text-xs">
              {PLAN_WORKFLOW_STEPS.map(([label, target], index) => (
                <li key={target}>
                  <a href={`#${target}`} className="inline-flex min-h-9 items-center rounded-full border border-slate-700 px-3 py-1.5 text-slate-300 transition hover:border-cyan-500/60 hover:text-cyan-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400">
                    <span className="mr-1.5 text-cyan-300">{index + 1}</span>{label}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </CardHeader>
        <CardContent className="space-y-4">
          <div
            id="atelier-import" tabIndex={-1} style={{ scrollMarginTop: '6rem' }}
            onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              addFiles(Array.from(event.dataTransfer.files));
            }}
            className={cn(
              'flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-6 text-center transition-colors',
              dragging ? 'border-cyan-400 bg-cyan-500/10' : 'border-slate-700 bg-slate-950/30',
            )}
          >
            <Upload className="h-6 w-6 text-cyan-300" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium text-white">Déposez plusieurs plans ou photos</p>
            <p className="mt-1 text-xs text-slate-400">PDF, PNG ou JPEG · 20 Mo maximum par fichier</p>
            <Button type="button" variant="outline" size="sm" className="mt-3" disabled={!capabilityEnabled} onClick={() => fileInputRef.current?.click()}>
              Choisir des fichiers
            </Button>
            <input ref={fileInputRef} className="sr-only" type="file" multiple accept="application/pdf,image/png,image/jpeg"
              onChange={(event) => {
                addFiles(Array.from(event.target.files ?? []));
                event.target.value = '';
              }} />
          </div>

          {notice && (
            <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100" role="status">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice(undefined)} aria-label="Fermer" className="ml-auto"><X className="h-4 w-4" /></button>
            </div>
          )}

          {documents.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {documents.map((document) => (
                <div key={document.versionId} className={cn('flex min-w-0 items-center rounded-lg border',
                    selectedDocumentId === document.versionId ? 'border-cyan-500 bg-cyan-500/10' : 'border-slate-800 bg-slate-950/30 hover:border-slate-700')}>
                <button type="button" onClick={() => setSelectedDocumentId(document.versionId)} aria-pressed={selectedDocumentId === document.versionId} className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left">
                  {document.file.type === 'application/pdf' ? <FileText className="h-5 w-5 shrink-0 text-cyan-300" /> : <FileImage className="h-5 w-5 shrink-0 text-cyan-300" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-white">{document.name}</span>
                    <span className="block text-xs text-slate-400">v{document.version} · {bytesLabel(document.sizeBytes)}</span>
                    {mode === 'project' && <span className={cn('block text-xs', document.status === 'ready' ? 'text-emerald-300' : 'text-amber-300')}>{documentStatusLabel(document)}</span>}
                  </span>
                </button>
                <Button type="button" variant="ghost" size="icon" aria-label={`Supprimer ${document.name}`} disabled={saving || document.status === 'uploading'} onClick={() => void removeDocument(document)} className="mr-1 text-slate-500 hover:text-red-300"><X className="h-4 w-4" /></Button>
                </div>
              ))}
            </div>
          )}
          {mode === 'project' && selectedListDocument && (
            <p className={selectedListDocument.status === 'quarantined' && selectedListDocument.scanStatus ? 'text-sm text-slate-300' : 'sr-only'} role="status">
              <span className="sr-only">{selectedListDocument.name} · {documentStatusLabel(selectedListDocument)} </span>
              {selectedListDocument.status === 'quarantined' && selectedListDocument.scanStatus
                && scanInstructions(selectedListDocument.scanStatus)}
            </p>
          )}
        </CardContent>
      </Card>

      {mode === 'demo' && <Button type="button" variant="outline" size="sm" onClick={() => void loadKnowledgeSample()}>
        Ouvrir le dossier témoin V1.3.3
      </Button>}
      {capabilityEnabled && localCapabilities.autoTakeoff && (
        <div id="atelier-analysis" tabIndex={-1} className="scroll-mt-24">
          <PlanDossier key={projectId} documents={documents.filter(({ status }) => status === 'ready')}
            localOcr={localCapabilities.localOcr === true}
            onOpen={openDossierPage}
            persistence={verifiedFixture ? {
              scope: projectId, consent: 'synthetic-fixture', allowedVersionIds: [SYNTHETIC_KNOWLEDGE_VERSION],
            } : undefined}
            onUseHeightSuggestion={(suggestion) => void applyHeightSuggestion(suggestion)}
            onReview={(pages, blocked, reconciliation) => {
              setDossierPages(pages);
              setDossierBlockedMeasurements(reconciliation.blockedMeasurementIds);
              setDossierSource(undefined);
              setDossierBlocked((current) => {
                const next = new Set(current);
                pages.forEach(({ key }) => next.delete(key));
                blocked.forEach((key) => next.add(key));
                return next;
              });
            }} />
        </div>
      )}
      {capabilityEnabled && <div id="atelier-refinement" tabIndex={-1} className="scroll-mt-24">
        <ProjectKnowledgePanel facts={knowledgeFacts} disabled={knowledgeWorking || saving}
          onSave={async (draft, previousId) => !!await writeKnowledge(draft, previousId)} onSource={openKnowledgeSource} />
      </div>}
      {mode === 'demo' && verifiedFixture && <ProjectKnowledgeDemoRefinement facts={knowledgeFacts} projectId={projectId} />}
      {mode === 'demo' && verifiedFixture && <PlanVolumeView scene={volumeScene} selectedMeasurementId={selectedMeasurementId}
        onSelectMeasurement={(id) => {
          const measurement = measurements.find((candidate) => candidate.id === id);
          if (!measurement) return;
          setSelectedMeasurementId(id);
          goToPlan(measurement.documentVersionId, measurement.pageNumber);
        }} />}
      {mode === 'project' && volumeReady && selectedDocument?.status === 'ready'
        && <div id="atelier-volume" tabIndex={-1} className="scroll-mt-24"><ProjectPlanVolume key={pageKey} versionId={selectedDocument.versionId} page={page}
          sourceLabel={`${selectedDocument.name} · v${selectedDocument.version} · p. ${page}`}
          facts={activeKnowledge} measurements={measurements} saving={knowledgeWorking || saving}
          selectedMeasurementId={selectedMeasurementId} onSave={writeKnowledge}
          onSelect={(id) => { setSelectedMeasurementId(id); goToPlan(selectedDocument.versionId, page); }} /></div>}
      {selectedDocument && (
        <div ref={planViewRef} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,.75fr)]">
          <Card ref={readerFullscreenRef} id="atelier-verifications" tabIndex={-1} className={cn('min-w-0 scroll-mt-24 overflow-hidden border-slate-800 bg-brand-darkCard', readerFullscreen && 'h-screen rounded-none bg-slate-950')}>
            <CardHeader className="min-w-0 border-b border-slate-800 pb-3">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <CardTitle className="truncate text-base text-white">{selectedDocument.name}</CardTitle>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <select aria-label="Type de document" value={selectedDocument.classification}
                      onChange={(event) => setDocuments((current) => current.map((document) => document.id === selectedDocument.id
                        ? { ...document, classification: event.target.value as PlanClassification }
                        : document))}
                      className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200">
                      {PLAN_CLASSIFICATIONS.map((classification) => <option value={classification} key={classification}>{CLASSIFICATION_LABELS[classification]}</option>)}
                    </select>
                    <Badge variant="outline" className="border-slate-700 text-slate-300">Version {selectedDocument.version}</Badge>
                    {calibration && <Badge className="border-emerald-500/30 bg-emerald-500/10 text-emerald-200">Échelle calibrée</Badge>}
                  </div>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-1">
                  <Button type="button" variant="ghost" size="sm" disabled={!capabilityEnabled || saving} onClick={() => versionInputRef.current?.click()}>Nouvelle version</Button>
                  <input ref={versionInputRef} className="sr-only" type="file" accept="application/pdf,image/png,image/jpeg" onChange={(event) => {
                    const files = Array.from(event.target.files ?? []);
                    if (files.length) addFiles(files, selectedDocument.id);
                    event.target.value = '';
                  }} />
                  <Button type="button" variant="ghost" size="icon" disabled={page <= 1} aria-label="Page précédente" onClick={() => setPage((current) => Math.max(1, current - 1))}><ChevronLeft className="h-4 w-4" /></Button>
                  <span className="min-w-20 text-center text-xs text-slate-300">Page {page} / {selectedDocument.pageCount}</span>
                  <Button type="button" variant="ghost" size="icon" disabled={page >= selectedDocument.pageCount} aria-label="Page suivante" onClick={() => setPage((current) => Math.min(selectedDocument.pageCount, current + 1))}><ChevronRight className="h-4 w-4" /></Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="min-w-0 p-0">
              <PlanReaderToolbar
                view={viewTransform}
                overlaysVisible={overlaysVisible}
                fullscreen={readerFullscreen}
                suggestedRotation={suggestedRotation}
                onRotate={(direction) => setViewTransform((current) => rotatePlanView(current, direction))}
                onZoom={(factor) => setViewTransform((current) => zoomPlanView(current, factor))}
                onReset={() => setViewTransform(DEFAULT_PLAN_VIEW)}
                onToggleOverlays={() => setOverlaysVisible((current) => !current)}
                onToggleFullscreen={() => void toggleReaderFullscreen()}
                onApplySuggestion={() => setViewTransform((current) => ({ ...current, rotation: suggestedRotation ?? current.rotation, panX: 0, panY: 0 }))}
              />
              <div className="flex min-w-0 max-w-full flex-wrap gap-2 border-b border-slate-800 p-3" aria-label="Outils de mesure">
                <ToolButton active={tool === 'select'} onClick={() => { setTool('select'); setDraftPoints([]); }} icon={MousePointer2}>Déplacer</ToolButton>
                <ToolButton active={tool === 'zone'} onClick={() => { setTool('zone'); setDraftPoints([]); setSelectedZone([]); }} icon={Focus}>Sélectionner une zone</ToolButton>
                <ToolButton active={tool === 'calibrate'} onClick={() => { setTool('calibrate'); setDraftPoints([]); }} icon={Ruler}>Calibrer</ToolButton>
                <ToolButton active={tool === 'length'} onClick={() => { setTool('length'); setDraftPoints([]); }} icon={ScanLine}>Longueur</ToolButton>
                <ToolButton active={tool === 'area'} onClick={() => { setTool('area'); setDraftPoints([]); }} icon={Shapes}>Surface</ToolButton>
                <ToolButton active={tool === 'count'} onClick={() => { setTool('count'); setDraftPoints([]); }} icon={Plus}>Compter</ToolButton>
              </div>

              {tool === 'select' && (
                <p className="px-3 py-1 text-xs text-slate-300 lg:hidden">
                  Glissez avec un doigt. Pincez avec deux doigts pour zoomer.
                </p>
              )}
              <div ref={readerViewportRef}
                className={cn('relative min-w-0 max-w-full overflow-hidden bg-slate-950 p-3 sm:p-5', readerFullscreen ? 'h-[calc(100vh-13rem)] min-h-0' : 'min-h-[300px] sm:min-h-[520px]')}
                style={{ touchAction: 'none' }}
                onPointerDown={beginPan} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={endPan} onLostPointerCapture={endPan} onWheel={zoomWithWheel}
                aria-label="Lecteur du plan. En mode Déplacer, glissez avec un doigt et pincez avec deux doigts pour zoomer. Contrôle et molette pour zoomer.">
                {loadingPage && <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/70"><Loader2 className="h-7 w-7 animate-spin text-cyan-300" /></div>}
                <div className={cn('relative mx-auto min-w-0 w-fit max-w-full select-none bg-white shadow-2xl will-change-transform', tool === 'select' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair')}
                  style={{ transform: `translate(${viewTransform.panX}px, ${viewTransform.panY}px) scale(${viewTransform.zoom}) rotate(${viewTransform.rotation}deg)`, transformOrigin: 'center center' }}
                  data-testid="plan-canvas">
                  <canvas ref={canvasRef} className="block h-auto min-w-0 max-h-[72vh] max-w-full" />
                  <svg viewBox="0 0 1000 1000" preserveAspectRatio="none"
                    className={cn('absolute inset-0 h-full w-full', tool === 'select' ? 'pointer-events-none' : 'pointer-events-auto')}
                    onClick={handleCanvasClick} aria-label="Annotations du plan">
                    {overlayMeasurements.map((measurement) => (
                      <MeasurementShape key={measurement.id} measurement={measurement} selected={measurement.id === selectedMeasurementId} />
                    ))}
                     {overlaysVisible && takeoffAnalysis?.measurements.filter(({ id }) => id !== selectedTakeoff?.id).map((measurement) => (
                       <TakeoffShape key={measurement.id} measurement={measurement} muted />
                     ))}
                     {overlaysVisible && takeoffAnalysis?.facts.filter(({ id }) => id !== selectedTakeoffFact?.id).map((fact) => (
                       <TakeoffFactShape key={fact.id} fact={fact} muted />
                     ))}
                    {selectedTakeoff && <TakeoffShape measurement={selectedTakeoff} />}
                    {selectedTakeoffFact && <TakeoffFactShape fact={selectedTakeoffFact} />}
                    {knowledgeSource?.source_version_id === selectedVersionId && knowledgeSource?.source_page === page
                      && !!knowledgeSource.source_zone?.length && <polygon
                        points={knowledgeSource.source_zone.map((point) => [point.x * 1000, point.y * 1000].join(',')).join(' ')}
                        fill="rgba(167,139,250,.2)" stroke="#a78bfa" strokeWidth="8" />}
                    {visualAnalysis?.observations.map((observation, index) => {
                      const [x0, y0, x1, y1] = observation.zone;
                      return <rect key={`${observation.kind}-${index}`} x={x0 * 1000} y={y0 * 1000} width={Math.max(4, (x1 - x0) * 1000)} height={Math.max(4, (y1 - y0) * 1000)} fill="rgba(168,85,247,.12)" stroke="#c084fc" strokeWidth="5" strokeDasharray="12 8" />;
                    })}
                    {calibration && <polyline points={calibration.points.map((point) => `${point.x * 1000},${point.y * 1000}`).join(' ')} fill="none" stroke="#22d3ee" strokeWidth="6" strokeDasharray="14 10" />}
                     {zoneHighlight && <rect data-testid="ocr-zone-highlight" x={zoneHighlight.x * 1000} y={zoneHighlight.y * 1000}
                       width={zoneHighlight.width * 1000} height={zoneHighlight.height * 1000}
                       fill="rgba(251,191,36,.25)" stroke="#d97706" strokeWidth="2" />}
                     {selectedZone.length === 2 && <rect
                       x={Math.min(selectedZone[0].x, selectedZone[1].x) * 1000}
                       y={Math.min(selectedZone[0].y, selectedZone[1].y) * 1000}
                       width={Math.abs(selectedZone[1].x - selectedZone[0].x) * 1000}
                       height={Math.abs(selectedZone[1].y - selectedZone[0].y) * 1000}
                       fill="rgba(14,165,233,.12)" stroke="#38bdf8" strokeWidth="7" strokeDasharray="14 8" />}
                     {tool === 'zone' && selectedZone.map((point, index) => <circle key={index} cx={point.x * 1000} cy={point.y * 1000} r="11" fill="#38bdf8" stroke="white" strokeWidth="4" />)}
                    {draftPoints.length > 1 && <polyline points={draftPoints.map((point) => `${point.x * 1000},${point.y * 1000}`).join(' ')} fill={tool === 'area' ? 'rgba(34,211,238,.18)' : 'none'} stroke="#f59e0b" strokeWidth="7" />}
                    {draftPoints.map((point, index) => <circle key={index} cx={point.x * 1000} cy={point.y * 1000} r="11" fill="#f59e0b" stroke="white" strokeWidth="4" />)}
                  </svg>
                </div>
              </div>

              {tool === 'zone' && (
                <div className="flex flex-wrap items-center gap-3 border-t border-slate-800 p-4 text-xs text-slate-300">
                  <p className="min-w-48 flex-1">Cliquez deux coins opposés. La zone reste liée aux coordonnées source, même après rotation ou zoom.</p>
                  {allowZone && <Button type="button" size="sm" disabled={selectedZone.length !== 2 || zoneBusy || takeoffAnalyzing}
                    onClick={() => void readSelectedZone()}>{zoneBusy ? 'Lecture locale…' : 'Lire la zone en local'}</Button>}
                  <Button type="button" variant="ghost" size="sm" disabled={!selectedZone.length} onClick={() => setSelectedZone([])}>Effacer la zone</Button>
                  {selectedZone.length === 2 && !loadingPage && <RectangleReview
                    key={pageKey + JSON.stringify(selectedZone)} page={page} calibration={calibration} points={selectedZone}
                    onPrepare={(outline) => {
                      setDraftPoints(outline);
                      setTool('area');
                      setSelectedZone([]);
                      setNotice('Contrôlez le tracé, le libellé et le lot avant d’ajouter le métré.');
                    }} />}
                  {activeZone && <div className="w-full min-w-0">
                    <p role="status">{activeZone.message}</p>
                    <div className="mt-2 flex max-h-44 flex-wrap gap-2 overflow-auto">
                      {activeZone.lines.map((line, index) => <button key={index} type="button"
                        aria-pressed={activeZone.focus === index}
                        className="max-w-full break-words rounded border border-slate-600 px-3 py-2 text-left aria-pressed:border-amber-400"
                        onClick={() => setZoneReading({ ...activeZone, focus: index })}>{line.text}</button>)}
                    </div>
                  </div>}
                </div>
              )}

              {tool === 'calibrate' && (
                <div className="flex flex-wrap items-end gap-3 border-t border-slate-800 p-4">
                  <div><Label htmlFor="known-distance" className="text-xs text-slate-300">Cote réelle connue (m)</Label><Input id="known-distance" value={knownDistance} onChange={(event) => setKnownDistance(event.target.value)} className="mt-1 w-32 bg-slate-950" inputMode="decimal" /></div>
                  <p className="min-w-48 flex-1 text-xs text-slate-400"><strong className="text-slate-200">{draftPoints.length}/2 points.</strong> Cliquez les extrémités d’une cote écrite, saisissez sa longueur réelle, puis validez. Une page sans référence reste non calibrée.</p>
                  <Button type="button" size="sm" disabled={draftPoints.length !== 2} onClick={saveCalibration}>Valider l’échelle</Button>
                </div>
              )}

              {(['length', 'area', 'count'] as Tool[]).includes(tool) && (
                <div className="grid gap-3 border-t border-slate-800 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                  <div><Label htmlFor="measurement-label" className="text-xs text-slate-300">Ouvrage</Label><Input id="measurement-label" value={label} onChange={(event) => setLabel(event.target.value)} className="mt-1 bg-slate-950" /></div>
                  <div><Label htmlFor="measurement-lot" className="text-xs text-slate-300">Lot</Label><Input id="measurement-lot" value={lot} onChange={(event) => setLot(event.target.value)} className="mt-1 bg-slate-950" /></div>
                  <div className="flex gap-2"><Button type="button" variant="ghost" size="sm" disabled={!draftPoints.length || saving} onClick={() => setDraftPoints([])}>Effacer</Button><Button type="button" size="sm" disabled={!hasEnoughPoints || saving} onClick={() => void saveMeasurement()}>Ajouter le métré</Button></div>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="min-w-0 space-y-4">
            <Card className="border-slate-800 bg-brand-darkCard">
              <CardHeader className="pb-3"><CardTitle className="text-base text-white">Lecture documentaire</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/5 p-3">
                  <div className="flex items-start gap-3">
                    <ScanLine className="mt-0.5 h-5 w-5 shrink-0 text-cyan-300" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-white">Relever les ouvrages de cette page</p>
                      <p className="mt-1 text-xs text-slate-400">Lecture locale des textes, cotes et contours. Un scan utilise un OCR français borné à 6 millions de pixels et 30 secondes.</p>
                    </div>
                  </div>
                  <Button type="button" className="mt-3 w-full" disabled={loadingPage || zoneBusy || takeoffAnalyzing || !localCapabilities.loaded || !automaticReadingAllowed} onClick={() => void analyzeCurrentPage()}>
                    {takeoffAnalyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanLine className="h-4 w-4" />}
                    {takeoffAnalyzing ? 'Lecture en cours…' : 'Analyser automatiquement'}
                  </Button>
                  {mode === 'project' && localCapabilities.loaded && !localCapabilities.autoTakeoff && <p className="mt-2 text-xs text-amber-200">Propositions automatiques fermées pour cette entreprise. Les outils de mesure manuelle restent disponibles.</p>}
                  {mode === 'project' && localCapabilities.loaded && localCapabilities.autoTakeoff && selectedFile?.type !== 'application/pdf' && !localCapabilities.localOcr && <p className="mt-2 text-xs text-amber-200">OCR local fermé pour cette entreprise. Cette image reste mesurable manuellement.</p>}
                  {takeoffAnalyzing && takeoffProgress > 0 && (
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800" aria-label={`OCR ${Math.round(takeoffProgress * 100)} %`}>
                      <div className="h-full rounded-full bg-cyan-400 transition-[width]" style={{ width: `${Math.round(takeoffProgress * 100)}%` }} />
                    </div>
                  )}
                  {takeoffStatus && <p className="mt-2 text-xs text-cyan-100" role="status">{takeoffStatus}</p>}
                </div>

                {takeoffAnalysis && (
                  <div className="space-y-3 rounded-lg border border-slate-700 bg-slate-950/40 p-3" data-testid="takeoff-results">
                    {pageBlocked && <p className="text-xs text-red-200">Vérifiez les sources concurrentes dans l’analyse du dossier avant d’ajouter ces métrés.</p>}
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      <Badge variant="outline" className="border-cyan-500/30 text-cyan-200">{takeoffAnalysis.facts.length} fait(s)</Badge>
                      <Badge variant="outline" className="border-cyan-500/30 text-cyan-200">{takeoffAnalysis.measurements.length} proposition(s)</Badge>
                      <Badge variant="outline" className="border-amber-500/30 text-amber-200">{takeoffAnalysis.missingData.length} donnée(s) manquante(s)</Badge>
                    </div>
                    {takeoffAnalysis.facts.length > 0 && (
                      <details className="group rounded-lg border border-slate-800 bg-slate-950/50">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-3 py-2 text-xs font-medium text-slate-200 outline-none transition hover:bg-slate-900 focus-visible:ring-2 focus-visible:ring-cyan-400">
                          <span>Cotes et annotations</span>
                          <span className="flex shrink-0 items-center gap-1 text-[11px] font-normal text-slate-500">
                            {takeoffAnalysis.facts.length} source(s)
                            <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" aria-hidden="true" />
                          </span>
                        </summary>
                        <ul className="max-h-64 space-y-1 overflow-y-auto border-t border-slate-800 p-2" aria-label="Cotes et annotations détectées">
                          {takeoffAnalysis.facts.map((fact) => {
                            const selected = fact.id === activeFactId;
                            const pageLevel = openedDossier ? uniquePageFact(openedDossier.page, 'level')
                              : takeoffAnalysis.facts.find((row) => row.type === 'level')?.value;
                            const factDraft = !pageBlocked && draftFromPlanFact(fact, typeof pageLevel === 'string' ? pageLevel : undefined);
                            const known = factDraft && activeKnowledge.some((row) => sameKnowledgeSubject(row, factDraft) && row.value === factDraft.value);
                            return (
                              <li key={fact.id}>
                                <button
                                  type="button"
                                  className={cn('w-full rounded-md border px-2.5 py-2 text-left outline-none transition focus-visible:ring-2 focus-visible:ring-cyan-400', selected ? 'border-violet-400 bg-violet-500/10' : 'border-transparent hover:border-slate-700 hover:bg-slate-900')}
                                  aria-label={`Afficher la source de ${fact.label}`}
                                  aria-pressed={selected}
                                  data-testid={`takeoff-fact-${fact.id}`}
                                  onClick={() => {
                                    setSelectedTakeoffFactId(fact.id);
                                    setSelectedTakeoffId(undefined);
                                  }}
                                >
                                  <span className="flex items-start justify-between gap-3">
                                    <span className="min-w-0 text-xs font-medium text-slate-100">{fact.label}</span>
                                    <strong className="shrink-0 text-xs text-violet-200">{takeoffFactValueLabel(fact)}</strong>
                                  </span>
                                  {fact.source.excerpt && <span className="mt-1 block break-words text-[11px] text-slate-500">Source : {fact.source.excerpt}</span>}
                                </button>
                                {selected && factDraft && <Button type="button" variant="ghost" size="xs" disabled={known || knowledgeWorking}
                                  onClick={() => void writeKnowledge(factDraft)}>
                                  {known ? 'Information enregistrée' : 'Valider cette information'}
                                </Button>}
                              </li>
                            );
                          })}
                        </ul>
                      </details>
                    )}
                    {takeoffAnalysis.contradictions.map((contradiction, index) => (
                      <p key={`contradiction-${index}`} className="rounded border border-red-500/30 bg-red-500/10 p-2 text-xs text-red-200"><strong>Bloqué :</strong> {contradiction.message}</p>
                    ))}
                    {takeoffAnalysis.missingData.map((missing) => (
                      <p key={missing.code} className="rounded border border-amber-500/20 bg-amber-500/5 p-2 text-xs text-amber-100">{missing.message}</p>
                    ))}
                    {takeoffAnalysis.measurements.length > 0 && (
                      <div className="space-y-2">
                        {(takeoffExpanded ? takeoffAnalysis.measurements : takeoffAnalysis.measurements.slice(0, 8)).map((proposal) => {
                          const added = automaticProposalAlreadyAdded(proposal.id);
                          const blocked = proposal.status === 'blocked' || pageBlocked || dossierBlockedMeasurements.has(proposal.id);
                          const selected = proposal.id === activeTakeoffId;
                          return (
                            <div key={proposal.id} data-testid={`takeoff-proposal-${proposal.id}`} className={cn('rounded-lg border p-2.5', selected ? 'border-cyan-400 bg-cyan-500/10' : 'border-slate-800 bg-slate-950/50')}>
                              <button type="button" className="w-full text-left" aria-pressed={selected} onClick={() => { setSelectedTakeoffId(proposal.id); setSelectedTakeoffFactId(undefined); }}>
                                <span className="flex items-start justify-between gap-2">
                                  <span className="min-w-0"><span className="block text-xs font-medium text-white">{proposal.label}</span><span className="block text-[11px] text-slate-400">{proposal.lot} · {takeoffMethodLabel(proposal.method)} · confiance {Math.round(proposal.confidence * 100)} %</span></span>
                                  <strong className="shrink-0 text-xs text-cyan-200">{quantityLabel(proposal.quantity, proposal.unit)}</strong>
                                </span>
                                {(proposal.gross !== undefined || proposal.deductions !== undefined) && <span className="mt-1 block text-[11px] text-slate-500">Brut {quantityLabel(proposal.gross ?? proposal.quantity, proposal.unit)} · déductions {quantityLabel(proposal.deductions ?? 0, proposal.unit)} · net {quantityLabel(proposal.net ?? proposal.quantity, proposal.unit)}</span>}
                              </button>
                              <div className="mt-2 flex items-center justify-between gap-2">
                                <span className={cn('text-[11px]', blocked ? 'text-red-300' : 'text-slate-500')}>{blocked ? 'Conflit à résoudre' : 'Cliquez pour voir la source'}</span>
                                <Button type="button" variant="outline" size="xs" disabled={blocked || added || saving} onClick={() => void addAutomaticProposal(proposal)}>{added ? 'Ajouté' : 'Ajouter aux métrés'}</Button>
                              </div>
                            </div>
                          );
                        })}
                        {takeoffAnalysis.measurements.length > 8 && <Button type="button" variant="ghost" size="sm" className="w-full" onClick={() => setTakeoffExpanded((current) => !current)}>{takeoffExpanded ? 'Réduire la liste' : `Afficher les ${takeoffAnalysis.measurements.length} propositions`}</Button>}
                      </div>
                    )}
                    <p className="text-[11px] text-slate-500">Chaque quantité reste une proposition. La source apparaît sur le plan, puis la correction et la validation humaines sont obligatoires avant le devis.</p>
                  </div>
                )}

                {mode === 'project' && localCapabilities.documentAi && PLAN_VISION_ENABLED && selectedDocument.pageCount === 1 && page === 1 && (
                  <div className="rounded-lg border border-violet-500/25 bg-violet-500/5 p-3">
                    <p className="text-sm font-medium text-white">Relecture visuelle facultative</p>
                    <Button type="button" variant="outline" className="mt-3 w-full border-violet-500/30" disabled={visualPreviewing || visualAnalyzing} onClick={() => void previewPageVisualAnalysis()}>
                      {visualPreviewing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                      Estimer avant envoi
                    </Button>
                    {visualAdmission && <div className="mt-2 rounded border border-violet-500/20 p-2 text-xs text-slate-300">
                      <p><strong className="text-violet-100">Estimation calculée, non facturée :</strong> {usdMicrosLabel(visualAdmission.estimatedCostUsdMicros)}</p>
                      <p><strong>Plafond maximal :</strong> {usdMicrosLabel(visualAdmission.costCeilingUsdMicros)}</p>
                      <p className="mt-1 text-slate-400">Une page validée sera transmise à OpenAI. Historique API désactivé. Les contrôles anti-abus peuvent conserver le contenu jusqu’à {visualAdmission.maxAbuseMonitoringDays} jours, davantage en cas d’obligation légale ou de risque pour la sécurité.</p>
                      <label className="mt-2 flex items-start gap-2 text-slate-200">
                        <input type="checkbox" className="mt-0.5 accent-violet-400" checked={visionConsentFor === pageKey}
                          onChange={(event) => setVisionConsentFor(event.currentTarget.checked ? pageKey : undefined)} />
                        J’autorise cet envoi à OpenAI après lecture de l’estimation.
                      </label>
                    </div>}
                    <Button type="button" variant="outline" className="mt-2 w-full border-violet-500/30" disabled={visualAnalyzing || !visualAdmission || visionConsentFor !== pageKey} onClick={() => void analyzePageVisually()}>
                      {visualAnalyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                      Lire cette page avec OpenAI
                    </Button>
                    {visualAnalysisError && <p className="mt-2 text-xs text-red-300" role="alert">{visualAnalysisError}</p>}
                    {visualAnalysis && <div className="mt-3 space-y-2 text-xs">
                      <p>{visualAnalysis.actualCost}</p>
                      <p className="text-violet-200">{visualAnalysis.cached ? 'Résultat déjà contrôlé en cache.' : 'Nouvelle relecture reçue.'}</p>
                      {visualAnalysis.observations.map((observation, index) => <div key={`${observation.kind}-${index}`} className="rounded border border-violet-500/20 p-2 text-slate-300"><strong className="text-violet-200">{observation.evidence === 'written' ? 'Texte relevé · à vérifier sur la page' : observation.evidence === 'visual' ? 'Hypothèse visuelle' : 'Point à vérifier'}</strong><p className="mt-1">{observation.text}</p></div>)}
                      {visualAnalysis.questions.map((question, index) => <p key={`visual-question-${index}`} className="text-amber-200">À confirmer : {question}</p>)}
                    </div>}
                  </div>
                )}

                {mode === 'demo' && recordedVision && (
                  <div className="rounded-lg border border-violet-500/25 bg-violet-500/5 p-3">
                    <p className="text-sm font-medium text-white">Exemple de relecture OpenAI</p>
                    <p className="mt-1 text-xs text-slate-400">Résultat enregistré sur cette fixture synthétique et lié à l’empreinte exacte du fichier. Aucun appel n’est lancé depuis la démo et aucun indice ne crée de quantité.</p>
                    <Button type="button" variant="outline" className="mt-3 w-full border-violet-500/30" onClick={showRecordedVisualAnalysis}>
                      <Sparkles className="h-4 w-4" />Voir la lecture OpenAI enregistrée
                    </Button>
                    {visualAnalysis && visualAnalysisRecorded && <div className="mt-3 space-y-2 text-xs">
                      <p className="text-violet-200">Lecture enregistrée · modèle {recordedVision.model}</p>
                      {visualAnalysis.observations.map((observation, index) => <div key={`${observation.kind}-${index}`} className="rounded border border-violet-500/20 p-2 text-slate-300"><strong className="text-violet-200">{observation.kind}</strong><p className="mt-1">{observation.text}</p></div>)}
                      {visualAnalysis.questions.map((question, index) => <p key={`recorded-question-${index}`} className="text-amber-200">À confirmer : {question}</p>)}
                    </div>}
                  </div>
                )}

                {pageText.length ? localCapabilities.documentAi && <fieldset className="max-h-40 overflow-auto rounded-md border border-slate-800 bg-slate-950/50 p-2 text-xs text-slate-400"><legend className="sr-only">Extraits à transmettre à l’analyse</legend>{pageText.slice(0, 32).map((text, index) => <label key={index} className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 hover:bg-slate-800"><input type="checkbox" className="mt-0.5" checked={selectedExcerptIndices.has(index)} onChange={(event) => setSelectedExcerptIndices((current) => {
                  const next = new Set(current);
                  if (event.target.checked) next.add(index); else next.delete(index);
                  return next;
                })} /><span>{text}</span></label>)}</fieldset> : <p className="text-sm text-slate-400">Aucun texte vectoriel lu sur cette page. Les scans restent mesurables manuellement.</p>}
                {localCapabilities.documentAi && <>
                  <Button type="button" variant="outline" className="w-full" disabled={mode === 'demo' || !submittedExcerpts.length || analyzing || analysisPreviewing} onClick={() => void previewTextExcerpts()}>
                    {analysisPreviewing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    Estimer l’analyse des extraits
                  </Button>
                  {analysisAdmission && <div className="rounded border border-cyan-500/20 p-2 text-xs text-slate-300">
                    <p><strong className="text-cyan-100">Estimation calculée, non facturée :</strong> {usdMicrosLabel(analysisAdmission.estimatedCostUsdMicros)}</p>
                    <p><strong>Plafond maximal :</strong> {usdMicrosLabel(analysisAdmission.costCeilingUsdMicros)}</p>
                    <p className="mt-1 text-slate-400">Seuls les extraits cochés seront transmis à OpenAI. Historique API désactivé. Les contrôles anti-abus peuvent conserver le contenu jusqu’à {analysisAdmission.maxAbuseMonitoringDays} jours, davantage en cas d’obligation légale ou de risque pour la sécurité.</p>
                    <label className="mt-2 flex items-start gap-2 text-slate-200">
                      <input type="checkbox" className="mt-0.5 accent-cyan-400" checked={analysisConsentFor === analysisConsentKey}
                        onChange={(event) => setAnalysisConsentFor(event.currentTarget.checked ? analysisConsentKey : undefined)} />
                      J’autorise cet envoi à OpenAI après lecture de l’estimation.
                    </label>
                  </div>}
                  <Button type="button" variant="outline" className="w-full" disabled={mode === 'demo' || analyzing || !analysisAdmission || analysisConsentFor !== analysisConsentKey} onClick={() => void analyzeTextExcerpts()}>
                    {analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    Analyser le texte sélectionné
                  </Button>
                  <p className="text-xs text-slate-500">L’IA décrit des indices et ne crée aucune quantité.</p>
                </>}
                {analysisError && <p className="text-xs text-red-300">{analysisError}</p>}
                {analysis && <div className="space-y-2 rounded-md border border-cyan-500/20 bg-cyan-500/5 p-3 text-xs text-slate-300">
                  {analysis.observations.map((observation, index) => <div key={index} className="rounded border border-cyan-500/20 p-2"><p>• {observation.label}</p><p className="mt-1 text-slate-500">Source : {observation.sourceText}</p></div>)}
                  <p>{analysis.actualCost}</p>
                  {analysis.questions.map((question, index) => <p className="text-amber-200" key={`q-${index}`}>À confirmer : {question}</p>)}
                </div>}
                {mode === 'project' && localCapabilities.documentAi && <PlanAnalysisHistory projectId={projectId} versionId={selectedDocument.versionId} revision={analysis} />}
                {dimensionRead.candidates.length > 0 && <div className="space-y-2 border-t border-slate-800 pt-3">
                  <p className="text-xs font-medium text-slate-300">Cotes explicites détectées</p>
                  {dimensionRead.warnings.map((warning) => <p key={warning} className="text-xs text-amber-200">{warning}</p>)}
                  {dimensionRead.candidates.slice(0, 6).map((candidate, index) => <div key={`${candidate.excerptIndex}-${index}`} className="flex items-center gap-2 rounded-md border border-slate-800 p-2">
                    <span className="min-w-0 flex-1"><span className="block truncate text-xs text-white">{candidate.label}</span><span className="text-xs text-cyan-200">{quantityLabel(candidate.value, candidate.unit)}</span></span>
                    <Button type="button" variant="ghost" size="xs" disabled={candidate.conflict || saving} onClick={() => void addExplicitDimension(candidate)}>{candidate.conflict ? 'Conflit' : 'Ajouter'}</Button>
                  </div>)}
                </div>}
              </CardContent>
            </Card>

            <Card id="atelier-measures" tabIndex={-1} className="scroll-mt-24 border-slate-800 bg-brand-darkCard">
              <CardHeader className="pb-3"><CardTitle className="text-base text-white">Métrés du dossier</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {!measurements.length && <p className="text-sm text-slate-400">Aucun métré. Choisissez un outil sur le plan.</p>}
                {measurements.map((measurement) => (
                  <button type="button" key={measurement.id} title={`Retrouver la source de ${measurement.label}`} onClick={() => {
                    setSelectedMeasurementId(measurement.id);
                    goToPlan(measurement.documentVersionId, measurement.pageNumber);
                  }}
                    className={cn('w-full rounded-lg border p-3 text-left', selectedMeasurementId === measurement.id ? 'border-cyan-500 bg-cyan-500/10' : 'border-slate-800 bg-slate-950/30')}>
                    <span className="flex items-start justify-between gap-2"><span><span className="block text-sm font-medium text-white">{measurement.label}</span><span className="block text-xs text-slate-400">{measurement.lot} · page {measurement.pageNumber} · {TOOL_LABELS[measurement.kind]}</span></span><strong className="text-sm text-cyan-200">{quantityLabel(measurement.quantity, measurement.unit)}</strong></span>
                    <span className={cn('mt-2 inline-flex rounded-full px-2 py-0.5 text-[11px]', measurement.status === 'validated' ? 'bg-emerald-500/10 text-emerald-200' : 'bg-amber-500/10 text-amber-200')}>{measurement.status === 'validated' ? 'Validé' : measurement.status === 'rejected' ? 'Obsolète' : 'À vérifier'}</span>
                    <span className="sr-only">Retrouver la source sur le plan</span>
                  </button>
                ))}
                {measurementsByLot.map(([lotName, lotMeasurements]) => {
                  const pendingCount = lotMeasurements.filter((measurement) => measurement.status !== 'validated' && measurement.status !== 'rejected').length;
                  if (!pendingCount) return null;
                  return <div key={lotName} className="flex items-center justify-between gap-3 rounded-md border border-slate-800 bg-slate-950/30 p-2.5"><span className="min-w-0"><strong className="block truncate text-xs text-white">Lot {lotName}</strong><span className="text-[11px] text-slate-400">{pendingCount} métré(s) à contrôler</span></span><Button type="button" variant="outline" size="xs" disabled={saving} onClick={() => void validateLot(lotName)}>Valider le lot</Button></div>;
                })}
                {selectedMeasurement && !selectedMeasurement.source.knowledgeFactId && <div className="mt-3 space-y-2 border-t border-slate-800 pt-3">
                  <Label htmlFor="correction-quantity" className="text-xs text-slate-300">Corriger la quantité</Label>
                  <div className="flex gap-2"><Input id="correction-quantity" value={correctionQuantity} onChange={(event) => setCorrectionQuantity(event.target.value)} inputMode="decimal" className="bg-slate-950" /><Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => void correctMeasurement()}>Corriger</Button></div>
                </div>}
                {selectedMeasurement && selectedMeasurement.status !== 'validated' && selectedMeasurement.status !== 'rejected' && <Button type="button" className="mt-2 w-full" disabled={saving} onClick={() => void validateMeasurement(selectedMeasurement.id)}><Check className="h-4 w-4" />Valider ce métré</Button>}
              </CardContent>
            </Card>

            <Card id="atelier-quote" tabIndex={-1} className="scroll-mt-24 border-slate-800 bg-brand-darkCard">
              <CardHeader className="pb-3"><CardTitle className="text-base text-white">Proposition de devis</CardTitle></CardHeader>
              <CardContent>
                <p className="text-sm text-slate-400">{validatedMeasurements.length} métré(s) validé(s). Le devis existant ne sera pas modifié.</p>
                {purchasingEnabled && <div id="atelier-purchases" tabIndex={-1} className="mt-3 scroll-mt-24">
                  <PlanPricingBasis measurements={pricingMeasurements} pricingInputs={pricingInputs} onPricingInputsChange={setPricingInputs} disabled={saving || proposalCreated} />
                  <PlanPurchasingList measurements={pricingMeasurements} pricingInputs={pricingInputs} knownPrices={knownPrices} />
                </div>}
                <Button type="button" className="mt-3 w-full" disabled={!validatedMeasurements.length || proposalCreated || saving} onClick={() => void createQuoteProposal()}>Utiliser dans mon devis</Button>
                {proposalCreated && <div className="mt-3 space-y-3 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-100">
                  <p>Proposition préparée. Les prix, matériaux et main-d’œuvre restent à compléter.</p>
                  <div className="overflow-hidden rounded border border-emerald-500/20">
                    {validatedMeasurements.map((measurement) => <div key={measurement.id} className="grid grid-cols-[1fr_auto] gap-2 border-b border-emerald-500/20 p-2 last:border-b-0">
                      <span><strong className="block text-white">{measurement.label}</strong><span>Page {measurement.pageNumber} · {measurement.method === 'explicit_dimension' ? 'cote écrite' : measurement.method === 'geometric' ? 'calcul géométrique' : 'saisie manuelle'}</span></span>
                      <span className="text-right"><strong className="block text-white">{quantityLabel(measurement.quantity, measurement.unit)}</strong><span>Prix à compléter</span></span>
                    </div>)}
                  </div>
                  {!draftEstimateId && <Button type="button" className="w-full" disabled={saving} onClick={() => void createDraftEstimate()}>Créer le brouillon</Button>}
                  {draftEstimateId && mode === 'project' && <a className="block rounded-md bg-emerald-500 px-3 py-2 text-center font-medium text-slate-950" href={`/project/${projectId}?devis=${encodeURIComponent(draftEstimateId)}`}>Ouvrir le brouillon créé</a>}
                  {draftEstimateId && mode === 'demo' && <p className="rounded bg-emerald-500/10 p-2 text-center">Brouillon synthétique créé localement.</p>}
                </div>}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function ToolButton({ active, onClick, icon: Icon, children }: { active: boolean; onClick: () => void; icon: typeof MousePointer2; children: React.ReactNode }) {
  return <Button type="button" variant={active ? 'secondary' : 'ghost'} size="sm" aria-pressed={active} onClick={onClick} className={active ? 'border border-cyan-500/40 bg-cyan-500/10 text-cyan-100' : ''}><Icon className="h-4 w-4" />{children}</Button>;
}

function MeasurementShape({ measurement, selected }: { measurement: WorkspaceMeasurement; selected: boolean }) {
  const points = measurement.source.normalizedPoints;
  const color = measurement.status === 'validated' ? '#34d399' : '#f59e0b';
  const rendered = points.map((point) => `${point.x * 1000},${point.y * 1000}`).join(' ');
  if (measurement.kind === 'count') return <>{points.map((point, index) => <g key={index}><circle cx={point.x * 1000} cy={point.y * 1000} r={selected ? 18 : 14} fill={color} stroke="white" strokeWidth="4" /><text x={point.x * 1000} y={point.y * 1000 + 5} textAnchor="middle" fill="#0f172a" fontSize="24" fontWeight="700">{index + 1}</text></g>)}</>;
  return <polyline points={rendered} fill={measurement.kind === 'area' ? `${color}33` : 'none'} stroke={color} strokeWidth={selected ? 10 : 7} />;
}

function TakeoffShape({ measurement, muted = false }: { measurement: TakeoffMeasurement; muted?: boolean }) {
  const points = measurement.source.normalizedPoints;
  if (!points.length) return null;
  const rendered = points.map((point) => `${point.x * 1000},${point.y * 1000}`).join(' ');
  if (measurement.kind === 'count') {
    return <>{points.map((point, index) => <circle key={index} cx={point.x * 1000} cy={point.y * 1000} r={muted ? 12 : 18} fill={muted ? 'rgba(34,211,238,.12)' : 'rgba(34,211,238,.35)'} stroke="#22d3ee" strokeWidth={muted ? 3 : 6} />)}</>;
  }
  return <polygon points={rendered} fill={muted ? 'rgba(34,211,238,.05)' : 'rgba(34,211,238,.14)'} stroke="#22d3ee" strokeOpacity={muted ? .55 : 1} strokeWidth={muted ? 3 : 7} strokeDasharray="15 9" />;
}

function TakeoffFactShape({ fact, muted = false }: { fact: TakeoffFact; muted?: boolean }) {
  const points = fact.source.normalizedPoints;
  if (!points.length) return null;
  const rendered = points.map((point) => `${point.x * 1000},${point.y * 1000}`).join(' ');
  return <polygon data-testid={muted ? undefined : 'takeoff-fact-source'} points={rendered} fill={muted ? 'rgba(167,139,250,.05)' : 'rgba(167,139,250,.2)'} stroke="#a78bfa" strokeOpacity={muted ? .5 : 1} strokeWidth={muted ? 3 : 8} strokeDasharray="12 8" />;
}

function takeoffFactValueLabel(fact: TakeoffFact) {
  const value = typeof fact.value === 'number'
    ? fact.value.toLocaleString('fr-FR', { maximumFractionDigits: 3 })
    : fact.value;
  return fact.unit ? `${value} ${fact.unit}` : value;
}

function takeoffMethodLabel(method: TakeoffMeasurement['method']) {
  if (method === 'explicit_dimension') return 'cote écrite';
  if (method === 'vector_geometry') return 'contour vectoriel';
  if (method === 'derived') return 'calcul dérivé';
  return 'contrôle manuel requis';
}

function visualAnalysisFailureMessage(error: unknown) {
  const status = error && typeof error === 'object' && 'context' in error
    ? Number((error as { context?: { status?: number } }).context?.status)
    : undefined;
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  if (status === 401 || status === 403 || /forbidden|permission|droit/.test(message)) {
    return 'Lecture indisponible : vos droits ne permettent pas cette action.';
  }
  if (status === 402 || status === 429 || /quota|limit|cap|budget/.test(message)) {
    return 'Lecture indisponible : la limite d’usage du service est atteinte.';
  }
  return "La lecture visuelle n’a pas abouti. Aucun métré n’a été créé ni modifié.";
}
