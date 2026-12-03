import type { SupabaseClient } from '@supabase/supabase-js';
import { createPlansRequestClient, PlansApiError, plansApiError } from '@/lib/plans-metres/server-auth';
import type { PlanCapability, PlanDocumentVersion, PlanMeasurement, PlansCommand, PlansSnapshot } from '@/lib/plans-metres/types';
import { parsePlansCommand } from '@/lib/plans-metres/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface Context { params: Promise<{ projectId: string }> }

export async function GET(request: Request, context: Context): Promise<Response> {
  try {
    const { projectId } = await context.params;
    const { client } = await createPlansRequestClient(request);
    const capability = await getCapability(client, projectId);
    const [versions, measurements, proposals] = await Promise.all([
      client.from('plan_document_versions').select('id,document_id,version_number,storage_path,file_size_bytes,page_count,validation_status,rejection_reason,created_at,plan_documents!inner(original_file_name,media_type,classification)').eq('project_id', projectId).is('deleted_at', null).order('created_at', { ascending: false }),
      client.from('plan_measurements').select('id,document_version_id,page_number,kind,label,quantity,unit,method,source,assumptions,status,validated_at,created_at,updated_at').eq('project_id', projectId).order('updated_at', { ascending: false }),
      client.from('plan_quote_proposals').select('id,status,estimate_id,created_at').eq('project_id', projectId).order('created_at', { ascending: false }),
    ]);
    const failure = versions.error || measurements.error || proposals.error;
    if (failure) throw new PlansApiError(failure.code === '42501' ? 403 : 500, failure.code === '42501' ? 'Accès au projet refusé.' : 'Lecture impossible.');
    const mappedVersions = (versions.data || []).map(mapVersion);
    const readableVersions = mappedVersions.filter(version => version.validationStatus === 'validated');
    if (readableVersions.length) {
      const signed = await client.storage.from('project-plans').createSignedUrls(readableVersions.map(version => version.storagePath), 600);
      for (const item of signed.data || []) {
        const version = mappedVersions.find(candidate => candidate.storagePath === item.path);
        if (version && item.signedUrl) version.previewUrl = item.signedUrl;
      }
    }
    const snapshot: PlansSnapshot = {
      capability,
      documents: mappedVersions,
      measurements: (measurements.data || []).map(mapMeasurement),
      quoteProposals: (proposals.data || []).map(row => ({ id: row.id, status: row.status, estimateId: row.estimate_id, createdAt: row.created_at })),
    };
    return Response.json(snapshot, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return plansApiError(error);
  }
}

export async function POST(request: Request, context: Context): Promise<Response> {
  try {
    const { projectId } = await context.params;
    const { client, user } = await createPlansRequestClient(request);
    const capability = await getCapability(client, projectId);
    if (!capability.enabled) throw new PlansApiError(403, 'Plans et métrés ne sont pas activés pour le moment.');
    const command = parsePlansCommand(await request.json(), capability.maxFileBytes);
    const result = await executeCommand(client, user.id, projectId, command);
    return Response.json(result, { status: command.action === 'createDocument' || command.action === 'createQuoteProposal' ? 201 : 200, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return plansApiError(error);
  }
}

async function getCapability(client: SupabaseClient, projectId: string): Promise<PlanCapability> {
  const { data, error } = await client.rpc('get_plan_measurement_capability', { p_project_id: projectId });
  if (error) throw new PlansApiError(error.code === '42501' ? 403 : 500, error.code === '42501' ? 'Accès au projet refusé.' : 'Configuration indisponible.');
  return data as PlanCapability;
}

async function executeCommand(client: SupabaseClient, userId: string, projectId: string, command: PlansCommand): Promise<unknown> {
  if (command.action === 'createDocument') {
    const { data, error } = await client.rpc('create_plan_document_version', {
      p_project_id: projectId, p_file_name: command.fileName, p_media_type: command.mediaType,
      p_classification: command.classification, p_file_size_bytes: command.sizeBytes, p_document_id: command.documentId || null,
    });
    if (error || !data) throwDatabaseError(error);
    const version = Array.isArray(data) ? data[0] : data;
    const signed = await client.storage.from('project-plans').createSignedUploadUrl(version.storage_path);
    if (signed.error || !signed.data) throw new PlansApiError(500, 'Préparation de l’import impossible.');
    return { versionId: version.id, documentId: version.document_id, versionNumber: version.version_number, upload: { bucket: 'project-plans', path: version.storage_path, token: signed.data.token, signedUrl: signed.data.signedUrl } };
  }
  if (command.action === 'finalizeUpload') {
    const { data, error } = await client.functions.invoke('validate-plan-upload', { body: { projectId, versionId: command.versionId } });
    if (error) throw new PlansApiError(422, 'Le fichier reste en quarantaine. Sa validation a échoué.');
    return data;
  }
  if (command.action === 'saveMeasurement') {
    if (command.source.page !== command.pageNumber) throw new PlansApiError(422, 'La page du tracé ne correspond pas au métré.');
    const values = {
      project_id: projectId, document_version_id: command.documentVersionId, page_number: command.pageNumber,
      kind: command.kind, label: command.label, quantity: command.quantity, unit: command.unit, method: command.method,
      source: command.source, assumptions: command.assumptions, status: 'needs_review', updated_by: userId,
    };
    if (command.measurementId) {
      const { data: current, error: currentError } = await client.from('plan_measurements').select('id,organization_id,created_by,status').eq('id', command.measurementId).eq('project_id', projectId).maybeSingle();
      if (currentError || !current) throw new PlansApiError(404, 'Métré introuvable.');
      const { data, error } = await client.from('plan_measurements').update(values).eq('id', command.measurementId).select().single();
      if (error) throwDatabaseError(error);
      return { measurement: data };
    }
    const { data: project, error: projectError } = await client.from('projects').select('organization_id').eq('id', projectId).single();
    if (projectError || !project) throw new PlansApiError(403, 'Accès au projet refusé.');
    const { data, error } = await client.from('plan_measurements').insert({ ...values, organization_id: project.organization_id, created_by: userId }).select().single();
    if (error) throwDatabaseError(error);
    return { measurement: data };
  }
  if (command.action === 'validateMeasurement') {
    const { data, error } = await client.from('plan_measurements').update({ status: command.accepted ? 'validated' : 'rejected', updated_by: userId }).eq('id', command.measurementId).eq('project_id', projectId).select().single();
    if (error) throwDatabaseError(error);
    return { measurement: data };
  }
  if (command.action === 'createQuoteProposal') {
    const { data, error } = await client.rpc('create_plan_quote_proposal', { p_project_id: projectId, p_measurement_ids: command.measurementIds, p_operation_key: command.operationKey });
    if (error) throwDatabaseError(error);
    return { proposal: Array.isArray(data) ? data[0] : data };
  }
  if (command.action === 'deleteDocument') {
    const versions = await client.from('plan_document_versions').select('storage_path').eq('project_id', projectId).eq('document_id', command.documentId);
    if (versions.error) throwDatabaseError(versions.error);
    const { data, error } = await client.rpc('delete_plan_document', { p_project_id: projectId, p_document_id: command.documentId });
    if (error) throwDatabaseError(error);
    const paths = (versions.data || []).map(version => version.storage_path);
    if (paths.length) {
      const removed = await client.storage.from('project-plans').remove(paths);
      if (removed.error) throw new PlansApiError(500, 'Le document est masqué. La purge privée doit être relancée.');
    }
    return { document: data };
  }
  const { data, error } = await client.rpc('apply_plan_quote_proposal', { p_proposal_id: command.proposalId, p_operation_key: command.operationKey });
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

function mapMeasurement(row: any): PlanMeasurement {
  return { id: row.id, documentVersionId: row.document_version_id, pageNumber: row.page_number, kind: row.kind, label: row.label, quantity: Number(row.quantity), unit: row.unit, method: row.method, source: row.source, assumptions: row.assumptions, status: row.status, validatedAt: row.validated_at, createdAt: row.created_at, updatedAt: row.updated_at };
}
