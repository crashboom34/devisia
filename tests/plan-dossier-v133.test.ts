import { describe, expect, it } from 'vitest';
import {
  reconcilePlanDossier,
  type DossierDocument,
  type DossierPage,
} from '@/lib/plans-metres/dossier';
import {
  createPersistentDossierPageRecord,
  dossierPersistenceScope,
} from '@/lib/plans-metres/dossier-cache';
import type { TakeoffAnalysis, TakeoffFact, TakeoffMeasurement, TakeoffSource } from '@/lib/plans-metres/takeoff';

const source = (versionId: string, page: number): TakeoffSource => ({
  documentId: versionId,
  documentVersionId: versionId,
  page,
  normalizedPoints: [],
});

function fact(versionId: string, page: number, overrides: Partial<TakeoffFact>): TakeoffFact {
  return {
    id: `${versionId}-${page}-${overrides.type}-${overrides.label}`,
    type: 'level',
    label: 'Niveau',
    value: 'RDC',
    confidence: 1,
    status: 'proposed',
    source: source(versionId, page),
    hypotheses: [],
    ...overrides,
  };
}

function document(versionId: string): DossierDocument {
  return {
    id: versionId,
    versionId,
    version: 1,
    name: `${versionId}.pdf`,
    file: new File([], `${versionId}.pdf`, { type: 'application/pdf' }),
    sizeBytes: 1,
    pageCount: 1,
    previewUrl: `blob:${versionId}`,
  };
}

function page(versionId: string, facts: TakeoffFact[], measurements: TakeoffMeasurement[] = []): DossierPage {
  const analysis: TakeoffAnalysis = { facts, measurements, missingData: [], contradictions: [] };
  return {
    key: `${versionId}:1`,
    document: document(versionId),
    page: 1,
    pageSize: { width: 100, height: 100, unit: 'pt' },
    analysis,
    needsOcr: false,
    identity: { building: 'Villa 1', level: 'RDC', variant: '', kind: versionId.startsWith('coupe') ? 'Coupe' : 'Plan de niveau' },
  };
}

function floor(versionId = 'plan'): TakeoffMeasurement {
  return {
    id: `${versionId}-bureau-floor`,
    lot: 'Revêtements de sol',
    label: 'Sol · Bureau',
    kind: 'area',
    quantity: 18,
    unit: 'm²',
    method: 'vector_geometry',
    confidence: .95,
    status: 'proposed',
    source: source(versionId, 1),
    assumptions: [],
  };
}

function level(versionId: string) {
  return fact(versionId, 1, { type: 'level', label: 'Niveau', value: 'RDC' });
}

function height(versionId: string, value: number) {
  return fact(versionId, 1, { type: 'dimension', label: 'HSP Bureau', value, unit: 'm' });
}

describe('dossier V1.3.3', () => {
  it('propose un volume déterministe avec les deux provenances conservées', () => {
    const plan = page('plan', [level('plan')], [floor()]);
    const coupeA = page('coupe-a', [level('coupe-a'), height('coupe-a', 2.35)]);
    const coupeB = page('coupe-b', [level('coupe-b'), height('coupe-b', 2.3509)]);

    const result = reconcilePlanDossier([plan, coupeB, coupeA]);

    expect(result.heightSuggestions).toHaveLength(1);
    expect(result.heightSuggestions[0]).toMatchObject({
      room: 'Bureau',
      level: 'rdc',
      heightMeters: 2.35,
      projectedVolumeM3: 42.3,
      affectedMeasurementIds: ['plan-bureau-floor'],
    });
    expect(result.heightSuggestions[0].areaSource).toMatchObject({
      page: { key: 'plan:1' },
      measurement: { id: 'plan-bureau-floor' },
    });
    expect(result.heightSuggestions[0].heightSources.map(({ page: item, fact: itemFact }) => [item.key, itemFact.value]))
      .toEqual([['coupe-a:1', 2.35], ['coupe-b:1', 2.3509]]);
    expect(result.blockedMeasurementIds.size).toBe(0);
    expect(result.blockedPages.size).toBe(0);
  });

  it('bloque seulement la mesure touchée quand les hauteurs interdocuments divergent', () => {
    const ownVolume: TakeoffMeasurement = { ...floor(), id: 'existing-volume', label: 'Volume intérieur · Bureau', kind: 'volume', unit: 'm³' };
    const plan = page('plan', [level('plan')], [floor(), ownVolume]);
    const coupeA = page('coupe-a', [level('coupe-a'), height('coupe-a', 2.35)]);
    const coupeB = page('coupe-b', [level('coupe-b'), height('coupe-b', 2.5)]);

    const result = reconcilePlanDossier([plan, coupeA, coupeB]);

    expect(result.heightSuggestions).toEqual([]);
    expect(Array.from(result.blockedMeasurementIds)).toEqual(['existing-volume']);
    expect(result.blockedPages.size).toBe(0);
    expect(result.issues).toEqual([expect.objectContaining({
      affectedMeasurementIds: ['existing-volume'],
      facts: [expect.objectContaining({ value: 2.35 }), expect.objectContaining({ value: 2.5 })],
    })]);
  });

  it('ne persiste que l’extraction terminée après consentement et scope explicites', () => {
    const plan = page('plan', [level('plan')], [floor()]);
    const persistence = { scope: 'demo:fixture-v133', consent: 'synthetic-fixture' as const, allowedVersionIds: ['plan'] };
    const scope = dossierPersistenceScope(persistence);
    expect(scope).toBe('v139-1:synthetic-fixture:demo:fixture-v133');
    expect(dossierPersistenceScope({ scope: 'court', consent: 'owner-private-opt-in' })).toBeUndefined();
    expect(dossierPersistenceScope({
      scope: 'demo:fixture-v133', consent: 'synthetic-fixture', allowedVersionIds: [],
    })).toBeUndefined();
    expect(dossierPersistenceScope()).toBeUndefined();

    const record = createPersistentDossierPageRecord(scope!, plan, 1_000);
    expect(record).toMatchObject({ versionId: 'plan', pageKey: 'plan:1', savedAt: 1_000 });
    expect(record.expiresAt).toBeGreaterThan(record.savedAt);
    expect(JSON.stringify(record)).not.toContain('blob:plan');
    expect(record).not.toHaveProperty('document');
    expect(record).not.toHaveProperty('file');
  });
});
