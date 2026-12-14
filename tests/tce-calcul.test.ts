import { describe, expect, it } from 'vitest';
import { calculateTce, validTceLine } from '../lib/tce/calcul';
import { matchTce } from '../lib/tce/rapprochement';
import type { TceLine, TceResult, TceSource } from '../lib/tce/types';

const expectedSource = { revision: 7, fingerprint: 'bim-v7-fixture' } as const;

const lines: TceLine[] = [
  { code: 'GO-01', manualQuantity: null, manualReason: '', wastePercent: 5, wasteReason: 'Chutes de découpe', packSize: 25, packCostCents: 3840, unitsPerHour: 24, hourlyCostCents: 4200 },
  { code: 'DB-01', manualQuantity: null, manualReason: '', wastePercent: 8, wasteReason: 'Calepinage des plaques', packSize: 3, packCostCents: 2490, unitsPerHour: 2, hourlyCostCents: 4200 },
  { code: 'PE-01', manualQuantity: null, manualReason: '', wastePercent: 5, wasteReason: 'Retouches et reprises', packSize: 25, packCostCents: 6250, unitsPerHour: 5, hourlyCostCents: 4000 },
  { code: 'EL-01', manualQuantity: 21, manualReason: 'Comptage des appareillages', wastePercent: 0, wasteReason: '', packSize: 10, packCostCents: 4800, unitsPerHour: 4, hourlyCostCents: 4600 },
];

const sources: TceSource[] = [
  { code: 'GO-01', unit: 'm²', measurementIds: ['version-7/dalle'], ...expectedSource, scaleVerified: true, gross: 69.12, deductions: 0 },
  { code: 'DB-01', unit: 'm²', measurementIds: ['version-7/facade-sud', 'version-7/ouvertures-sud'], ...expectedSource, scaleVerified: true, gross: 30.24, deductions: 15.8968 },
  { code: 'PE-01', unit: 'm²', measurementIds: ['version-7/facade-nord', 'version-7/facade-est', 'version-7/facade-ouest', 'version-7/facade-sud', 'version-7/ouvertures-sud'], ...expectedSource, scaleVerified: true, gross: 96.32, deductions: 15.8968 },
];

function studyOf(result: TceResult) {
  if (!result.ok) throw new Error(result.issues.map((issue) => issue.reason).join('; '));
  return result.study;
}

