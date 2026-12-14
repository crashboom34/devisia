import { describe, expect, it } from 'vitest';
import { syntheticSheets } from '@/lib/vision/workspace';
import type { BimWorkspace } from '@/lib/bim/workspace';
import { sourceSchedule, openingSchedule, costDefaults } from '@/lib/tce/quantities';
import { parseDecimal, editLine, lineValue, validDay } from '@/lib/tce/editor';

const ids = ['16000000-0000-4000-8000-000000000001', '16000000-0000-4000-8000-000000000002'];
const bim: BimWorkspace = {
  projectId: ids[0], organizationId: ids[1], revision: 1, workspaceRevision: 3, fingerprint: 'a'.repeat(64),
  latest: 6405, canConfirm: true, corrections: [],
  sources: (['plan', 'facade'] as const).map((role, i) => ({
    role, name: role + '.pdf', page: 1, versionId: ids[i], version: 1, sha256Hex: syntheticSheets[role],
    sourceId: ids[i], documentId: ids[i], status: 'validated',
  })),
};

describe('Métré TCE depuis la maquette confirmée', () => {
  it('conserve les surfaces brutes, les ouvertures et les identifiants par pièce', () => {
    const sources = sourceSchedule(bim)!;
    expect(sources.map(x => [x.code, x.unit, x.gross, x.deductions])).toEqual([
      ['GO-01', 'm²', 69.12, 0], ['DB-01', 'm²', 30.24, 15.8968], ['PE-01', 'm²', 96.32, 15.8968],
    ]);
    expect(sources.map(x => x.measurementIds.length)).toEqual([1, 4, 7]);
    expect(sources[1].measurementIds).toContain(ids[1] + '/B02');
    expect(sources.every(x => x.fingerprint === bim.fingerprint && x.revision === 3 && x.scaleVerified)).toBe(true);
    expect(openingSchedule(bim)!.map(x => [x.id, x.areaM2])).toEqual([['B01', 8.568], ['P01', 2.5228], ['B02', 4.806]]);
  });
  it('n’utilise jamais la valeur attendue à la place du contrôle indépendant', () => {
    expect(sourceSchedule({ ...bim, latest: null })).toBeNull();
    expect(sourceSchedule({ ...bim, latest: 6411 })).toBeNull();
    expect(sourceSchedule({ ...bim, sources: bim.sources.slice(1) })).toBeNull();
    expect(sourceSchedule({ ...bim, sources: [bim.sources[0], { ...bim.sources[1], sha256Hex: 'a'.repeat(64) }] })).toBeNull();
    expect(sourceSchedule({ ...bim, latest: 6400 })).toEqual(sourceSchedule(bim));
  });
});

describe('Paramètres des lots', () => {
  it('accepte les décimales françaises sans conversion silencieuse de champ vide', () => {
    expect(parseDecimal(' 0,40 ', 2)).toBe(.4);
    expect(parseDecimal('14.3432', 4)).toBe(14.3432);
    for (const raw of ['', ' ', '0.1.1', '+1', '-1', '1e3', '42,00 €', '.5', '12,001', '42,'])
      expect(parseDecimal(raw, 2)).toBeNull();
    expect(validDay('2028-02-29')).toBe(true);
    for (const date of ['2026-02-29', '2026-2-2', '1999-12-31', '2101-01-01', ''])
      expect(validDay(date)).toBe(false);
  });
  it('préserve les centimes et les motifs sans se servir d’une valeur précédente si la saisie est invalide', () => {
    for (const line of costDefaults()) expect(lineValue(editLine(line))).toEqual(line);
    const db = editLine(costDefaults()[1]);
    expect(lineValue({ ...db, packPrice: '0,29', hourlyRate: '39,99' })).toMatchObject({
      packCostCents: 29, hourlyCostCents: 3999,
    });
    expect(lineValue({ ...db, packPrice: '1,275' })).toBeNull();
    expect(lineValue({ ...db, manual: true, manualQuantity: '' })).toBeNull();
    expect(lineValue({ ...db, manual: false, manualQuantity: '8', manualReason: 'ancien motif', waste: '0' }))
      .toMatchObject({ manualQuantity: null, manualReason: '', wastePercent: 0, wasteReason: '' });
    expect(lineValue({ ...db, manual: true, manualQuantity: '14,8', manualReason: '  Relevé terrain  ' }))
      .toMatchObject({ manualQuantity: 14.8, manualReason: 'Relevé terrain' });
  });
});
