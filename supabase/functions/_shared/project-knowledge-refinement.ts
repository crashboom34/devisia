import {
  PROJECT_KNOWLEDGE_QUESTION_CATALOG,
  type ProjectKnowledgeQuestionId,
  type RefinementKnowledgeProvenance,
  type RefinementKnowledgeSource,
  type RefinementState,
} from './btp-refinement.ts';

export const PROJECT_KNOWLEDGE_RPC = 'list_project_knowledge_answers';

export const PROJECT_KNOWLEDGE_FACT_MAP = {
  project_surface: 'surface-projet-m2',
  levels: 'nombre-niveaux',
  window_count: 'nombre-fenetres',
  ceiling_height: 'hauteur-sous-plafond-m',
} as const satisfies Record<string, ProjectKnowledgeQuestionId>;

export interface ProjectKnowledgeAnswerRow {
  answer_key: ProjectKnowledgeQuestionId;
  answer_value: string;
  answer_unit: string | null;
  fact_ids: string[];
  sources: Array<{
    fact_id: string;
    source_type: 'plan' | 'document' | 'artisan';
    document_id: string | null;
    document_version_id: string | null;
    page_number: number | null;
    label: string;
  }>;
  validated_at: string;
}

export interface ProjectKnowledgeAnswerProvenance {
  answerKey: ProjectKnowledgeQuestionId;
  value: string;
  provenance: RefinementKnowledgeProvenance;
}

export interface ProjectKnowledgeReadResult {
  status: 'available' | 'unavailable';
  rows: unknown;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const allowedKeys = new Set<string>(PROJECT_KNOWLEDGE_QUESTION_CATALOG.map((item) => item.id));

function unavailableCapability(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as Record<string, unknown>;
  const code = typeof record.code === 'string' ? record.code : '';
  const message = typeof record.message === 'string' ? record.message : '';
  return code === 'PGRST202' || code === '42883' ||
    (code === '55000' && /project knowledge disabled/i.test(message)) ||
    /could not find.*list_project_knowledge_answers/i.test(message);
}

/** Read through a caller-scoped Supabase client so SQL can enforce auth.uid(). */
export async function listProjectKnowledgeAnswers(
  scoped: { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> },
  projectId: string,
): Promise<ProjectKnowledgeReadResult> {
  const { data, error } = await scoped.rpc(PROJECT_KNOWLEDGE_RPC, { p_project_id: projectId });
  if (error) {
    if (unavailableCapability(error)) return { status: 'unavailable', rows: [] };
    throw error;
  }
  return { status: 'available', rows: data };
}

export async function refreshPlanKnowledgeForNewEstimate(
  state: RefinementState,
  readCurrent: () => Promise<ProjectKnowledgeReadResult>,
): Promise<RefinementState> {
  const hasPlanKnowledge = state.facts.some((fact) => fact.source === 'knowledge')
    || state.questions.some((question) => question.answerSource === 'knowledge');
  if (!hasPlanKnowledge) return state;
  const current = await readCurrent().catch(() => null);
  const authoritativeRows = current?.status === 'available' && Array.isArray(current.rows) ? current.rows : [];
  return mergeProjectKnowledge(state, authoritativeRows).state;
}

function normalizedNumber(value: unknown, maximum: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\d+(?:[.,]\d{1,3})?$/.test(trimmed)) return null;
  const number = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(number) || number <= 0 || number > maximum) return null;
  return trimmed.replace('.', ',');
}

function canonicalValue(key: ProjectKnowledgeQuestionId, value: unknown, unit: unknown): string | null {
  if (key === 'surface-projet-m2') {
    const number = normalizedNumber(value, 1_000_000);
    return number && (unit === 'm2' || unit === 'm²') ? `${number} m²` : null;
  }
  if (key === 'hauteur-sous-plafond-m') {
    const number = normalizedNumber(value, 100);
    return number && unit === 'm' ? `${number} m` : null;
  }
  if (unit !== null || typeof value !== 'string' || !/^\d+$/.test(value.trim())) return null;
  const number = Number(value.trim());
  const maximum = key === 'nombre-niveaux' ? 500 : 100_000;
  const minimum = key === 'nombre-fenetres' ? 0 : 1;
  return Number.isSafeInteger(number) && number >= minimum && number <= maximum ? String(number) : null;
}

function source(raw: unknown, factIds: Set<string>): RefinementKnowledgeSource | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const sourceType = item.source_type;
  const factId = item.fact_id;
  const documentId = item.document_id;
  const documentVersionId = item.document_version_id;
  const pageNumber = item.page_number;
  const label = typeof item.label === 'string' ? item.label.trim() : '';
  if (
    typeof factId !== 'string' || !uuid.test(factId) || !factIds.has(factId) ||
    (sourceType !== 'plan' && sourceType !== 'document' && sourceType !== 'artisan') ||
    (documentId !== null && (typeof documentId !== 'string' || !uuid.test(documentId))) ||
    (documentVersionId !== null && (typeof documentVersionId !== 'string' || !uuid.test(documentVersionId))) ||
    (pageNumber !== null && (!Number.isInteger(pageNumber) || Number(pageNumber) < 1 || Number(pageNumber) > 100_000)) ||
    !label || label.length > 200
  ) return null;
  return {
    factId,
    sourceType,
    documentId: documentId as string | null,
    documentVersionId: documentVersionId as string | null,
    pageNumber: pageNumber as number | null,
    label,
  };
}

