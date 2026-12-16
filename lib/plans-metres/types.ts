export const PLAN_MEDIA_TYPES = ['application/pdf', 'image/png', 'image/jpeg'] as const;
export const PLAN_CLASSIFICATIONS = ['architectural_plan', 'site_plan', 'floor_plan', 'section', 'facade', 'foundation', 'photo', 'other'] as const;
export const MEASUREMENT_KINDS = ['length', 'area', 'count', 'volume'] as const;
export const MEASUREMENT_METHODS = ['explicit_dimension', 'geometric', 'ai_estimate', 'manual'] as const;
export const MEASUREMENT_STATUSES = ['proposed', 'needs_review', 'validated', 'rejected'] as const;

export type PlanMediaType = typeof PLAN_MEDIA_TYPES[number];
export type PlanClassification = typeof PLAN_CLASSIFICATIONS[number];
export type MeasurementKind = typeof MEASUREMENT_KINDS[number];
export type MeasurementMethod = typeof MEASUREMENT_METHODS[number];
export type MeasurementStatus = typeof MEASUREMENT_STATUSES[number];
export type PlanScanStatus = 'waiting' | 'scanning' | 'worker_unavailable' | 'expired' | 'failed';

export interface NormalizedPoint {
  x: number;
  y: number;
}

export interface MeasurementSource {
  page: number;
  lot?: string;
  pageSize: {
    width: number;
    height: number;
    unit: 'pt' | 'px';
  };
  normalizedPoints: NormalizedPoint[];
  scale?: {
    referencePoints: [NormalizedPoint, NormalizedPoint];
    drawingUnits: number;
    realUnits: number;
    unit: 'mm' | 'cm' | 'm';
  };
  explicitText?: string;
  heightMeters?: number;
  knowledgeFactId?: string;
}

export interface PlanCapability {
  enabled: boolean;
  maxPages: number;
  maxFileBytes: number;
  allowedMediaTypes: PlanMediaType[];
  autoTakeoff?: boolean;
  localOcr?: boolean;
  documentAi?: boolean;
  purchasing?: boolean;
  volumeView?: boolean;
  refinement?: boolean;
}

export interface PlanDocumentVersion {
  id: string;
  documentId: string;
  versionNumber: number;
  fileName: string;
  mediaType: PlanMediaType;
  classification: PlanClassification;
  storagePath: string;
  fileSizeBytes: number;
  pageCount: number | null;
  validationStatus: 'quarantined' | 'validated' | 'rejected';
  scanStatus?: PlanScanStatus;
  rejectionReason: string | null;
  previewUrl?: string;
  createdAt: string;
}

export type PlanDocumentScanStatus = Pick<PlanDocumentVersion, 'id' | 'validationStatus' | 'scanStatus'>;

export interface PlanMeasurement {
  id: string;
  documentVersionId: string;
  pageNumber: number;
  kind: MeasurementKind;
  label: string;
  quantity: number;
  unit: string;
  method: MeasurementMethod;
  source: MeasurementSource;
  assumptions: string[];
  status: MeasurementStatus;
  validatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePlanDocumentInput {
  action: 'createDocument';
  fileName: string;
  mediaType: PlanMediaType;
  sizeBytes: number;
  classification: PlanClassification;
  documentId?: string;
}

export interface PlanPricingInput {
  wastePercent?: number;
  packSize?: number;
  unitsPerHour?: number;
}

export type PlanPricingInputs = Record<string, PlanPricingInput>;

export interface FinalizePlanUploadInput {
  action: 'finalizeUpload';
  versionId: string;
}

export const PLAN_SCAN_RECOVERY_STATES = [
  'upload_required', 'uploaded', 'waiting', 'scanning', 'expired', 'rejected', 'validated', 'failed',
] as const;

export type PlanScanRecoveryState = typeof PLAN_SCAN_RECOVERY_STATES[number];

export interface PrepareExpiredPlanScanRecoveryInput {
  action: 'prepareExpiredScanRecovery';
  documentId: string;
  expiredVersionId: string;
  requestId: string;
}

export interface PreparedPlanScanRecovery {
  recoveryId: string;
  requestId: string;
  projectId: string;
  documentId: string;
  sourceVersionId: string;
  targetVersionId: string;
  targetVersionNumber: number;
  recoveryState: PlanScanRecoveryState;
  uploadRequired: boolean;
  idempotent: boolean;
  scannerLastPollAt: string;
}

export interface SaveMeasurementInput {
  action: 'saveMeasurement';
  measurementId?: string;
  documentVersionId: string;
  pageNumber: number;
  kind: MeasurementKind;
  label: string;
  quantity: number;
  unit: string;
  method: MeasurementMethod;
  source: MeasurementSource;
  assumptions: string[];
}

export interface ValidateMeasurementInput {
  action: 'validateMeasurement';
  measurementId: string;
  accepted: boolean;
}

export interface CreateQuoteProposalInput {
  action: 'createQuoteProposal';
  measurementIds: string[];
  operationKey: string;
  pricingInputs?: PlanPricingInputs;
}

export interface ApplyQuoteProposalInput {
  action: 'applyQuoteProposal';
  proposalId: string;
  operationKey: string;
}

export interface DeletePlanDocumentInput {
  action: 'deleteDocument';
  documentId: string;
}

export type PlansCommand = CreatePlanDocumentInput | FinalizePlanUploadInput | PrepareExpiredPlanScanRecoveryInput | SaveMeasurementInput |
  ValidateMeasurementInput | CreateQuoteProposalInput | ApplyQuoteProposalInput | DeletePlanDocumentInput;

export interface PlansSnapshot {
  capability: PlanCapability;
  documents: PlanDocumentVersion[];
  measurements: PlanMeasurement[];
  quoteProposals: Array<{
    id: string;
    status: 'draft' | 'applied' | 'cancelled';
    estimateId: string | null;
    createdAt: string;
  }>;
}
