import { describe, expect, it } from 'vitest';
import {
  associateDimensionToContour,
  estimateDeskewCorrection,
  type SpatialContour,
} from '../lib/plans-metres/spatial-association';
import { analyzePlanTakeoff, type TakeoffInput } from '../lib/plans-metres/takeoff';

const pageSize = { width: 1000, height: 1000 };
const scope = {
  documentId: 'document-a', documentVersionId: 'version-a', page: 1,
  building: 'A', level: 'RDC',
};

function rectangle(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  overrides: Partial<SpatialContour> = {},
): SpatialContour {
  return {
    id,
    scope,
    metersPerPoint: .01,
    vertices: [
      { x, y }, { x: x + width, y },
      { x: x + width, y: y + height }, { x, y: y + height },
    ],
    ...overrides,
  };
}

function rotate(point: { x: number; y: number }, degrees: number) {
  const radians = degrees * Math.PI / 180;
  const x = point.x - .5, y = point.y - .5;
  return {
    x: .5 + x * Math.cos(radians) - y * Math.sin(radians),
    y: .5 + x * Math.sin(radians) + y * Math.cos(radians),
  };
}

describe('rapprochement géométrique local des cotes', () => {
  it('estime un léger biais angulaire sans se laisser entraîner par un segment aberrant', () => {
    const tilted = rectangle('inclined', .2, .2, .5, .3).vertices.map((point) => rotate(point, 7));
    const segments = tilted.map((start, index) => ({
      start,
      end: tilted[(index + 1) % tilted.length],
    }));
    segments.push({ start: { x: .05, y: .05 }, end: { x: .2, y: .18 } });

    const result = estimateDeskewCorrection(segments, pageSize);

    expect(result).toMatchObject({ support: 4, requiresHumanReview: true });
    expect(result!.correctionDegrees).toBeCloseTo(-7, 1);
  });

  it('lie une cote au seul bord compatible dans le même document, bâtiment et niveau', () => {
    const target = rectangle('salon-a-rdc', .1, .1, .5, .25);
    const closerButWrongScope = rectangle('salon-b-r1', .1, .38, .5, .25, {
      scope: { ...scope, building: 'B', level: 'R+1' },
    });

    const result = associateDimensionToContour({
      id: 'dimension-5m', valueMeters: 5,
      bounds: { x: .3, y: .365, width: .1, height: .025 },
      scope,
    }, [closerButWrongScope, target], pageSize);

    expect(result).toMatchObject({
      status: 'linked', contourId: 'salon-a-rdc', edgeIndex: 2,
      requiresHumanReview: true,
    });
  });

  it('refuse de choisir entre deux bords équivalents', () => {
    const upper = rectangle('upper', .1, .15, .5, .2);
    const lower = rectangle('lower', .1, .45, .5, .2);

    const result = associateDimensionToContour({
      id: 'dimension-5m', valueMeters: 5,
      bounds: { x: .3, y: .39, width: .1, height: .02 },
      scope,
    }, [upper, lower], pageSize);

    expect(result).toMatchObject({ status: 'ambiguous', requiresHumanReview: true });
    expect(result.contourId).toBeUndefined();
  });

  it('reste déterministe au milieu de 1 500 contours non compatibles', () => {
    const target = rectangle('target', .1, .1, .5, .2);
    const noise = Array.from({ length: 1_500 }, (_, index) => rectangle(
      `noise-${index}`,
      (index % 50) / 55,
      (Math.floor(index / 50) % 30) / 35,
      .03,
      .02,
    ));

    const result = associateDimensionToContour({
      id: 'dimension-5m', valueMeters: 5,
      bounds: { x: .3, y: .315, width: .1, height: .02 },
      scope,
    }, [...noise, target], pageSize);

    expect(result).toMatchObject({ status: 'linked', contourId: 'target', requiresHumanReview: true });
  });

  it('refuse explicitement un budget de segments anormal avant toute comparaison', () => {
    const malformed: SpatialContour = {
      id: 'malformed', scope, metersPerPoint: .01,
      vertices: Array.from({ length: 20_001 }, (_, index) => ({
        x: .5 + .4 * Math.cos(index * 2 * Math.PI / 20_001),
        y: .5 + .4 * Math.sin(index * 2 * Math.PI / 20_001),
      })),
    };

    const result = associateDimensionToContour({
      id: 'dimension-5m', valueMeters: 5,
      bounds: { x: .3, y: .315, width: .1, height: .02 }, scope,
    }, [malformed], pageSize);

    expect(result).toMatchObject({ status: 'unmatched', requiresHumanReview: true });
    expect(result.reason).toMatch(/budget.+segments/iu);
  });

  it('intègre une cote native isolée uniquement comme fait bloqué lié au contour', async () => {
    const width = 5 / (1000 * (50 * .0254 / 72));
    const input: TakeoffInput = {
      documentId: 'document-a', versionId: 'version-a', page: 1,
      pageSize: { ...pageSize, unit: 'pt' },
      textRuns: [
        { text: 'Echelle 1:50', bounds: { x: .02, y: .02, width: .12, height: .02 } },
        { text: 'Salon', bounds: { x: .18, y: .18, width: .06, height: .02 } },
        { text: '5,00 m', bounds: { x: .16, y: .315, width: .1, height: .02 } },
      ],
      vectorPaths: [{
        bounds: { x: .1, y: .1, width, height: .2 }, closed: true,
        vertices: [{ x: .1, y: .1 }, { x: .1 + width, y: .1 },
          { x: .1 + width, y: .3 }, { x: .1, y: .3 }],
      }],
    };

    const result = await analyzePlanTakeoff(input);
    const linked = result.facts.find((fact) => fact.type === 'dimension' && fact.value === 5);

    expect(linked).toMatchObject({
      status: 'blocked', unit: 'm',
      source: { documentId: 'document-a', documentVersionId: 'version-a', page: 1, excerpt: '5,00 m' },
    });
    expect(linked?.hypotheses.join(' ')).toMatch(/contour.+validation humaine/iu);
    expect(result.measurements.some((measurement) => measurement.method === 'explicit_dimension')).toBe(false);
  });

  it('ne lie ni OCR isolé, ni surface, volume, pente ou altitude comme une longueur', async () => {
    const width = 5 / (1000 * (50 * .0254 / 72));
    const input: TakeoffInput = {
      documentId: 'document-a', versionId: 'version-a', page: 1,
      pageSize: { ...pageSize, unit: 'pt' },
      textRuns: [
        { text: 'Echelle 1:50', bounds: { x: .02, y: .02, width: .12, height: .02 } },
        { text: 'Salon', bounds: { x: .18, y: .18, width: .06, height: .02 } },
        { text: '5 m', confidence: .93, bounds: { x: .16, y: .315, width: .1, height: .02 } },
        { text: '5 m²', bounds: { x: .16, y: .34, width: .1, height: .02 } },
        { text: '5 m³', bounds: { x: .16, y: .365, width: .1, height: .02 } },
        { text: 'PENTE 5 %', bounds: { x: .16, y: .39, width: .1, height: .02 } },
        { text: '+5 m NGF', bounds: { x: .16, y: .415, width: .1, height: .02 } },
        { text: '+3,00 m', bounds: { x: .16, y: .44, width: .1, height: .02 } },
        { text: '+3,00 m NGF', bounds: { x: .16, y: .465, width: .1, height: .02 } },
      ],
      vectorPaths: [{
        bounds: { x: .1, y: .1, width, height: .2 }, closed: true,
        vertices: [{ x: .1, y: .1 }, { x: .1 + width, y: .1 },
          { x: .1 + width, y: .3 }, { x: .1, y: .3 }],
      }],
    };

    const result = await analyzePlanTakeoff(input);

    expect(result.facts.filter((fact) => fact.label.startsWith('Cote liée au contour'))).toEqual([]);
    expect(result.facts).toContainEqual(expect.objectContaining({ type: 'altitude', value: 5, unit: 'm' }));
    expect(result.facts).toContainEqual(expect.objectContaining({ type: 'altitude', value: 3, unit: 'm' }));
    expect(result.facts).toContainEqual(expect.objectContaining({ type: 'angle', value: 5, unit: '%' }));
    expect(result.missingData).toContainEqual(expect.objectContaining({ code: 'unqualified_ocr_dimension' }));
  });

  it('refuse tout rapprochement si la page contient trop de cotes isolées', async () => {
    const width = 5 / (1000 * (50 * .0254 / 72));
    const input: TakeoffInput = {
      documentId: 'document-a', versionId: 'version-a', page: 1,
      pageSize: { ...pageSize, unit: 'pt' },
      textRuns: [
        { text: 'Echelle 1:50', bounds: { x: .02, y: .02, width: .12, height: .02 } },
        { text: 'Salon', bounds: { x: .18, y: .18, width: .06, height: .02 } },
        ...Array.from({ length: 65 }, (_, index) => ({
          text: '5,00 m', bounds: { x: .16, y: .315 + index * .0001, width: .1, height: .02 },
        })),
      ],
      vectorPaths: [{
        bounds: { x: .1, y: .1, width, height: .2 }, closed: true,
        vertices: [{ x: .1, y: .1 }, { x: .1 + width, y: .1 },
          { x: .1 + width, y: .3 }, { x: .1, y: .3 }],
      }],
    };

    const result = await analyzePlanTakeoff(input);

    expect(result.facts.filter((fact) => fact.label.startsWith('Cote liée au contour'))).toEqual([]);
    expect(result.missingData).toContainEqual(expect.objectContaining({ code: 'spatial_dimension_budget' }));
  });
});
