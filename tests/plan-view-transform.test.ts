import { describe, expect, it } from 'vitest';
import { calculateLength, type PageCalibration } from '@/lib/plans-metres/geometry';
import {
  DEFAULT_PLAN_VIEW,
  displayPointToSource,
  panPlanView,
  rotatePlanView,
  sourcePointToDisplay,
  suggestPlanRotation,
  zoomPlanView,
  type PlanRotation,
} from '@/lib/plans-metres/view-transform';

describe('transformations visuelles du lecteur de plans', () => {
  it.each<PlanRotation>([0, 90, 180, 270])('conserve les coordonnées source après un aller-retour à %i°', (rotation) => {
    const source = { x: 0.18, y: 0.73 };
    const display = sourcePointToDisplay(source, rotation);
    const restored = displayPointToSource(display, rotation);
    expect(restored.x).toBeCloseTo(source.x, 12);
    expect(restored.y).toBeCloseTo(source.y, 12);
    expect(source).toEqual({ x: 0.18, y: 0.73 });
  });

  it('revient à la même orientation après quatre rotations et borne le zoom', () => {
    const rotated = [1, 2, 3, 4].reduce((view) => rotatePlanView(view, 1), DEFAULT_PLAN_VIEW);
    expect(rotated.rotation).toBe(0);
    expect(zoomPlanView(DEFAULT_PLAN_VIEW, 100).zoom).toBe(4);
    expect(zoomPlanView(DEFAULT_PLAN_VIEW, 0.001).zoom).toBe(0.5);
    expect(panPlanView(DEFAULT_PLAN_VIEW, 24, -12)).toMatchObject({ panX: 24, panY: -12 });
  });

  it('propose une rotation uniquement lorsqu’elle améliore nettement l’occupation de l’écran', () => {
    expect(suggestPlanRotation({ width: 600, height: 900 }, { width: 1200, height: 700 })).toBe(90);
    expect(suggestPlanRotation({ width: 1200, height: 700 }, { width: 1200, height: 700 })).toBeUndefined();
  });

  it('ne modifie ni la calibration ni le métré lors de rotations, zooms et déplacements', () => {
    const points = [{ x: 0.1, y: 0.25 }, { x: 0.6, y: 0.25 }];
    const calibration: PageCalibration = {
      page: 1,
      pageSize: { width: 1000, height: 500 },
      points: [{ x: 0.1, y: 0.1 }, { x: 0.6, y: 0.1 }],
      knownDistance: 5,
      unit: 'm',
    };
    const baseline = calculateLength(points, calibration);
    const view = panPlanView(zoomPlanView(rotatePlanView(DEFAULT_PLAN_VIEW, 1), 2), 80, -45);
    const displayed = points.map((point) => sourcePointToDisplay(point, view.rotation));
    const restored = displayed.map((point) => displayPointToSource(point, view.rotation));

    expect(calculateLength(restored, calibration)).toBeCloseTo(baseline, 10);
    expect(points).toEqual([{ x: 0.1, y: 0.25 }, { x: 0.6, y: 0.25 }]);
    expect(calibration).toEqual({
      page: 1,
      pageSize: { width: 1000, height: 500 },
      points: [{ x: 0.1, y: 0.1 }, { x: 0.6, y: 0.1 }],
      knownDistance: 5,
      unit: 'm',
    });
  });
});
