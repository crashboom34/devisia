import { createPlansReadClient, createPlansRequestClient, PlansApiError, plansApiError, plansPrivateHeaders, type PlansBackendEnv, type PlansReadResult, type PlansRequestClient } from './server-auth';
import { classifyPlansDatabaseError } from './database-errors';
import { mapMeasurement } from './server-mappers';
import { PLAN_SCAN_RECOVERY_STATES, type PlanCapability, type PlanDocumentVersion, type PlansCommand, type PlansSnapshot, type PreparedPlanScanRecovery } from './types';

interface CapabilityRow {
  enabled?: boolean;
  maxPages: PlanCapability['maxPages'];
  maxFileBytes: PlanCapability['maxFileBytes'];
  allowedMediaTypes: PlanCapability['allowedMediaTypes'];
  auto_takeoff?: boolean;
  local_ocr?: boolean;
  document_ai?: boolean;
  purchasing?: boolean;
  volume_view?: boolean;
  refinement?: boolean;
}

interface ScanJobRow {
  reason?: string | null;
  version_id: string;
  status: string;
}

type ProjectReadRpc<Name, Row> = (name: Name, args: { p_project_id: string }) => PromiseLike<PlansReadResult<Row>>;

interface ScanStatusVersionRow {
  id: string;
  validation_status: PlanDocumentVersion['validationStatus'];
  rejection_reason: PlanDocumentVersion['rejectionReason'];
}

interface PlanScanRecoveryRow {
  recovery_id: string;
  request_id: string;
  project_id: string;
  document_id: string;
  source_version_id: string;
  target_version_id: string;
  target_version_number: number;
  recovery_state: string;
  upload_required: boolean;
  idempotent: boolean;
  scanner_last_poll_at: string;
}

type PlansReadClient = Awaited<ReturnType<typeof createPlansReadClient>>;

interface SnapshotRow {
  plan_document_versions: Record<string, unknown>[];
  plan_measurements: Record<string, unknown>[];
  plan_quote_proposals: {
    id: string;
    status: PlansSnapshot['quoteProposals'][number]['status'];
    estimate_id: string | null;
    created_at: string;
  }[];
}

const snapshotSelect = [
  'plan_document_versions!plan_document_versions_project_id_fkey(id,document_id,version_number,storage_path,file_size_bytes,page_count,validation_status,rejection_reason,created_at,plan_documents!inner(original_file_name,media_type,classification))',
  'plan_measurements!plan_measurements_project_id_fkey(id,document_version_id,page_number,kind,label,quantity,unit,method,source,assumptions,status,validated_at,created_at,updated_at)',
  'plan_quote_proposals!plan_quote_proposals_project_id_fkey(id,status,estimate_id,created_at)',
].join(',');

export async function readProjectPlans(request: Request, projectId: string, env: PlansBackendEnv): Promise<Response> {
  try {
    const client = await createPlansReadClient(request, env);
    const capability = await getCapability(client.rpc, projectId);
    const view = new URL(request.url).searchParams.get('view');
    if (view === 'capability') {
      return Response.json(capability, { headers: plansPrivateHeaders });
    }
    if (!capability.enabled) throw new PlansApiError(403, 'Plans et métrés ne sont pas activés pour cette entreprise.');
    const scanQueueEnabled = env.PLAN_SCAN_QUEUE_ENABLED === 'true';
    if (view !== 'scan-status') return await readSnapshot(client, projectId, capability, scanQueueEnabled);

    const params = new URLSearchParams({
      select: 'id,validation_status,rejection_reason',
      project_id: `eq.${projectId}`,
      deleted_at: 'is.null',
    });
    const [versions, jobs] = await Promise.all([
      client.get<ScanStatusVersionRow[]>('plan_document_versions', params),
      getScanStatuses(client.rpc, projectId, scanQueueEnabled),
    ]);
    if (versions.error) throw new PlansApiError(500, 'Contrôles documentaires indisponibles.');
    return Response.json({ documents: (versions.data ?? []).map(version => ({
      id: version.id, validationStatus: version.validation_status, rejectionReason: version.rejection_reason,
      scanStatus: version.validation_status === 'quarantined' ? jobs.get(version.id) : undefined,
    })) }, { headers: plansPrivateHeaders });
  } catch (error) {
    return plansApiError(error);
  }
}

