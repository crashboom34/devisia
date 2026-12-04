'use client';

import { getSupabaseClient } from '@/lib/supabase';
import type { CreatePlanDocumentInput, PlanMeasurement, PlanPricingInputs, PlansCommand, PlansSnapshot, SaveMeasurementInput } from './types';

async function plansFetch<T>(projectId: string, init?: RequestInit): Promise<T> {
  const supabase = getSupabaseClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Authentification requise.');
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/plans`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init?.headers || {}) },
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'Opération impossible.');
  return payload as T;
}

export function listPlansAndMeasurements(projectId: string): Promise<PlansSnapshot> {
  return plansFetch(projectId);
}

export async function getPlanMeasurementCapabilities(projectId: string): Promise<{ autoTakeoff: boolean; localOcr: boolean }> {
  const { data, error } = await getSupabaseClient().rpc('get_plan_measurement_capability', { p_project_id: projectId });
  if (error) throw new Error('Les droits de lecture automatique sont indisponibles.');
  const row = Array.isArray(data) ? data[0] : data;
  const capability = row && typeof row === 'object' ? row as Record<string, unknown> : {};
  return { autoTakeoff: capability.auto_takeoff === true, localOcr: capability.local_ocr === true };
}

export async function createPlanUpload(projectId: string, input: Omit<CreatePlanDocumentInput, 'action'>) {
  return plansFetch<{ versionId: string; documentId: string; versionNumber: number; upload: { bucket: string; path: string; token: string; signedUrl: string } }>(projectId, { method: 'POST', body: JSON.stringify({ action: 'createDocument', ...input }) });
}

export async function uploadPlanFile(upload: { bucket: string; path: string; token: string }, file: File): Promise<void> {
  const { error } = await getSupabaseClient().storage.from(upload.bucket).uploadToSignedUrl(upload.path, upload.token, file, { contentType: file.type, upsert: false });
  if (error) throw new Error('Import du fichier impossible.');
}

export function finalizePlanUpload(projectId: string, versionId: string) {
  return commandPlans<{ version: { id: string; validationStatus: 'validated' | 'rejected'; pageCount: number | null } }>(projectId, { action: 'finalizeUpload', versionId });
}

export function savePlanMeasurement(projectId: string, input: Omit<SaveMeasurementInput, 'action'>): Promise<{ measurement: PlanMeasurement }> {
  return commandPlans(projectId, { action: 'saveMeasurement', ...input });
}

export function validatePlanMeasurement(projectId: string, measurementId: string, accepted: boolean) {
  return commandPlans<{ measurement: PlanMeasurement }>(projectId, { action: 'validateMeasurement', measurementId, accepted });
}

export function createPlanQuoteProposal(projectId: string, measurementIds: string[], operationKey: string, pricingInputs?: PlanPricingInputs) {
  return commandPlans<{ proposal: { id: string; status: string } }>(projectId, { action: 'createQuoteProposal', measurementIds, operationKey, pricingInputs });
}

export function applyPlanQuoteProposal(projectId: string, proposalId: string, operationKey: string) {
  return commandPlans<{ estimate: { id: string; quote_status: 'draft'; is_active: false } }>(projectId, { action: 'applyQuoteProposal', proposalId, operationKey });
}

export function deletePlanDocument(projectId: string, documentId: string) {
  return commandPlans<{ document: { id: string; deleted_at: string } }>(projectId, { action: 'deleteDocument', documentId });
}

function commandPlans<T>(projectId: string, command: PlansCommand): Promise<T> {
  return plansFetch(projectId, { method: 'POST', body: JSON.stringify(command) });
}
