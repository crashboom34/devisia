import { describe, expect, it } from 'vitest';
import {
  calculateArea,
  calculateLength,
  calculateQuantity,
  clampPoint,
  metersPerNormalizedUnit,
  type PageCalibration,
} from '@/lib/plans-metres/geometry';

const calibration: PageCalibration = {
  page: 1,
  points: [{ x: 0.1, y: 0.2 }, { x: 0.6, y: 0.2 }],
  knownDistance: 6,
  unit: 'm',
  pageSize: { width: 600, height: 400 },
};

describe('plans & métrés geometry', () => {
  it('calibrates a page from a known dimension', () => {
    expect(metersPerNormalizedUnit(calibration)).toBe(0.02);
    expect(calculateLength([{ x: 0.1, y: 0.2 }, { x: 0.6, y: 0.2 }], calibration)).toBe(6);
  });

  it('calculates polygon areas deterministically', () => {
    expect(calculateArea([
      { x: 0.1, y: 0.2 },
      { x: 0.6, y: 0.2 },
      { x: 0.6, y: 0.7 },
      { x: 0.1, y: 0.7 },
    ], calibration)).toBeCloseTo(24, 8);
  });

  it('keeps scale on rotated portrait pages', () => {
    const portrait: PageCalibration = {
      page: 1,
      points: [{ x: 0.2, y: 0.1 }, { x: 0.2, y: 0.6 }],
      knownDistance: 6,
      unit: 'm',
      pageSize: { width: 400, height: 600 },
    };
    expect(calculateArea([
      { x: 0.2, y: 0.1 },
      { x: 0.7, y: 0.1 },
      { x: 0.7, y: 0.6 },
      { x: 0.2, y: 0.6 },
    ], portrait)).toBeCloseTo(24, 8);
  });

  it('refuses crossed, repeated and degenerate polygons', () => {
    expect(() => calculateArea([
      { x: 0.1, y: 0.2 }, { x: 0.6, y: 0.7 }, { x: 0.6, y: 0.2 }, { x: 0.1, y: 0.7 },
    ], calibration)).toThrow('croise');
    expect(() => calculateArea([
      { x: 0.1, y: 0.2 }, { x: 0.6, y: 0.2 }, { x: 0.6, y: 0.2 },
    ], calibration)).toThrow('répétés');
    expect(() => calculateArea([
      { x: 0.1, y: 0.2 }, { x: 0.3, y: 0.2 }, { x: 0.6, y: 0.2 },
    ], calibration)).toThrow('dégénérée');
  });

  it('counts explicit points without a scale', () => {
    expect(calculateQuantity('count', [{ x: 0.2, y: 0.2 }, { x: 0.7, y: 0.7 }])).toBe(2);
  });

  it('refuses uncalibrated measurements and invalid references', () => {
    expect(() => calculateQuantity('length', [{ x: 0, y: 0 }, { x: 1, y: 1 }])).toThrow('Calibrez');
    expect(() => metersPerNormalizedUnit({ ...calibration, points: [{ x: 0.2, y: 0.2 }, { x: 0.2, y: 0.2 }] })).toThrow('distincts');
  });

  it('keeps canvas points inside the source page', () => {
    expect(clampPoint({ x: -0.5, y: 1.4 })).toEqual({ x: 0, y: 1 });
  });
});