async function readSnapshot(
  client: PlansReadClient,
  projectId: string,
  capability: PlanCapability,
  scanQueueEnabled: boolean,
): Promise<Response> {
  const params = new URLSearchParams({
    id: `eq.${projectId}`,
    select: snapshotSelect,
    'plan_document_versions.deleted_at': 'is.null',
    'plan_document_versions.order': 'created_at.desc',
    'plan_measurements.order': 'updated_at.desc',
    'plan_quote_proposals.order': 'created_at.desc',
  });
  const { data, error } = await client.get<SnapshotRow[]>('projects', params);
  if (error || !Array.isArray(data)) {
    throw new PlansApiError(error?.code === '42501' ? 403 : 500, error?.code === '42501' ? 'Accès au projet refusé.' : 'Lecture impossible.');
  }
  const row = data[0];
  const mappedVersions = (row?.plan_document_versions ?? []).map(mapVersion);
  if (mappedVersions.some(version => version.validationStatus === 'quarantined')) {
    const jobs = await getScanStatuses(client.rpc, projectId, scanQueueEnabled);
    for (const version of mappedVersions) {
      if (version.validationStatus === 'quarantined') version.scanStatus = jobs.get(version.id);
    }
  }
  const readableVersions = mappedVersions.filter(version => version.validationStatus === 'validated');
  for (let offset = 0; offset < readableVersions.length; offset += 50) {
    const batch = new Map(readableVersions.slice(offset, offset + 50).map(version => [version.id, version]));
    const signed = await client.signPreviews(projectId, Array.from(batch.keys()));
    if (signed.error) throw new PlansApiError(500, 'Prévisualisation indisponible.');
    for (const item of signed.data?.previews || []) {
      const version = batch.get(item.versionId);
      if (version && typeof item.signedUrl === 'string') version.previewUrl = item.signedUrl;
    }
  }
  const snapshot: PlansSnapshot = {
    capability,
    documents: mappedVersions,
    measurements: (row?.plan_measurements ?? []).map(mapMeasurement),
    quoteProposals: (row?.plan_quote_proposals ?? []).map(proposal => ({
      id: proposal.id, status: proposal.status, estimateId: proposal.estimate_id, createdAt: proposal.created_at,
    })),
  };
  return Response.json(snapshot, { headers: plansPrivateHeaders });
}

export async function writeProjectPlans(request: Request, projectId: string, env: PlansBackendEnv): Promise<Response> {
  try {
    const { client } = await createPlansRequestClient(request, env);
    const capability = await getCapability(client.rpc, projectId);
    const scanQueueEnabled = env.PLAN_SCAN_QUEUE_ENABLED === 'true';
    if (!capability.enabled) throw new PlansApiError(403, 'Plans et métrés ne sont pas activés pour le moment.');
    const { parsePlansCommand } = await import('./validation');
    let command: PlansCommand;
    try {
      command = parsePlansCommand(await request.json(), capability.maxFileBytes);
    } catch {
      throw new PlansApiError(400, 'Commande invalide.');
    }
    const result = await executeCommand(client, projectId, command, scanQueueEnabled);
    let status = 200;
    if (command.action === 'createDocument' || command.action === 'createQuoteProposal') status = 201;
    if (command.action === 'finalizeUpload' && scanQueueEnabled) status = 202;
    return Response.json(result, { status, headers: plansPrivateHeaders });
  } catch (error) {
    return plansApiError(error);
  }
}

async function getScanStatuses(rpc: ProjectReadRpc<'get_plan_scan_status', ScanJobRow[]>, projectId: string, scanQueueEnabled: boolean) {
  const statuses = new Map<string, NonNullable<PlanDocumentVersion['scanStatus']>>();
  if (!scanQueueEnabled) return statuses;
  const { data, error } = await rpc('get_plan_scan_status', { p_project_id: projectId });
  if (error) throw new PlansApiError(500, 'Contrôles documentaires indisponibles.');
  for (const job of data || []) {
    if (job.status === 'queued') statuses.set(job.version_id, 'waiting');
    else if (job.status === 'scanning') statuses.set(job.version_id, 'scanning');
    else if (job.status === 'retry') statuses.set(job.version_id, 'worker_unavailable');
    else if (job.status === 'failed') statuses.set(job.version_id, job.reason === 'SCAN_TIMEOUT' ? 'expired' : 'failed');
  }
  return statuses;
}

type CapabilityResult = PlanCapability | (Omit<PlanCapability, 'enabled' | 'maxPages' | 'maxFileBytes' | 'allowedMediaTypes'> & { enabled: false });

