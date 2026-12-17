import { describe, expect, it } from 'vitest';
import { compareRoomRectangle } from '@/lib/plans-metres/rectangle-review';
import type { PageCalibration } from '@/lib/plans-metres/geometry';

const calibration: PageCalibration = {
  page: 1, unit: 'm', points: [{ x: 0, y: 0 }, { x: .5, y: 0 }], knownDistance: 5,
  pageSize: { width: 1000, height: 600 },
};
const points = [{x: .6, y: .75}, {x: .2, y: .25}];

describe('rectangle sur une page calibrée', () => {
  it('rapproche le contour et des cotes distinctes sans inventer de relevé', () => {
    const row = compareRoomRectangle(points, 1, calibration, '400', '300', 'cm');
    expect(row?.area).toBeCloseTo(12);
    expect(row?.fromDimensions).toBe(12);
    expect(row?.delta).toBeCloseTo(0);
    expect(row?.outline).toHaveLength(4);
    expect(compareRoomRectangle([...points].reverse(), 1, calibration, '3,9', '3', 'm')?.delta).toBeCloseTo(.3);
  });
  it('ne reprend ni une autre page ni une zone dégénérée', () => {
    for (const p of [[], [points[0]], [points[0], points[0]], [{x:-1,y:0},points[1]]]) {
      expect(compareRoomRectangle(p, 1, calibration, '4', '3', 'm')).toBeUndefined();
    }
    expect(compareRoomRectangle(points, 2, calibration, '4', '3', 'm')).toBeUndefined();
    expect(compareRoomRectangle(points, 1, undefined, '4', '3', 'm')).toBeUndefined();
  });
  it('ne transforme pas une cote incomplète ou une altitude en longueur', () => {
    for(const input of ['', '3e4', '0', '+5,50 NGF', '-3', '45°', '10 %']) {
      const row = compareRoomRectangle(points, 1, calibration, '4', input, 'm');
      expect(row?.area).toBeCloseTo(12);
      expect(row?.delta).toBeUndefined();
      expect(row?.fromDimensions).toBeUndefined();
    }
  });
});
