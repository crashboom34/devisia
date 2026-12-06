import { describe, expect, it } from 'vitest';
import { buildPlanVolumeScene, type PlanVolumeRoomInput } from '@/lib/plans-metres/volume-model';

const room = (overrides: Partial<PlanVolumeRoomInput> = {}): PlanVolumeRoomInput => ({
  id: 'atelier-rdc', measurementId: 'surface-atelier', volumeMeasurementId: 'volume-atelier',
  label: 'Atelier', level: 'RDC', levelElevationMeters: 0, heightMeters: 2.5,
  areaSquareMeters: 12, volumeCubicMeters: 30,
  footprintMeters: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }],
  sourceLabel: 'Plan RDC · page 1 · contour validé', ...overrides,
});

describe('modèle volumique des plans', () => {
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