async function getCapability(rpc: ProjectReadRpc<'get_plan_measurement_capability', CapabilityRow>, projectId: string): Promise<CapabilityResult> {
  const { data, error } = await rpc('get_plan_measurement_capability', { p_project_id: projectId });
  if (error) throw new PlansApiError(error.code === '42501' ? 403 : 500, error.code === '42501' ? 'Accès au projet refusé.' : 'Configuration indisponible.');
  const features = {
    autoTakeoff: data?.auto_takeoff === true,
    localOcr: data?.local_ocr === true,
    documentAi: data?.document_ai === true,
    purchasing: data?.purchasing === true,
    volumeView: data?.volume_view === true,
    refinement: data?.refinement === true,
  };
  if (!data) return { enabled: false, ...features };
  return {
    enabled: data.enabled === true,
    maxPages: data.maxPages,
    maxFileBytes: data.maxFileBytes,
    allowedMediaTypes: data.allowedMediaTypes,
    ...features,
  };
}

async function executeCommand(client: PlansRequestClient, projectId: string, command: PlansCommand, scanQueueEnabled: boolean): Promise<unknown> {
  if (command.action === 'createDocument') {
    const { data, error } = await client.rpc('create_plan_document_version', {
      p_project_id: projectId, p_file_name: command.fileName, p_media_type: command.mediaType,
      p_classification: command.classification, p_file_size_bytes: command.sizeBytes, p_document_id: command.documentId || null,
    });
    if (error || !data) throwDatabaseError(error);
    const version = Array.isArray(data) ? data[0] : data;
    const signed = await client.functions.invoke('manage-plan-storage', {
      body: { action: 'createUploadUrl', projectId, versionId: version.id },
    });
    if (signed.error || !signed.data?.upload) throw new PlansApiError(500, 'Préparation de l’import impossible.');
    return { versionId: version.id, documentId: version.document_id, versionNumber: version.version_number, upload: signed.data.upload };
  }
  if (command.action === 'prepareExpiredScanRecovery') {
    if (!scanQueueEnabled) throw new PlansApiError(409, 'La reprise sécurisée nécessite la file de contrôle documentaire.');
    const { data, error } = await client.rpc('prepare_expired_plan_scan_recovery', {
      p_project_id: projectId,
      p_document_id: command.documentId,
      p_expired_version_id: command.expiredVersionId,
      p_request_id: command.requestId,
    });
    if (error || !data) throwRecoveryError(error);
    const row = (Array.isArray(data) ? data[0] : data) as PlanScanRecoveryRow | undefined;
    const recovery = mapPlanScanRecovery(row, projectId, command);
    if (!recovery.uploadRequired) return { recovery };
    const signed = await client.functions.invoke('manage-plan-storage', {
      body: { action: 'createUploadUrl', projectId, versionId: recovery.targetVersionId },
    });
    if (signed.error || !signed.data?.upload) throw new PlansApiError(503, 'Préparation de la reprise impossible. Réessayez avec le même fichier.');
    return { recovery, upload: signed.data.upload };
  }
  if (command.action === 'finalizeUpload') {
    if (scanQueueEnabled) {
      const { error } = await client.rpc('enqueue_plan_scan', { p_project_id: projectId, p_version_id: command.versionId });
      if (error) throwDatabaseError(error);
      return { queued: true, version: { id: command.versionId, validationStatus: 'quarantined', pageCount: null } };
    }
    const { data, error } = await client.functions.invoke('validate-plan-upload', { body: { projectId, versionId: command.versionId } });
    if (error) throw new PlansApiError(422, 'Le fichier reste en quarantaine. Sa validation a échoué.');
    if (!data?.version) throw new PlansApiError(500, 'Validation documentaire indisponible.');
    return data;
  }
  if (command.action === 'saveMeasurement') {
    if (command.source.page !== command.pageNumber) throw new PlansApiError(422, 'La page du tracé ne correspond pas au métré.');
    let verifiedQuantity: number;
    try {
      const { verifyGeometricQuantity } = await import('./validation');
      verifiedQuantity = verifyGeometricQuantity(command);
    } catch {
      throw new PlansApiError(422, 'La géométrie du métré est invalide.');
    }
    const { data, error } = await client.functions.invoke('manage-plan-measurement', {
      body: { projectId, ...command, quantity: verifiedQuantity },
    });
    if (error) throw new PlansApiError(422, 'Le métré a été refusé par le contrôle serveur.');
    if (!data?.measurement) throw new PlansApiError(500, 'Enregistrement impossible.');
    return { measurement: mapMeasurement(data.measurement) };
  }
  if (command.action === 'validateMeasurement') {
    const { data, error } = await client.functions.invoke('manage-plan-measurement', { body: { projectId, ...command } });
    if (error) throw new PlansApiError(422, 'La validation du métré a été refusée.');
    if (!data?.measurement) throw new PlansApiError(500, 'Enregistrement impossible.');
    return { measurement: mapMeasurement(data.measurement) };
  }
  if (command.action === 'createQuoteProposal') {
    const { data, error } = await client.rpc('create_plan_quote_proposal', { p_project_id: projectId, p_measurement_ids: command.measurementIds, p_operation_key: command.operationKey, p_pricing_inputs: command.pricingInputs ?? {} });
    if (error) throwDatabaseError(error);
    return { proposal: Array.isArray(data) ? data[0] : data };
  }
  if (command.action === 'deleteDocument') {
    const purged = await client.functions.invoke('manage-plan-storage', {
      body: { action: 'deleteDocument', projectId, documentId: command.documentId },
    });
    if (purged.error || !purged.data?.document) throw new PlansApiError(422, 'Suppression refusée ou purge privée à relancer.');
    return { document: purged.data.document };
  }
  const { data, error } = await client.rpc('apply_plan_quote_proposal', { p_project_id: projectId, p_proposal_id: command.proposalId, p_operation_key: command.operationKey });
  if (error) throwDatabaseError(error);
  return { estimate: Array.isArray(data) ? data[0] : data };
}

