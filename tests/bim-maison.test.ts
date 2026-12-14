import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { makeReferencePdf } from '../lib/vision/reference-pdf';
import { reconstructBim } from '../lib/bim/geometry';
import { camera, raised, wallCorners } from '../lib/bim/projection';
import { syntheticSheets } from '../lib/vision/workspace';
import { maisonInput, parseControl, referenceBytes, type SheetBinding } from '../lib/bim/maison';

const sheets: SheetBinding[] = (['plan', 'facade'] as const).map((role, i) => ({
  role, page: 1, versionId: '00000000-0000-4000-8000-00000000000' + (i + 1),
  version: 1, sha256Hex: syntheticSheets[role], name: role + '.pdf',
}));

describe('Plans validés de la Maison des pins', () => {
  it('deducts three surveyed openings once and retains their elevation and provenance', () => {
    const result = reconstructBim(maisonInput(sheets, 1, 6400));
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    const m = result.model;
    expect(m.walls).toHaveLength(4);
    expect(m.walls[0].grossAreaM2).toBeCloseTo(30.24, 6);
    expect(m.walls[0].netAreaM2).toBeCloseTo(14.3432, 6);
    expect(m.walls.reduce((sum, w) => sum + w.netAreaM2, 0)).toBeCloseTo(80.4232, 6);
    expect(m.openings[2].start.z).toBeCloseTo(.6, 6);
    expect(m.openings[2].end.x).toBeCloseTo(9.85, 6);
    expect(m.openings.every(o => o.sourceId === 'facade')).toBe(true);
    expect(m.plates.find(p => p.kind === 'slab')?.volumeM3).toBeCloseTo(12.4416, 6);
    const w = m.walls[0];
    expect(wallCorners(w, .2)[2].y).toBeCloseTo(.2, 6);
    for (const yaw of [0, 30, 90, 177, 270, 308]) {
      const projection = camera(m, yaw, false);
      const start = projection.point(w.start);
      const north = projection.point({ ...w.start, y: w.start.y + 1 });
      expect(projection.northDeg).toBeCloseTo(Math.atan2(north.x - start.x, start.y - north.y) * 180 / Math.PI);
      for (const wall of m.walls) {
        const p = projection.point(wall.start);
        const q = projection.point(raised(wall.start, wall.heightM));
        expect(p.x).toBeCloseTo(q.x);
        expect(q.y).toBeLessThan(p.y);
        expect(q.y).toBeGreaterThan(0);
        expect(p.y).toBeLessThan(485);
      }
    }
    const plan = camera(m, 30, true);
    expect(plan.northDeg).toBe(0);
    expect((plan.point(w.end).x - plan.point(w.start).x) / plan.scale).toBeCloseTo(10.8);
  });
  it('reproduces both registered PDFs exactly in the browser and the CLI', async () => {
    for (const role of ['plan', 'facade'] as const) {
      expect(createHash('sha256').update(makeReferencePdf(role)).digest('hex')).toBe(syntheticSheets[role]);
    }
    for (const binding of sheets) {
      expect(await referenceBytes(binding)).toEqual(makeReferencePdf(binding.role));
      await expect(referenceBytes({ ...binding, sha256Hex: 'a'.repeat(64) })).rejects.toThrow();
      await expect(referenceBytes({ ...binding, page: 2 })).rejects.toThrow();
    }
  });
  it('uses the PDF drawing in points and an independent 6.40 m check, not screen pixels', () => {
    const input = maisonInput(sheets, 1, 6400);
    const plan = input.sources[0];
    expect(plan.scale).toEqual({ a: { x: 124, y: 121.5 }, b: { x: 718, y: 121.5 }, metres: 10.8 });
    expect(plan.control).toEqual({ a: { x: 124, y: 121.5 }, b: { x: 124, y: 473.5 }, metres: 6.4, toleranceM: .01 });
    expect(input.rooms[0].measuredAreaM2).toBeCloseTo(69.12, 8);
    expect(input.rooms[0].measuredVolumeM3).toBeCloseTo(193.536, 8);
    expect(input.sources[1].control?.metres).toBe(3.28);
    expect(input.plates.map(p => p.zM)).toEqual([0, 3.28]);
    expect(input.openings.map(o => [o.offsetM, o.sillM])).toEqual([[.85, 0], [5.3, 0], [7.15, .6]]);
    expect(input.openings.every(o => o.sourceId === 'facade' && o.wallId === 'sud')).toBe(true);
    expect(input.walls[0].sourceId).toBe('plan');
  });
  it('never applies one fixture to an unknown page or revision', () => {
    for (const patch of [
      { page: 2 }, { version: 0 }, { sha256Hex: 'a'.repeat(64) }, { versionId: sheets[1].versionId },
      { role: 'facade' as const }, { name: '../alt.pdf' },
    ]) expect(() => maisonInput([{ ...sheets[0], ...patch }, sheets[1]], 1, 6400)).toThrow();
    expect(() => maisonInput([sheets[0]], 1, 6400)).toThrow();
    expect(() => maisonInput(sheets, 0, 6400)).toThrow();
  });
  it('keeps the measured outline invariant under an admissible correction', () => {
    const a = maisonInput(sheets, 1, 6390);
    const b = maisonInput(sheets, 2, 6410);
    expect(a.rooms).toEqual(b.rooms);
    expect(a.sources[0].control?.metres).toBe(6.39);
    expect(b.sources[0].control?.metres).toBe(6.41);
    expect(b.revision).toBe(2);
    for (const x of [6389, 6411, 6390.1, NaN, Infinity]) expect(() => maisonInput(sheets, 1, x)).toThrow();
  });
  it('parses millimetres exactly from a French metre field, without hidden rounding', () => {
    expect(['6,4', ' 6,400 ', '6.400', '6,391'].map(parseControl)).toEqual([6400, 6400, 6400, 6391]);
    for (const x of ['', '6,4001', '6 400', '6,4m', '6e0', '.6', '∞', '0', '6,']) expect(parseControl(x)).toBeNull();
    expect(parseControl('6,411')).toBe(6411);
  });
});
