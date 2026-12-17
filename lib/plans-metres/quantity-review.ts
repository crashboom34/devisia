import type { DossierPage, DossierReconciliation } from './dossier';
import { classifySheet } from './sheet-review';

export type QuantityEvidence = 'géométrie' | 'cote' | 'hypothèse' | 'manquant';
export type QuantityReviewValidation = 'À vérifier' | 'Contradictoire';

export interface QuantityReviewRow {
  key: string;
  building: string;
  level: string;
  lot: string;
  documentName: string;
  documentVersion: number;
  documentVersionId: string;
  pageKey: string;
  page: number;
  label: string;
  quantity?: number;
  unit?: string;
  evidence: QuantityEvidence;
  validation: QuantityReviewValidation;
  source?: {
    measurementId: string;
    page: number;
    bounds?: { x: number; y: number; width: number; height: number };
    excerpt?: string;
  };
  missingReason?: string;
}

export interface IndependentQuantityReference {
  quantity: number;
  unit: string;
  source: string;
}

export interface QuantityReferenceComparison {
  referenceQuantity: number;
  referenceUnit: string;
  referenceSource: string;
  delta: number;
  deltaPercent: number;
}

const rounded = (value: number) => Number(value.toFixed(3));

export function compareQuantityReference(
  measuredQuantity: number,
  measuredUnit: string,
  reference: IndependentQuantityReference,
): QuantityReferenceComparison | undefined {
  if (!Number.isFinite(measuredQuantity) || measuredQuantity < 0 ||
      !Number.isFinite(reference.quantity) || reference.quantity <= 0 ||
      measuredUnit !== reference.unit) return undefined;
  const referenceSource = reference.source.trim().slice(0, 160);
  if (!referenceSource) return undefined;
  const delta = measuredQuantity - reference.quantity;
  return {
    referenceQuantity: reference.quantity,
    referenceUnit: reference.unit,
    referenceSource,
    delta: rounded(delta),
    deltaPercent: rounded(delta / reference.quantity * 100),
  };
}

function evidence(method: 'explicit_dimension' | 'vector_geometry' | 'derived' | 'manual_required'): QuantityEvidence {
  if (method === 'vector_geometry') return 'géométrie';
  if (method === 'explicit_dimension') return 'cote';
  return 'hypothèse';
}

export function quantityReviewRows(
  pages: DossierPage[],
  review: DossierReconciliation,
): QuantityReviewRow[] {
  return pages.flatMap((page): QuantityReviewRow[] => {
    const identity = classifySheet(page);
    const base = {
      building: identity.building,
      level: identity.level,
      documentName: page.document.name,
      documentVersion: page.document.version,
      documentVersionId: page.document.versionId,
      pageKey: page.key,
      page: page.page,
    };
    if (!page.analysis.measurements.length) {
      return [{
        ...base,
        key: `${page.key}:missing`,
        lot: 'À déterminer',
        label: 'Quantité manquante',
        evidence: 'manquant',
        validation: 'À vérifier',
        missingReason: page.analysis.missingData.map(item => item.message).join(' ') || 'Aucune quantité localisée sur cette planche.',
      }];
    }
    return page.analysis.measurements.map(measurement => ({
      ...base,
      key: `${page.key}:${measurement.id}`,
      lot: measurement.lot,
      label: measurement.label,
      quantity: measurement.quantity,
      unit: measurement.unit,
      evidence: evidence(measurement.method),
      validation: review.blockedPages.has(page.key) || review.blockedMeasurementIds.has(measurement.id)
        ? 'Contradictoire' : 'À vérifier',
      source: {
        measurementId: measurement.id,
        page: measurement.source.page,
        bounds: measurement.source.bounds,
        excerpt: measurement.source.excerpt,
      },
    }));
  });
}
