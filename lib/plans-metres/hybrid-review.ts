import type { DossierPage } from './dossier';
import { recordedVisionBySha256 } from './recorded-vision';
import { classifySheet } from './sheet-review';
import type { TakeoffFact, TakeoffSource } from './takeoff';

export interface HybridRecordedObservation {
  kind: string;
  text: string;
  zone: number[];
  evidence?: string;
  classification?: string;
}

export interface HybridRecordedReview {
  model: string;
  status?: string;
  documentType?: string;
  observations: HybridRecordedObservation[];
}

export type HybridProposalStatus =
  | 'corroborated'
  | 'relocated'
  | 'contradictory'
  | 'blocked_identity'
  | 'duplicate'
  | 'unmatched';

export interface HybridFactProposal {
  id: string;
  ouvrageId: string;
  pageKey: string;
  observationIndex: number;
  segmentIndex: number;
  observationKind: string;
  observationText: string;
  model: string;
  status: HybridProposalStatus;
  zoneStatus: 'consistent' | 'mismatched' | 'invalid';
  categoryMismatch: boolean;
  requiresHumanReview: true;
  building: string;
  level: string;
  localFactId?: string;
  localFactType?: TakeoffFact['type'];
  source?: TakeoffSource;
}

export function recordedHybridReview(fingerprint: string) {
  return recordedVisionBySha256[fingerprint];
}

const MAX_RECORDED_ZONE_AREA = .25;

