'use client';

import { getSupabaseClient } from '@/lib/supabase';
import { classifyPlansDatabaseError } from './database-errors';
import type { CreatePlanDocumentInput, PlanDocumentScanStatus, PlanMeasurement, PlanPricingInputs, PlansCommand, PlansSnapshot, SaveMeasurementInput } from './types';
import type { KnowledgeDraft, KnowledgeFact } from './project-knowledge';
import type { KnownPurchasePrice } from './purchasing';

export async function listProjectPurchasePrices(projectId: string): Promise<KnownPurchasePrice[]> {
  const { data, error } = await getSupabaseClient().rpc('list_plan_purchase_prices', { p_project_id: projectId });
  if (error || !Array.isArray(data)) return [];
  return data.flatMap((row) => {
    const cents = Number(row.unit_cost_cents);
    if (!Number.isSafeInteger(cents) || !row.description || !row.unit || !row.price_observed_on) return [];
    return [{
      id: row.id, label: row.description, unit: row.unit,
      price: {
        priceHtCents: cents, basis: 'purchase_unit' as const,
        provenance: {
          kind: 'quote_cost_item' as const, label: row.source ? 'Coût interne · ' + row.source : 'Coût interne du chantier',
          reference: row.id, observedAt: row.price_observed_on,
        },
        vendor: row.supplier ? { name: row.supplier } : undefined,
      },
    }];
  });
}

export async function listProjectKnowledge(projectId: string): Promise<KnowledgeFact[]> {
  const { data, error } = await getSupabaseClient().rpc('list_project_knowledge', { p_project_id: projectId });
  if (error || !Array.isArray(data)) throw new Error('Dossier de connaissances indisponible.');
  return data;
}

export async function saveProjectKnowledge(projectId: string, operationId: string, draft: KnowledgeDraft, previousId?: string) {
  const { data, error } = await getSupabaseClient().rpc('save_project_knowledge_fact', {
    p_project_id: projectId, p_operation_id: operationId, p_fact: draft, p_previous_id: previousId ?? null,
  });
  if (error?.code === '23505') throw new Error('La source a déjà été corrigée. Rechargez les informations.');
  if (error?.code === '42501') throw new Error('Seul un responsable de l’entreprise peut valider une information.');
  if (error && classifyPlansDatabaseError(error).cause === 'feature_closed') {
    throw new Error('Plans et métrés ne sont pas ouverts pour cette entreprise.');
  }
  if (error || typeof data !== 'string') throw new Error('Cette information ne peut pas être enregistrée.');
  return data;
}

async function plansFetch<T>(projectId: string, init?: RequestInit, query = ''): Promise<T> {
  const supabase = getSupabaseClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Authentification requise.');
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/plans${query}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init?.headers || {}) },
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'Opération impossible.');
  return payload as T;
}

export function listPlansAndMeasurements(projectId: string, signal?: AbortSignal): Promise<PlansSnapshot> {
  return plansFetch(projectId, { signal });
}

export function listPlanScanStatuses(projectId: string, signal: AbortSignal): Promise<{ documents: PlanDocumentScanStatus[] }> {
  return plansFetch(projectId, { signal }, '?view=scan-status');
}

export async function getPlanMeasurementCapabilities(projectId: string, signal?: AbortSignal): Promise<PlansSnapshot['capability']> {
  return plansFetch(projectId, { signal }, '?view=capability');
}

export async function createPlanUpload(projectId: string, input: Omit<CreatePlanDocumentInput, 'action'>) {
  return plansFetch<{ versionId: string; documentId: string; versionNumber: number; upload: { bucket: string; path: string; token: string; signedUrl: string } }>(projectId, { method: 'POST', body: JSON.stringify({ action: 'createDocument', ...input }) });
}

export async function uploadPlanFile(upload: { bucket: string; path: string; token: string }, file: File): Promise<void> {
  const { error } = await getSupabaseClient().storage.from(upload.bucket).uploadToSignedUrl(upload.path, upload.token, file, { contentType: file.type, upsert: false });
  if (error) throw new Error('Import du fichier impossible.');
}

export function finalizePlanUpload(projectId: string, versionId: string) {
  return commandPlans<
    | { queued: true; version: { id: string; validationStatus: 'quarantined'; pageCount: null } }
    | { queued?: false; version: { id: string; validationStatus: 'validated' | 'rejected'; pageCount: number | null } }
  >(projectId, { action: 'finalizeUpload', versionId });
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
