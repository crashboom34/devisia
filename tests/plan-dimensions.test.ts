import { expect, it } from 'vitest';
import { readPlanDimensions } from '@/lib/plans-metres/dimensions';

it('keeps pages without written dimensions unresolved and ignores a scale denominator', () => {
  expect(
    readPlanDimensions(['RDC', 'Échelle 1:50', '1/100', 'Atelier 24', '-4 m'])
      .candidates,
  ).toEqual([]);
});

it('converts only written units and keeps the original evidence', () => {
  const texts = [
    'Longueur : 600 cm',
    'Surface : 240 000 cm²',
    'Épaisseur : 200 mm',
    '2 portes de 0,90 m x 2,00 m',
  ];
  const { candidates, warnings } = readPlanDimensions(texts);
  expect(candidates.map((x) => [x.value, x.unit])).toEqual([
    [6, 'm'],
    [24, 'm²'],
    [.2, 'm'],
    [2, 'u'],
    [.9, 'm'],
    [2, 'm'],
  ]);
  for (const item of candidates) {
    expect(item.text).toBe(texts[item.excerptIndex]);
  }
  expect(warnings).toEqual([]);
});

it('flags conflicting explicit dimensions for the same label without selecting a winner', () => {
  const result = readPlanDimensions([
    'Longueur : 6,00 m',
    'Longueur : 700 cm',
    'Largeur : 4,00 m',
  ]);
  expect(result.candidates.map((item) => item.conflict)).toEqual([
    true,
    true,
    false,
  ]);
  expect(result.warnings).toHaveLength(1);
});