const normalize = (value: string | number) => String(value).normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[’']/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const wordTokens = (value: string) => normalize(value).match(/[a-z0-9]+/g) ?? [];

const expectedTypes: Record<string, TakeoffFact['type'][]> = {
  document: ['document_type', 'plan_number'],
  scale: ['scale'],
  level: ['level'],
  room: ['room'],
  dimension: ['dimension', 'height', 'opening', 'surface', 'project_surface'],
  material: ['material'],
  element: ['element'],
  annotation: ['altitude', 'angle'],
};
const crossCategoryKinds = new Set(['room', 'level', 'dimension', 'annotation']);

function numbers(value: string) {
  return Array.from(value.matchAll(/[+-]?\d+(?:[.,]\d+)?/g), match => Number(match[0].replace(',', '.')))
    .filter(Number.isFinite);
}

function hasValue(segment: string, fact: TakeoffFact) {
  const text = normalize(segment);
  const value = normalize(fact.value);
  if (typeof fact.value === 'number') {
    const expectedValue = fact.value;
    if (!numbers(text).some(candidate => Math.abs(candidate - expectedValue) <= 1e-6)) return false;
    if (fact.type === 'altitude') return /\b(?:ngf|altitude|altimetrie|tn|tf)\b/u.test(text);
    if (fact.type === 'angle') return fact.unit === '%' ? text.includes('%') : /(?:°|deg)/u.test(text);
    if (fact.unit === 'm²') return /m\s*(?:2|²)/u.test(text);
    if (fact.unit === 'm³') return /m\s*(?:3|³)/u.test(text);
    if (fact.unit === 'm') return /\bm\b/u.test(text);
    return true;
  }
  if (fact.type === 'scale') {
    const compact = text.replace(/[^0-9:/]/g, '');
    const expected = value.replace(/\//g, ':').replace(/[^0-9:]/g, '');
    return compact.replace('/', ':').includes(expected);
  }
  const expected = wordTokens(value);
  const actual = new Set(wordTokens(text));
  return expected.length > 0 && expected.every(token => actual.has(token));
}

function candidateScore(segment: string, kind: string, fact: TakeoffFact) {
  const normalizedKind = normalize(kind);
  const allowedTypes = expectedTypes[normalizedKind];
  if (!allowedTypes || (!allowedTypes.includes(fact.type) && !crossCategoryKinds.has(normalizedKind))) return -1;
  if (!hasValue(segment, fact)) return -1;
  let score = allowedTypes.includes(fact.type) ? 4 : 1;
  const labelTokens = wordTokens(fact.label).filter(token => token.length > 2 && !['dimension', 'hauteur', 'piece', 'niveau'].includes(token));
  const segmentTokens = new Set(wordTokens(segment));
  score += labelTokens.filter(token => segmentTokens.has(token)).length;
  return score;
}

function uniqueCandidate(segment: string, kind: string, facts: TakeoffFact[]) {
  const candidates = facts.map(fact => ({ fact, score: candidateScore(segment, kind, fact) }))
    .filter(candidate => candidate.score >= 0)
    .toSorted((left, right) => right.score - left.score || left.fact.id.localeCompare(right.fact.id));
  if (!candidates.length || (candidates[1] && candidates[1].score === candidates[0].score)) return undefined;
  return candidates[0].fact;
}

function zoneStatus(zone: number[], fact?: TakeoffFact): HybridFactProposal['zoneStatus'] {
  if (zone.length !== 4 || zone.some(value => !Number.isFinite(value))) return 'invalid';
  const [x1, y1, x2, y2] = zone;
  if (x1 < 0 || y1 < 0 || x2 > 1 || y2 > 1 || x2 <= x1 || y2 <= y1
    || (x2 - x1) * (y2 - y1) > MAX_RECORDED_ZONE_AREA) return 'invalid';
  const bounds = fact?.source.bounds;
  if (!bounds) return 'mismatched';
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  return x >= x1 && x <= x2 && y >= y1 && y <= y2 ? 'consistent' : 'mismatched';
}

function needsLevel(fact: TakeoffFact, kind: string) {
  return ['room', 'height', 'opening'].includes(fact.type)
    || (fact.type === 'dimension' && ['Plan de niveau', 'Coupe'].includes(kind));
}

function factIsContradictory(page: DossierPage, fact: TakeoffFact) {
  return fact.status === 'blocked' || page.analysis.contradictions.some(item => item.factIds.includes(fact.id));
}

export function reconcileHybridReview(page: DossierPage, review: HybridRecordedReview): HybridFactProposal[] {
  if (review.status && review.status !== 'completed') return [];
  const identity = classifySheet(page);
  const usedFacts = new Set<string>();
  const proposals: HybridFactProposal[] = [];

  review.observations.forEach((observation, observationIndex) => {
    const segments = observation.text.split(/\s*(?:;|\r?\n)\s*/u).map(segment => segment.trim()).filter(Boolean);
    const seenInObservation = new Set<string>();
    segments.forEach((segment, segmentIndex) => {
      const localFact = uniqueCandidate(segment, observation.kind, page.analysis.facts);
      if (localFact && seenInObservation.has(localFact.id)) return;
      if (localFact) seenInObservation.add(localFact.id);
      const zone = zoneStatus(observation.zone, localFact);
      const categoryMismatch = localFact
        ? !(expectedTypes[normalize(observation.kind)] ?? []).includes(localFact.type)
        : false;
      let status: HybridProposalStatus;
      if (!localFact) status = 'unmatched';
      else if (!identity.building || (needsLevel(localFact, identity.kind) && !identity.level)) status = 'blocked_identity';
      else if (factIsContradictory(page, localFact)) status = 'contradictory';
      else if (usedFacts.has(localFact.id)) status = 'duplicate';
      else status = zone === 'consistent' ? 'corroborated' : 'relocated';
      if (localFact) usedFacts.add(localFact.id);
      const suffix = localFact?.id ?? `unmatched-${observationIndex}-${segmentIndex}`;
      proposals.push({
        id: `hybrid:${page.key}:${observationIndex}:${segmentIndex}:${suffix}`,
        ouvrageId: `${page.key}:${suffix}`,
        pageKey: page.key,
        observationIndex,
        segmentIndex,
        observationKind: observation.kind,
        observationText: segment,
        model: review.model,
        status,
        zoneStatus: zone,
        categoryMismatch,
        requiresHumanReview: true,
        building: identity.building,
        level: identity.level,
        localFactId: localFact?.id,
        localFactType: localFact?.type,
        source: localFact?.source,
      });
    });
  });
  return proposals;
}
