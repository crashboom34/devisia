import { type DossierHeightSuggestion } from './dossier';
import type { KnowledgeDraft, KnowledgeFact } from './project-knowledge';
import type { TakeoffMeasurement } from './takeoff';
import type { PlanMeasurement } from './types';
import { buildPlanVolumeScene } from './volume-model';

export const SYNTHETIC_KNOWLEDGE_DOCUMENT = '26ff4316-a542-4b79-8171-69caa5cd8fd9';
export const SYNTHETIC_KNOWLEDGE_VERSION = '92ad335f-7747-48ef-904f-e8a9b1145a77';
export const SYNTHETIC_KNOWLEDGE_SHA = '3408237e7b2dd98971be1b4524d8fac78eb869d0b0d03970b96a1fcbbb5b1156';

export function heightKnowledge(suggestion: DossierHeightSuggestion): KnowledgeDraft {
  const { page, fact } = suggestion.heightSources[0];
  return {
    kind: 'ceiling_height', label: 'Hauteur sous plafond · ' + suggestion.room,
    value: suggestion.heightMeters, unit: 'm', level: suggestion.level, room: suggestion.room,
    status: 'validated', method: 'documented', sourceVersionId: page.document.versionId,
    sourcePage: page.page, sourceZone: fact.source.normalizedPoints.slice(0, 8),
  };
}

export function volumeFromKnowledge(suggestion: DossierHeightSuggestion, fact: KnowledgeFact): TakeoffMeasurement {
  const area = suggestion.areaSource.measurement;
  const height = Number(fact.value);
  const quantity = (area.exactQuantity ?? area.quantity) * height;
  return {
    ...area, id: suggestion.id + '-' + fact.id, label: 'Volume intérieur · ' + suggestion.room,
    lot: 'Données géométriques', kind: 'volume', method: 'derived', unit: 'm³',
    heightMeters: height, quantity: Math.round(quantity * 1000) / 1000, exactQuantity: quantity,
    gross: undefined, deductions: undefined, net: undefined,
    assumptions: ['Surface vectorielle et hauteur validée issues de deux pages distinctes.'],
  };
}

// These two survey sheets explicitly share the same scale, page frame and origin.
// The elevations below come from the captions of the checksum-identified fixture.
const referenceLevels: Record<number, { name: string; elevation: number }> = {
  1: { name: 'RDC', elevation: 0 },
  4: { name: 'R+1', elevation: 3.1 },
};

export function syntheticVolumeScene(measurements: PlanMeasurement[], verifiedFixture: boolean) {
  if (!verifiedFixture) return buildPlanVolumeScene([]);
  const validated = measurements.filter((row) => row.documentVersionId === SYNTHETIC_KNOWLEDGE_VERSION
    && row.status === 'validated' && row.method === 'geometric');
  return buildPlanVolumeScene(validated.flatMap((area) => {
    const level = referenceLevels[area.pageNumber];
    const scale = area.source.scale;
    if (!level || !scale || area.kind !== 'area' || !area.label.startsWith('Sol · ')) return [];
    const label = area.label.slice('Sol · '.length);
    const volume = validated.find((row) => row.kind === 'volume' && row.pageNumber === area.pageNumber
      && row.label === 'Volume intérieur · ' + label && !!row.source.heightMeters
      && JSON.stringify(row.source.normalizedPoints) === JSON.stringify(area.source.normalizedPoints)
      && JSON.stringify(row.source.scale) === JSON.stringify(scale));
    if (!volume?.source.heightMeters) return [];
    const factor = scale.unit === 'mm' ? .001 : scale.unit === 'cm' ? .01 : 1;
    const ratio = scale.realUnits * factor / scale.drawingUnits;
    return [{
      id: area.id, measurementId: area.id, volumeMeasurementId: volume.id,
      label, level: level.name, levelElevationMeters: level.elevation, heightMeters: volume.source.heightMeters,
      areaSquareMeters: area.quantity, volumeCubicMeters: volume.quantity,
      footprintMeters: area.source.normalizedPoints.map((point) => ({
        x: point.x * area.source.pageSize.width * ratio,
        y: point.y * area.source.pageSize.height * ratio,
      })),
      sourceLabel: 'Chantier témoin · p. ' + area.pageNumber,
    }];
  }));
}
