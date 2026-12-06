import type { SupabaseClient } from '@supabase/supabase-js';
import { createPlansRequestClient, PlansApiError, plansApiError } from '@/lib/plans-metres/server-auth';
import type { PlanCapability, PlanDocumentVersion, PlanMeasurement, PlansCommand, PlansSnapshot } from '@/lib/plans-metres/types';
import { parsePlansCommand, verifyGeometricQuantity } from '@/lib/plans-metres/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface Context { params: Promise<{ projectId: string }> }
const privateHeaders = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request, context: Context): Promise<Response> {
  try {
    const { projectId } = await context.params;
    const { client } = await createPlansRequestClient(request);
    const capability = await getCapability(client, projectId);
    if (new URL(request.url).searchParams.get('view') === 'capability') {
      return Response.json(capability, { headers: privateHeaders });
    }
    if (!capability.enabled) throw new PlansApiError(403, 'Plans et métrés ne sont pas activés pour cette entreprise.');
    const [versions, measurements, proposals] = await Promise.all([
      client.from('plan_document_versions').select('id,document_id,version_number,storage_path,file_size_bytes,page_count,validation_status,rejection_reason,created_at,plan_documents!inner(original_file_name,media_type,classification)').eq('project_id', projectId).is('deleted_at', null).order('created_at', { ascending: false }),
      client.from('plan_measurements').select('id,document_version_id,page_number,kind,label,quantity,unit,method,source,assumptions,status,validated_at,created_at,updated_at').eq('project_id', projectId).order('updated_at', { ascending: false }),
      client.from('plan_quote_proposals').select('id,status,estimate_id,created_at').eq('project_id', projectId).order('created_at', { ascending: false }),
    ]);
    const failure = versions.error || measurements.error || proposals.error;
    if (failure) throw new PlansApiError(failure.code === '42501' ? 403 : 500, failure.code === '42501' ? 'Accès au projet refusé.' : 'Lecture impossible.');
    const mappedVersions = (versions.data || []).map(mapVersion);
    const readableVersions = mappedVersions.filter(version => version.validationStatus === 'validated');
    for (let offset = 0; offset < readableVersions.length; offset += 50) {
      const batch = readableVersions.slice(offset, offset + 50);
      const signed = await client.functions.invoke('manage-plan-storage', {
        body: { action: 'createPreviewUrls', projectId, versionIds: batch.map(version => version.id) },
      });
      if (signed.error) throw new PlansApiError(500, 'Prévisualisation indisponible.');
      for (const item of signed.data?.previews || []) {
        const version = mappedVersions.find(candidate => candidate.id === item.versionId);
        if (version && typeof item.signedUrl === 'string') version.previewUrl = item.signedUrl;
      }
    }
    const snapshot: PlansSnapshot = {
      capability,
      documents: mappedVersions,
      measurements: (measurements.data || []).map(mapMeasurement),
      quoteProposals: (proposals.data || []).map(row => ({ id: row.id, status: row.status, estimateId: row.estimate_id, createdAt: row.created_at })),
    };
    return Response.json(snapshot, { headers: privateHeaders });
  } catch (error) {
    return plansApiError(error);
  }
}

export async function POST(request: Request, context: Context): Promise<Response> {
  try {
    const { projectId } = await context.params;
    const { client } = await createPlansRequestClient(request);
    const capability = await getCapability(client, projectId);
    if (!capability.enabled) throw new PlansApiError(403, 'Plans et métrés ne sont pas activés pour le moment.');
    let command: PlansCommand;
    try {
      command = parsePlansCommand(await request.json(), capability.maxFileBytes);
    } catch {
      throw new PlansApiError(400, 'Commande invalide.');
    }
    const result = await executeCommand(client, projectId, command);
    return Response.json(result, { status: command.action === 'createDocument' || command.action === 'createQuoteProposal' ? 201 : 200, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return plansApiError(error);
  }
}

async function getCapability(client: SupabaseClient, projectId: string): Promise<PlanCapability> {
  const { data, error } = await client.rpc('get_plan_measurement_capability', { p_project_id: projectId });
  if (error) throw new PlansApiError(error.code === '42501' ? 403 : 500, error.code === '42501' ? 'Accès au projet refusé.' : 'Configuration indisponible.');
  return {
    enabled: data?.enabled === true,
    maxPages: data?.maxPages,
    maxFileBytes: data?.maxFileBytes,
    allowedMediaTypes: data?.allowedMediaTypes,
    autoTakeoff: data?.auto_takeoff === true,
    localOcr: data?.local_ocr === true,
    documentAi: data?.document_ai === true,
    purchasing: data?.purchasing === true,
    volumeView: data?.volume_view === true,
    refinement: data?.refinement === true,
  };
}

async function executeCommand(client: SupabaseClient, projectId: string, command: PlansCommand): Promise<unknown> {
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
  if (command.action === 'finalizeUpload') {
    const { data, error } = await client.functions.invoke('validate-plan-upload', { body: { projectId, versionId: command.versionId } });
    if (error) throw new PlansApiError(422, 'Le fichier reste en quarantaine. Sa validation a échoué.');
    if (!data?.version) throw new PlansApiError(500, 'Validation documentaire indisponible.');
    return data;
  }
  if (command.action === 'saveMeasurement') {
    if (command.source.page !== command.pageNumber) throw new PlansApiError(422, 'La page du tracé ne correspond pas au métré.');
    let verifiedQuantity: number;
    try {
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

function throwDatabaseError(error: { code?: string; message?: string } | null): never {
  if (error?.code === '42501' || error?.code === '28000') throw new PlansApiError(403, 'Droits insuffisants.');
  if (error?.code === '23505') throw new PlansApiError(409, 'Cette opération existe déjà.');
  if (error?.code === '23514' || error?.code === '22023' || error?.code === '55000') throw new PlansApiError(422, 'La donnée ne respecte pas les règles de validation.');
  throw new PlansApiError(500, 'Enregistrement impossible.');
}

function mapVersion(row: any): PlanDocumentVersion {
  const document = Array.isArray(row.plan_documents) ? row.plan_documents[0] : row.plan_documents;
  return { id: row.id, documentId: row.document_id, versionNumber: row.version_number, fileName: document.original_file_name, mediaType: document.media_type, classification: document.classification, storagePath: row.storage_path, fileSizeBytes: Number(row.file_size_bytes), pageCount: row.page_count, validationStatus: row.validation_status, rejectionReason: row.rejection_reason, createdAt: row.created_at };
}

export function mapMeasurement(row: any): PlanMeasurement {
  return { id: row.id, documentVersionId: row.document_version_id, pageNumber: row.page_number, kind: row.kind, label: row.label, quantity: Number(row.quantity), unit: row.unit, method: row.method, source: row.source, assumptions: row.assumptions, status: row.status, validatedAt: row.validated_at, createdAt: row.created_at, updatedAt: row.updated_at };
}
