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
  | 'pending_review'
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

type NumericReading = { value: number; unit: 'm' | 'm²' | 'm³' | '%' | '°' };

function numericReadings(value: string): NumericReading[] {
  const readings: NumericReading[] = [];
  const pattern = /([+-]?\d+(?:[.,]\d+)?)\s*(mm|cm|m|%|°|deg(?:re)?s?)([²³23])?(?![a-z0-9])/giu;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(normalize(value))) !== null) {
    const rawValue = Number(match[1].replace(',', '.'));
    const rawUnit = match[2].toLowerCase();
    if (!Number.isFinite(rawValue)) continue;
    if (rawUnit === '%') {
      readings.push({ value: rawValue, unit: '%' });
      continue;
    }
    if (rawUnit === '°' || rawUnit.startsWith('deg')) {
      readings.push({ value: rawValue, unit: '°' });
      continue;
    }
    const factor = rawUnit === 'mm' ? .001 : rawUnit === 'cm' ? .01 : 1;
    const exponent = match[3] === '²' || match[3] === '2' ? 2 : match[3] === '³' || match[3] === '3' ? 3 : 1;
    readings.push({
      value: rawValue * factor ** exponent,
      unit: exponent === 2 ? 'm²' : exponent === 3 ? 'm³' : 'm',
    });
  }
  return readings;
}

function altitudeValues(value: string) {
  const text = normalize(value);
  const marker = '(?:ngf|altitude|altimetrie|tn|tf)';
  const number = '([+-]?\\d+(?:[.,]\\d+)?)';
  const unit = '(?:\\s*(mm|cm|m)(?![a-z]))?';
  const pattern = new RegExp(`(?:${marker})\\s*:?\\s*${number}${unit}|${number}${unit}\\s*(?:${marker})`, 'gu');
  const values: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const rawValue = Number((match[1] ?? match[3]).replace(',', '.'));
    const rawUnit = match[2] ?? match[4];
    if (!Number.isFinite(rawValue)) continue;
    values.push(rawValue * (rawUnit === 'mm' ? .001 : rawUnit === 'cm' ? .01 : 1));
  }
  return values;
}

function matchingReading(text: string, value: number, unit: string) {
  const normalizedUnit = unit === 'm2' ? 'm²' : unit === 'm3' ? 'm³' : unit;
  return numericReadings(text).some(reading => reading.unit === normalizedUnit && Math.abs(reading.value - value) <= 1e-6);
}

function matchingScale(text: string, value: string) {
  const expected = normalize(value).match(/^1\s*[:/]\s*(\d{1,5})$/u)?.[1];
  if (!expected) return false;
  return Array.from(normalize(text).matchAll(/\b1\s*[:/]\s*(\d{1,5})(?![\d.,])/gu))
    .some(match => match[1] === expected);
}

function hasValue(segment: string, fact: TakeoffFact) {
  const text = normalize(segment);
  const value = normalize(fact.value);
  if (typeof fact.value === 'number') {
    const expectedValue = fact.value;
    const altitudes = altitudeValues(text);
    if (fact.type === 'altitude') return altitudes.some(candidate => Math.abs(candidate - expectedValue) <= 1e-6);
    if (altitudes.length) return false;
    if (fact.unit) return matchingReading(text, expectedValue, fact.unit);
    return numbers(text).some(candidate => Math.abs(candidate - expectedValue) <= 1e-6);
  }
  if (fact.type === 'scale') return matchingScale(text, value);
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
  return page.analysis.contradictions.some(item => item.factIds.includes(fact.id));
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
      else if (localFact.status === 'blocked') status = 'pending_review';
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