function mapPlanScanRecovery(
  row: PlanScanRecoveryRow | undefined,
  projectId: string,
  command: Extract<PlansCommand, { action: 'prepareExpiredScanRecovery' }>,
): PreparedPlanScanRecovery {
  if (
    !row
    || row.project_id !== projectId
    || row.document_id !== command.documentId
    || row.source_version_id !== command.expiredVersionId
    || typeof row.recovery_id !== 'string'
    || typeof row.request_id !== 'string'
    || typeof row.target_version_id !== 'string'
    || !Number.isSafeInteger(row.target_version_number) || row.target_version_number < 1
    || !PLAN_SCAN_RECOVERY_STATES.includes(row.recovery_state as PreparedPlanScanRecovery['recoveryState'])
    || typeof row.upload_required !== 'boolean'
    || typeof row.idempotent !== 'boolean'
    || typeof row.scanner_last_poll_at !== 'string'
    || (row.recovery_state === 'upload_required') !== row.upload_required
  ) throw new PlansApiError(500, 'Réponse de reprise invalide.');
  return {
    recoveryId: row.recovery_id,
    requestId: row.request_id,
    projectId: row.project_id,
    documentId: row.document_id,
    sourceVersionId: row.source_version_id,
    targetVersionId: row.target_version_id,
    targetVersionNumber: row.target_version_number,
    recoveryState: row.recovery_state as PreparedPlanScanRecovery['recoveryState'],
    uploadRequired: row.upload_required,
    idempotent: row.idempotent,
    scannerLastPollAt: row.scanner_last_poll_at,
  };
}

function throwRecoveryError(error: { code?: string; message?: string } | null): never {
  if (error?.code === '42501' || error?.code === '28000') {
    throw new PlansApiError(403, 'Vous n’avez plus les droits nécessaires pour reprendre ce document.');
  }
  if (error?.code === '23505') {
    throw new PlansApiError(409, 'Cette clé de reprise appartient à une autre demande. Actualisez le chantier.');
  }
  if (error?.code === '22023') throw new PlansApiError(400, 'Demande de reprise invalide.');
  if (error?.code === '55000') {
    throw new PlansApiError(409, 'Reprise indisponible. Actualisez puis réessayez.');
  }
  throw new PlansApiError(500, 'Préparation de la reprise impossible.');
}

function throwDatabaseError(error: { code?: string; message?: string } | null): never {
  const classified = classifyPlansDatabaseError(error);
  throw new PlansApiError(classified.status, classified.message);
}

function mapVersion(row: any): PlanDocumentVersion {
  const document = Array.isArray(row.plan_documents) ? row.plan_documents[0] : row.plan_documents;
  return { id: row.id, documentId: row.document_id, versionNumber: row.version_number, fileName: document.original_file_name, mediaType: document.media_type, classification: document.classification, storagePath: row.storage_path, fileSizeBytes: Number(row.file_size_bytes), pageCount: row.page_count, validationStatus: row.validation_status, rejectionReason: row.rejection_reason, createdAt: row.created_at };
}