function answer(raw: unknown): ProjectKnowledgeAnswerProvenance | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.answer_key !== 'string' || !allowedKeys.has(row.answer_key)) return null;
  const answerKey = row.answer_key as ProjectKnowledgeQuestionId;
  const value = canonicalValue(answerKey, row.answer_value, row.answer_unit);
  if (!value || !Array.isArray(row.fact_ids) || row.fact_ids.length === 0 || row.fact_ids.length > 20) return null;
  const factIds = row.fact_ids.filter((id): id is string => typeof id === 'string' && uuid.test(id));
  if (factIds.length !== row.fact_ids.length || new Set(factIds).size !== factIds.length) return null;
  if (!Array.isArray(row.sources) || row.sources.length === 0 || row.sources.length > 20) return null;
  const idSet = new Set(factIds);
  const sources = row.sources.map((item) => source(item, idSet));
  if (sources.some((item) => item === null)) return null;
  if (factIds.some((id) => !sources.some((item) => item?.factId === id))) return null;
  if (typeof row.validated_at !== 'string' || !row.validated_at || !Number.isFinite(Date.parse(row.validated_at))) return null;
  return {
    answerKey,
    value,
    provenance: {
      validatedAt: row.validated_at,
      factIds,
      sources: sources as RefinementKnowledgeSource[],
    },
  };
}

export function mergeProjectKnowledge(
  state: RefinementState,
  raw: unknown,
): { state: RefinementState; applied: ProjectKnowledgeAnswerProvenance[]; ignored: number } {
  if (!Array.isArray(raw)) return { state, applied: [], ignored: raw == null ? 0 : 1 };
  const parsed = raw.slice(0, 100).map(answer);
  const counts = new Map<ProjectKnowledgeQuestionId, number>();
  for (const item of parsed) if (item) counts.set(item.answerKey, (counts.get(item.answerKey) ?? 0) + 1);
  const accepted = parsed.filter((item): item is ProjectKnowledgeAnswerProvenance =>
    !!item && counts.get(item.answerKey) === 1
  );
  const returnedKeys = new Set<ProjectKnowledgeQuestionId>();
  for (const item of raw) {
    if (item && typeof item === 'object') {
      const key = (item as Record<string, unknown>).answer_key;
      if (typeof key === 'string' && allowedKeys.has(key)) returnedKeys.add(key as ProjectKnowledgeQuestionId);
    }
  }
  let facts = state.facts.map((fact) => ({ ...fact }));
  const questions = state.questions.map((question) => ({ ...question }));
  const applied: ProjectKnowledgeAnswerProvenance[] = [];

  for (const key of Array.from(allowedKeys)) {
    const userOwned = facts.some((fact) => fact.key === key && fact.source === 'user');
    const knowledgeOwned = facts.some((fact) => fact.key === key && fact.source === 'knowledge');
    if (!knowledgeOwned || (!userOwned && returnedKeys.has(key as ProjectKnowledgeQuestionId))) continue;
    facts = facts.filter((fact) => !(fact.key === key && fact.source === 'knowledge'));
    const question = questions.find((candidate) => candidate.id === key);
    if (!userOwned && question?.answerSource === 'knowledge') {
      question.status = 'OPEN';
      delete question.answer;
      delete question.answerSource;
    }
  }

  for (const item of accepted) {
    const question = questions.find((candidate) => candidate.id === item.answerKey);
    const existing = facts.filter((fact) => fact.key === item.answerKey);
    const explicit = existing.some((fact) => fact.source === 'user');
    const knowledgeOwnedAnswer = existing.some((fact) => fact.source === 'knowledge');
    if (explicit || (question?.status === 'ANSWERED' && !knowledgeOwnedAnswer)) continue;

    const prior = existing.find((fact) => fact.source === 'knowledge');
    const factChanged = !prior || prior.value !== item.value ||
      JSON.stringify(prior.provenance) !== JSON.stringify(item.provenance);
    if (factChanged) {
      facts = facts.filter((fact) => !(fact.key === item.answerKey && fact.source === 'knowledge'));
      facts.push({
        key: item.answerKey,
        value: item.value,
        status: 'KNOWN',
        scope: 'BASE',
        source: 'knowledge',
        revision: state.version + 1,
        provenance: item.provenance,
      });
    }
    const questionChanged = !!question && (question.status === 'OPEN' || question.answer !== item.value);
    if (questionChanged && question) {
      question.answer = item.value;
      question.answerSource = 'knowledge';
      question.status = 'ANSWERED';
    }
    if (factChanged || questionChanged) applied.push(item);
  }

  return {
    state: { ...state, facts, questions },
    applied,
    ignored: raw.length - accepted.length,
  };
}