describe('TCE deterministic calculation', () => {
  it('calculates independent oracles for the four trades without double-counting hours', () => {
    const study = studyOf(calculateTce(lines, sources, expectedSource));

    expect(study.lines).toEqual([
      { code: 'GO-01', unit: 'm²', net: 69.12, installed: 69.12, withWaste: 72.576, packs: 3, purchased: 75, hours: 2.88, materialCents: 11520, labourCents: 12096, totalCents: 23616 },
      { code: 'DB-01', unit: 'm²', net: 14.3432, installed: 14.3432, withWaste: 15.490656, packs: 6, purchased: 18, hours: 7.1716, materialCents: 14940, labourCents: 30121, totalCents: 45061 },
      { code: 'PE-01', unit: 'm²', net: 80.4232, installed: 80.4232, withWaste: 84.44436, packs: 4, purchased: 100, hours: 16.08464, materialCents: 25000, labourCents: 64339, totalCents: 89339 },
      { code: 'EL-01', unit: 'u', net: 21, installed: 21, withWaste: 21, packs: 3, purchased: 30, hours: 5.25, materialCents: 14400, labourCents: 24150, totalCents: 38550 },
    ]);
    expect(study).toMatchObject({ materialCents: 65860, labourCents: 130706, hours: 31.38624, totalCents: 196566 });
  });

  it('uses a justified manual quantity instead of an unusable unscaled source', () => {
    const manualLines = lines.map((line) => line.code === 'GO-01'
      ? { ...line, manualQuantity: 70, manualReason: 'Relevé manuel contradictoire' }
      : line);
    const unscaled = sources.map((source) => source.code === 'GO-01' ? { ...source, scaleVerified: false } : source);

    expect(studyOf(calculateTce(manualLines, unscaled, expectedSource)).lines[0]).toMatchObject({ net: 70, installed: 70, hours: 2.916667 });
  });

  it('accepts a source measurement in two different trades but rejects duplicates in one work', () => {
    expect(calculateTce(lines, sources, expectedSource).ok).toBe(true);
    const duplicatedInsidePe = sources.map((source) => source.code === 'PE-01'
      ? { ...source, measurementIds: [...source.measurementIds, 'version-7/facade-sud'] }
      : source);
    const result = calculateTce(lines, duplicatedInsidePe, expectedSource);
    expect(result).toMatchObject({ ok: false, issues: expect.arrayContaining([expect.objectContaining({ code: 'PE-01' })]) });
  });

  it.each([
    ['missing source', sources.filter((source) => source.code !== 'GO-01')],
    ['duplicate source', [...sources, { ...sources[0] }]],
    ['wrong unit', sources.map((source) => source.code === 'DB-01' ? { ...source, unit: 'u' as const } : source)],
    ['missing scale', sources.map((source) => source.code === 'PE-01' ? { ...source, scaleVerified: false } : source)],
    ['stale revision', sources.map((source) => source.code === 'GO-01' ? { ...source, revision: 6 } : source)],
    ['stale fingerprint', sources.map((source) => source.code === 'GO-01' ? { ...source, fingerprint: 'other' } : source)],
  ])('refuses automatic costing for an invalid BIM source: %s', (_label, invalidSources) => {
    expect(calculateTce(lines, invalidSources, expectedSource).ok).toBe(false);
  });

  it('rejects missing or duplicate trade lines and incomplete prices', () => {
    expect(calculateTce(lines.slice(1), sources, expectedSource).ok).toBe(false);
    expect(calculateTce([...lines, { ...lines[0] }], sources, expectedSource).ok).toBe(false);
    expect(calculateTce(lines.map((line) => line.code === 'PE-01' ? { ...line, packCostCents: 0 } : line), sources, expectedSource).ok).toBe(false);
  });

  it('keeps a valid tiny-quantity study matchable when rounded hours and labour are zero', () => {
    const tinyLines = lines.map((line): TceLine => line.code === 'EL-01'
      ? { ...line, manualQuantity: 1, manualReason: 'Comptage manuel', wastePercent: 0, wasteReason: '', packSize: 1, packCostCents: 1, unitsPerHour: 10_000, hourlyCostCents: 1_000_000 }
      : { ...line, manualQuantity: 0.0001, manualReason: 'Relevé manuel', wastePercent: 0, wasteReason: '', packSize: 0.0001, packCostCents: 1, unitsPerHour: 10_000, hourlyCostCents: 1_000_000 });
    const result = calculateTce(tinyLines, [], expectedSource);
    const tinyStudy = studyOf(result);
    expect(tinyStudy.lines[0]).toMatchObject({ hours: 0, labourCents: 0, totalCents: 1 });

    const tinyQuote = {
      id: 'tiny', number: 'DEV-TINY', status: 'draft', fingerprint: 'tiny-frozen',
      items: tinyStudy.lines.map((line) => ({ id: `item-${line.code}`, code: line.code, label: line.code, unit: line.unit, quantity: line.installed, unitPriceCents: 1 })),
    };
    expect(() => matchTce(tinyStudy, tinyQuote, 'tiny-frozen')).not.toThrow();
  });
});

describe('TCE line runtime schema', () => {
  it('accepts the exact bounded line schema', () => {
    expect(lines.every(validTceLine)).toBe(true);
  });

  it.each([
    ['unknown code', { ...lines[0], code: 'XX-01' }],
    ['extra field', { ...lines[0], secret: 'internal' }],
    ['manual without reason', { ...lines[0], manualQuantity: 12, manualReason: '' }],
    ['manual over precision', { ...lines[0], manualQuantity: 1.23456, manualReason: 'Relevé manuel' }],
    ['electric count not integer', { ...lines[3], manualQuantity: 21.5 }],
    ['electric pack not integer', { ...lines[3], packSize: 2.5 }],
    ['waste without reason', { ...lines[0], wasteReason: '' }],
    ['zero waste with reason', { ...lines[3], wasteReason: 'Inutile ici' }],
    ['waste precision', { ...lines[0], wastePercent: 5.001 }],
    ['invalid productivity', { ...lines[0], unitsPerHour: 0.09 }],
    ['fractional cents', { ...lines[0], hourlyCostCents: 4200.5 }],
    ['non-finite input', { ...lines[0], packSize: Number.POSITIVE_INFINITY }],
    ['multiline manual reason', { ...lines[0], manualQuantity: 12, manualReason: 'Relevé\nAPI_KEY=secret' }],
    ['control character in waste reason', { ...lines[0], wasteReason: 'Chutes\u0000cachées' }],
  ])('rejects %s', (_label, value) => {
    expect(validTceLine(value)).toBe(false);
  });
});
