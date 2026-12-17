import { describe, expect, it } from 'vitest';
import { planZone, zoneLineToSource } from '@/lib/plans-metres/ocr-zone';

describe('lecture locale d’une zone sans modifier la calibration', () => {
  const box = planZone(1000, 800, [{ x: .8, y: .75 }, { x: .2, y: .25 }]);
  it('borne la découpe et accepte les deux ordres des coins', () => {
    expect(box).toEqual({ x: 200, y: 200, width: 600, height: 400 });
    expect(() => planZone(100, 100, [])).toThrow();
    for (const x of [NaN, -1, 1.1, .201]) {
      expect(() => planZone(1000, 800, [{ x, y: .7 }, { x: .2, y: .25 }])).toThrow();
    }
  });
  it.each([[0, .2, .25], [90, .2, .5], [180, .5, .5], [270, .5, .25]] as const)(
    'retrouve le quart supérieur gauche de l’image tournée de %i° dans le PDF', (rotation, x, y) => {
      const result = zoneLineToSource({ x: 0, y: 0, width: .5, height: .5 }, box, 1000, 800, rotation);
      expect(result).toEqual({ x, y, width: .3, height: .25 });
    });
  it('rejette une ligne hors image au lieu de créer une source fictive', () => {
    expect(() => zoneLineToSource({ x: .9, y: .1, width: .2, height: .1 }, box, 1000, 800, 0)).toThrow();
  });
});
