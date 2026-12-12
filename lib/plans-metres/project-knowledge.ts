import type { NormalizedPoint } from './types';
import type { TakeoffFact } from './takeoff';

export type KnowledgeKind = 'ceiling_height' | 'project_surface' | 'habitable_area' | 'levels' | 'room_count'
  | 'window_count' | 'area' | 'length' | 'count' | 'volume' | 'dimension' | 'material' | 'annotation';
export type KnowledgeMethod = 'documented' | 'observation_ai' | 'hypothesis' | 'geometry' | 'artisan';
export type KnowledgeStatus = 'observed' | 'validated' | 'rejected';

export interface KnowledgeDraft {
  kind: KnowledgeKind;
  label: string;
  value: string | number;
  unit?: string;
  level?: string;
  room?: string;
  work?: string;
  method: KnowledgeMethod;
  status: KnowledgeStatus;
  sourceVersionId?: string;
  sourcePage?: number;
  sourceZone?: NormalizedPoint[];
  hypotheses?: string;
}

export interface KnowledgeFact {
  id: string;
  previous_id: string | null;
  revision: number;
  kind: KnowledgeKind;
  label: string;
  value: string | number;
  unit: string | null;
  level: string | null;
  room: string | null;
  work: string | null;
  method: KnowledgeMethod;
  status: KnowledgeStatus;
  source_version_id: string | null;
  source_page: number | null;
  source_zone?: NormalizedPoint[] | null;
  hypotheses: string | null;
  document_name: string | null;
  document_id: string | null;
  document_revision: number | null;
  source_available: boolean;
  created_at: string;
}

export const knowledgeMethodLabels: Record<KnowledgeMethod, string> = {
  documented: 'Mention du document',
  observation_ai: 'Observation IA',
  hypothesis: 'Hypothèse',
  geometry: 'Mesure géométrique',
  artisan: 'Saisie artisan',
};

const refinementKeysByKind = {
  project_surface: 'surface-projet-m2',
  levels: 'nombre-niveaux',
  window_count: 'nombre-fenetres',
  ceiling_height: 'hauteur-sous-plafond-m',
} as const;

export function currentKnowledgeFacts(facts: KnowledgeFact[]) {
  const previous = new Set(facts.map((fact) => fact.previous_id));
  return facts.filter((fact) => !previous.has(fact.id));
}

export function sameKnowledgeSubject(fact: KnowledgeFact, draft: KnowledgeDraft) {
  return fact.kind === draft.kind && fact.source_version_id === (draft.sourceVersionId ?? null)
    && fact.source_page === (draft.sourcePage ?? null) && fact.level === (draft.level ?? null)
    && fact.room === (draft.room ?? null) && fact.work === (draft.work ?? null)
    && (fact.kind !== 'annotation' || fact.label === draft.label);
}

export function draftFromPlanFact(
  fact: TakeoffFact,
  level?: string,
  status: KnowledgeStatus = 'validated',
): KnowledgeDraft | undefined {
  if (fact.status !== 'proposed') return undefined;
  const scope = fact.type === 'project_surface' ? undefined : level;
  if (fact.type === 'height' && !scope) return undefined;
  const kind = fact.type === 'height' ? 'ceiling_height'
    : fact.type === 'project_surface' || fact.type === 'dimension' || fact.type === 'material' ? fact.type : 'annotation';
  return {
    kind, label: fact.label, value: kind === 'annotation' ? String(fact.value) : fact.value,
    unit: kind === 'annotation' ? undefined : fact.unit, level: scope,
    room: fact.type === 'height' ? fact.label.split(' · ')[1] : undefined,
    method: fact.type === 'room' ? 'geometry' : 'documented', status,
    sourceVersionId: fact.source.documentVersionId,
    sourcePage: fact.source.page,
    sourceZone: fact.source.normalizedPoints.slice(0, 8),
    hypotheses: fact.hypotheses.join(' ').slice(0, 500) || undefined,
  };
}

export function demoKnowledgeAnswers(facts: KnowledgeFact[]) {
  const grouped = new Map<string, KnowledgeFact[]>();
  for (const fact of currentKnowledgeFacts(facts)) {
    const key = refinementKeysByKind[fact.kind as keyof typeof refinementKeysByKind];
    if (!key || !fact.source_available || fact.level || fact.room || fact.work || fact.status === 'rejected'
      || fact.method === 'observation_ai' || fact.method === 'hypothesis') continue;
    grouped.set(key, [...(grouped.get(key) ?? []), fact]);
  }
  return Array.from(grouped).flatMap(([key, candidates]) => {
    const valid = candidates.filter((fact) => fact.status === 'validated');
    if (!valid.length || new Set(candidates.map((fact) => fact.value)).size > 1) return [];
    const first = valid[0];
    return [{
      answer_key: key,
      answer_value: String(first.value),
      answer_unit: first.unit === 'u' ? null : first.unit,
      fact_ids: valid.map((fact) => fact.id),
      sources: valid.map((fact) => ({
        fact_id: fact.id, source_type: fact.source_version_id ? 'plan' : 'artisan',
        document_id: fact.document_id, document_version_id: fact.source_version_id,
        page_number: fact.source_page, label: fact.document_name ?? fact.label,
      })),
      validated_at: first.created_at,
    }];
  });
}
