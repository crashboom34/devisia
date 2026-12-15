import { describe, expect, it } from 'vitest';
import { buildPlanVolumeScene, type PlanVolumeRoomInput } from '@/lib/plans-metres/volume-model';
import { PLAN_VOLUME_LEVEL_WORK, projectPageVolumeScene } from '@/lib/plans-metres/knowledge-workflow';
import type { KnowledgeFact } from '@/lib/plans-metres/project-knowledge';
import type { PlanMeasurement } from '@/lib/plans-metres/types';

const room = (overrides: Partial<PlanVolumeRoomInput> = {}): PlanVolumeRoomInput => ({
  id: 'atelier-rdc', measurementId: 'surface-atelier', volumeMeasurementId: 'volume-atelier',
  label: 'Atelier', level: 'RDC', levelElevationMeters: 0, heightMeters: 2.5,
  areaSquareMeters: 12, volumeCubicMeters: 30,
  footprintMeters: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }],
  sourceLabel: 'Plan RDC · page 1 · contour validé', ...overrides,
});

describe('modèle volumique des plans', () => {
  it('réutilise une planche de chantier avec niveau explicite, sans aligner les autres pages ni extrapoler la hauteur', () => {
    const scope = { versionId: 'plan-a-v2', page: 6, sourceLabel: 'Plan du sous-sol · v2 · p. 6' };
    const source: PlanMeasurement['source'] = {
      page: 6, pageSize: { width: 10, height: 10, unit: 'pt' },
      normalizedPoints: [{ x: 0, y: 0 }, { x: .4, y: 0 }, { x: .4, y: .3 }, { x: 0, y: .3 }],
      scale: { referencePoints: [{ x: 0, y: 0 }, { x: .4, y: 0 }], drawingUnits: 4, realUnits: 4, unit: 'm' },
    };
    const area: PlanMeasurement = {
      id: 'm1', documentVersionId: scope.versionId, pageNumber: scope.page,
      kind: 'area', label: 'Sol · Atelier', unit: 'm²', quantity: 12, method: 'geometric',
      status: 'validated', source, assumptions: [], createdAt: '', updatedAt: '', validatedAt: null,
    };
    const volume: PlanMeasurement = {
      ...area, id: 'm2', kind: 'volume', label: 'Volume intérieur · Atelier', unit: 'm³',
      quantity: 30, source: { ...source, heightMeters: 2.5 },
    };
    const datum = {
      id: 'repere', kind: 'annotation', work: PLAN_VOLUME_LEVEL_WORK, method: 'artisan', status: 'validated',
      source_available: true, source_version_id: scope.versionId, source_page: scope.page, level: 'Sous-sol', value: '-1.5',
    } as KnowledgeFact;
    expect(projectPageVolumeScene([area, volume], scope, []).rooms).toEqual([]);
    expect(projectPageVolumeScene([area, { ...volume, pageNumber: 7 }], scope, [datum]).rooms).toEqual([]);
    expect(projectPageVolumeScene([area, { ...volume, status: 'rejected' }], scope, [datum]).rooms).toEqual([]);
    expect(projectPageVolumeScene([area, volume], scope, [datum, { ...datum, id: 'repere-2', value: '-1.8' }]).rooms).toEqual([]);
    const scene = projectPageVolumeScene([area, volume], scope, [datum]);
    expect(scene.rooms).toMatchObject([{ level: 'Sous-sol', levelElevationMeters: -1.5, calculatedVolumeCubicMeters: 30 }]);
  });

  it('conserve le repère partagé et calcule les surfaces et volumes depuis les seules valeurs validées', () => {
    const scene = buildPlanVolumeScene([
      room(),
      room({ id: 'bureau-r1', measurementId: 'surface-bureau', volumeMeasurementId: undefined, label: 'Bureau', level: 'R+1',
        levelElevationMeters: 3, heightMeters: 2.4, areaSquareMeters: 6, volumeCubicMeters: undefined,
        footprintMeters: [{ x: 4, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 3 }, { x: 4, y: 3 }] }),
    ]);
    expect(scene.rejected).toEqual([]);
    expect(scene.bounds).toEqual({ minX: 0, minY: 0, maxX: 6, maxY: 3 });
    expect(scene.levels).toEqual([{ id: 'RDC', elevationMeters: 0 }, { id: 'R+1', elevationMeters: 3 }]);
    expect(scene.rooms.map(({ calculatedAreaSquareMeters, calculatedVolumeCubicMeters }) =>
      [calculatedAreaSquareMeters, calculatedVolumeCubicMeters])).toEqual([[12, 30], [6, 14.4]]);
  });

  it('n’affiche pas les géométries inconnues, auto-intersectées ou incompatibles avec les quantités', () => {
    const scene = buildPlanVolumeScene([
      room({ id: 'sans-contour', measurementId: 'm1', footprintMeters: [] }),
      room({ id: 'croise', measurementId: 'm2', footprintMeters: [{ x: 0, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }, { x: 4, y: 0 }] }),
      room({ id: 'surface-fausse', measurementId: 'm3', areaSquareMeters: 11 }),
      room({ id: 'volume-faux', measurementId: 'm4', volumeCubicMeters: 31 }),
    ]);
    expect(scene.rooms).toEqual([]);
    expect(scene.rejected.map(({ reason }) => reason)).toEqual([
      'invalid_geometry', 'invalid_geometry', 'area_mismatch', 'volume_mismatch',
    ]);
  });

  it('refuse les doublons de mesure et les altitudes contradictoires pour un même niveau', () => {
    const scene = buildPlanVolumeScene([
      room(),
      room({ id: 'doublon-mesure', label: 'Local', footprintMeters: [{ x: 10, y: 0 }, { x: 14, y: 0 }, { x: 14, y: 3 }, { x: 10, y: 3 }] }),
      room({ id: 'altitude', measurementId: 'surface-local', label: 'Local 2', levelElevationMeters: .5,
        footprintMeters: [{ x: 20, y: 0 }, { x: 24, y: 0 }, { x: 24, y: 3 }, { x: 20, y: 3 }] }),
    ]);
    expect(scene.rooms).toHaveLength(1);
    expect(scene.rejected.map(({ reason }) => reason)).toEqual(['duplicate_measurement', 'level_elevation_mismatch']);
  });
});
