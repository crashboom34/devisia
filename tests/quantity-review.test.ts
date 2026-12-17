import { describe, expect, it } from 'vitest';
import { compareQuantityReference, quantityReviewRows } from '@/lib/plans-metres/quantity-review';
import { reconcilePlanDossier, type DossierPage } from '@/lib/plans-metres/dossier';
import type { TakeoffMethod } from '@/lib/plans-metres/takeoff';

function page(kind: string, versionId: string, measurement?: {
  lot: string; label: string; quantity: number; unit: 'm' | 'm²' | 'm³' | 'u'; method: TakeoffMethod;
}): DossierPage {
  const source = { documentId: versionId, documentVersionId: versionId, page: 1,
    normalizedPoints: [{ x: .1, y: .2 }], bounds: { x: .1, y: .2, width: .3, height: .2 } };
  return {
    key: `${versionId}:1`, page: 1, needsOcr: false, pageSize: { width: 800, height: 600, unit: 'pt' },
    document: { id: kind, versionId, version: Number(versionId.slice(1)), name: `Villa 2 ${kind}.pdf`, sizeBytes: 120, pageCount: 1, file: {} as File },
    identity: { building: 'Villa 2', level: kind === 'RDC' || kind === 'Coupe' ? 'RDC' : '', variant: '', kind },
    analysis: {
      facts: [], contradictions: [], missingData: measurement ? [] : [{ code: 'quantity', message: 'Quantité absente.', requiredFor: ['devis'] }],
      measurements: measurement ? [{ id: `m-${versionId}`, kind: measurement.unit === 'm²' ? 'area' : 'length',
        status: 'proposed', confidence: .9, assumptions: [], source, ...measurement }] : [],
    },
  };
}

describe('revue indépendante des quantités par source', () => {
  it('sépare masse, RDC, toiture et coupe avec une provenance explicite', () => {
    const pages = [
      page('Plan de masse', 'v1', { lot: 'Terrassement et VRD', label: 'Emprise', quantity: 120, unit: 'm²', method: 'vector_geometry' }),
      page('RDC', 'v2', { lot: 'Revêtements', label: 'Sol · Séjour', quantity: 32, unit: 'm²', method: 'explicit_dimension' }),
      page('Toiture', 'v3', { lot: 'Couverture et étanchéité', label: 'Rampants', quantity: 85, unit: 'm²', method: 'manual_required' }),
      page('Coupe', 'v4'),
    ];
    const rows = quantityReviewRows(pages, reconcilePlanDossier(pages));
    expect(rows.map(row => row.evidence)).toEqual(['géométrie', 'cote', 'hypothèse', 'manquant']);
    expect(rows.map(row => row.documentVersionId)).toEqual(['v1', 'v2', 'v3', 'v4']);
    expect(new Set(rows.map(row => row.key)).size).toBe(4);
    expect(rows.every(row => row.validation === 'À vérifier')).toBe(true);
    expect(rows[0].source).toMatchObject({ page: 1, bounds: { x: .1, y: .2, width: .3, height: .2 } });
  });

  it('calcule un écart seulement avec une unité identique et une référence positive', () => {
    expect(compareQuantityReference(32, 'm²', { quantity: 31.5, unit: 'm²', source: 'Relevé laser · 17/12' })).toEqual({
      referenceQuantity: 31.5, referenceUnit: 'm²', referenceSource: 'Relevé laser · 17/12', delta: .5, deltaPercent: 1.587,
    });
    expect(compareQuantityReference(32, 'm²', { quantity: 31.5, unit: 'm', source: 'Relevé' })).toBeUndefined();
    expect(compareQuantityReference(32, 'm²', { quantity: 0, unit: 'm²', source: 'Relevé' })).toBeUndefined();
    expect(compareQuantityReference(32, 'm²', { quantity: 31.5, unit: 'm²', source: ' ' })).toBeUndefined();
  });

  it('ne contamine ni une autre version ni une ligne homonyme', () => {
    const a = page('RDC', 'v1', { lot: 'Revêtements', label: 'Sol · Séjour', quantity: 30, unit: 'm²', method: 'vector_geometry' });
    const b = page('RDC', 'v2', { lot: 'Revêtements', label: 'Sol · Séjour', quantity: 31, unit: 'm²', method: 'vector_geometry' });
    const rows = quantityReviewRows([a, b], reconcilePlanDossier([a, b]));
    expect(rows).toHaveLength(2);
    expect(rows[0].key).not.toBe(rows[1].key);
    expect(rows[0].validation).toBe('Contradictoire');
    expect(rows[1].validation).toBe('Contradictoire');
  });
});
