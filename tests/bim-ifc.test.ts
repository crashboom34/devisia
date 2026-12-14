import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { reconstructBim } from '@/lib/bim/geometry';
import { exportIfc43, IFC_LIMITS, importIfc43 } from '@/lib/bim/ifc';
import { maisonInput, type SheetBinding } from '@/lib/bim/maison';
import { syntheticSheets } from '@/lib/vision/workspace';

const sheets: SheetBinding[] = (['plan', 'facade'] as const).map((role, index) => ({
  role,
  page: 1,
  versionId: `00000000-0000-4000-8000-00000000000${index + 1}`,
  version: 1,
  sha256Hex: syntheticSheets[role],
  name: `${role}.pdf`,
}));

function maisonModel() {
  const result = reconstructBim(maisonInput(sheets, 1, 6400));
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.issues.map(issue => issue.code).join(','));
  return result.model;
}

describe('échange IFC 4.3.2.0 synthétique fermé', () => {
  it('refuse une autre source cohérente ou un autre relevé sous le même profil', () => {
    const model = maisonModel();
    const out = exportIfc43(model);
    if (!out.ok) throw new Error('Export refusé');
    const forged = out.text.replaceAll(syntheticSheets.plan, 'a'.repeat(64));
    expect(forged).not.toBe(out.text);
    expect(importIfc43(forged).ok).toBe(false);
    const other = maisonInput(sheets, 1, 6400);
    other.openings[2].offsetM = 7.3;
    const adjusted = reconstructBim(other);
    if (!adjusted.ok) throw new Error('Le cas doit rester géométriquement cohérent');
    expect(exportIfc43(adjusted.model).ok).toBe(false);
  });
  it('conserve le plan source fermé, le plancher du second niveau et la pente réelle', () => {
    const input = maisonInput(sheets, 1, 6400);
    input.levels.push({ id: 'r1', label: 'Étage', elevationM: 3, heightM: 2.7 });
    input.rooms.push({ ...input.rooms[0], id: 'chambre', label: 'Chambre', levelId: 'r1',
      measurementId: 'piece-etage', measuredVolumeM3: 69.12 * 2.7 });
    input.plates[1] = { ...input.plates[1], levelId: 'r1', zM: 3, slope: { x: 0, y: .25 } };
    input.plates.push({ ...input.plates[0], kind: 'floor', levelId: 'r1', id: 'plancher',
      label: 'Plancher étage', measurementId: 'plancher-etage' });
    const rebuilt = reconstructBim(input);
    if (!rebuilt.ok) throw new Error(JSON.stringify(rebuilt.issues));
    const out = exportIfc43(rebuilt.model);
    if (!out.ok) throw new Error(JSON.stringify(out.issues));
    const incoming = importIfc43(out.text);
    if (!incoming.ok) throw new Error(JSON.stringify(incoming.issues));
    const roof = incoming.model.plates.find(p => p.kind === 'roof')!;
    expect(roof.top.map(p => p.z)).toEqual([6, 6, 7.6, 7.6]);
    expect(roof.areaM2).toBeCloseTo(69.12 * Math.sqrt(1 + .25 ** 2), 5);
    expect(incoming.model.plates.find(p => p.kind === 'floor')?.top[0].z).toBe(3);
    const room = incoming.model.rooms.find(r => r.levelId === 'r1')!;
    expect(room.sourceContour).toEqual(input.rooms[1].contour);
    expect(room.calculatedVolumeCubicMeters).toBeCloseTo(186.624, 5);
  });

  it('refuse un modèle non mesurable ou modifié après reconstruction avant tout export', () => {
    const model = maisonModel();
    const [plan, facade] = model.sources;
    const [wall, ...others] = model.walls;
    const [plate, roof] = model.plates;
    const cases = [
      { sources: [{ ...plan, scale: null }, facade] },
      { sources: [plan, { ...facade, control: null }] },
      { sources: [{ ...plan, control: { ...plan.control!, metres: 6.43 } }, facade] },
      { walls: [{ ...wall, volumeM3: wall.volumeM3 + .25 }, ...others] },
      { walls: [{ ...wall, b: { ...wall.b, x: wall.b.x + 55 } }, ...others] },
      { openings: model.openings.map(o => ({ ...o, offsetM: 0 })) },
      { plates: [{ ...plate, zM: .15 }, roof] },
      { rooms: model.rooms.map(r => ({ ...r, calculatedAreaSquareMeters: 68 })) },
      { rooms: model.rooms.map(r => ({ ...r, volumeCubicMeters: undefined })) },
      { rooms: model.rooms.map(r => ({ ...r, id: r.levelId })) },
    ];
    for (const patch of cases) expect(exportIfc43({ ...model, ...patch }).ok).toBe(false);
  });

  it('contrôle le rattachement spatial, la calibration et les identifiants même pour les styles ignorés', () => {
    const out = exportIfc43(maisonModel());
    if (!out.ok) throw new Error('Export refusé');
    const changed = [
      out.text.replace('"metres":10.8', '"metres":10.2'),
      out.text.replace(/^#\d+=IFCRELCONTAINEDINSPATIALSTRUCTURE.*\n/m, ''),
      out.text.replace(/^#\d+=IFCRELAGGREGATES.*\n/m, ''),
      out.text.replace('\nENDSEC;\nEND-ISO', '\n#1=IFCCOLOURRGB($,1.,0.,0.);\nENDSEC;\nEND-ISO'),
      out.text.replace('\nENDSEC;\nEND-ISO', '\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO'),
      out.text.replace('FILE_SCHEMA(', "FILE_SCHEMA(('IFC2X3'));\nFILE_SCHEMA("),
      out.text.replace(/IFCWALL\(.*\);/, 'IFCWALL($);'),
      out.text.replace("IFCQUANTITYAREA('NetArea'", "IFCQUANTITYLENGTH('NetArea'"),
      out.text.replace("IFCQUANTITYAREA('NetArea',$,$,", "IFCQUANTITYAREA('NetArea',$,#1,"),
      out.text.replace(/IFCWALL\('[^']+'/, "IFCWALL('1111111111111111111111'"),
    ];
    for (const variant of changed) {
      expect(variant).not.toBe(out.text);
      expect(importIfc43(variant).ok).toBe(false);
    }
  });

  it('exporte deux fois les mêmes GUID et relit distinctement géométrie, unités, étage et percements', () => {
    const model = maisonModel();
    const first = exportIfc43(model);
    const second = exportIfc43(model);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;

    expect(first.text).toBe(second.text);
    expect(first.text).toContain("FILE_SCHEMA(('IFC4X3_ADD2'));");
    expect(first.text).toContain('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
    expect(first.manifest.guidByElementId).toEqual(second.manifest.guidByElementId);
    expect(Object.values(first.manifest.guidByElementId).every(guid => /^[0-3][0-9A-Za-z_$]{21}$/.test(guid))).toBe(true);

    const imported = importIfc43(first.text);
    expect(imported.ok, imported.ok ? '' : JSON.stringify(imported.issues, null, 2)).toBe(true);
    if (!imported.ok) return;
    expect(imported.ignoredEntities).toEqual([]);
    expect(imported.manifest.guidByElementId).toEqual(first.manifest.guidByElementId);
    expect(imported.model.revision).toBe(1);
    expect(imported.model.sources).toEqual(model.sources);
    expect(imported.model.levels).toEqual(model.levels);
    expect(imported.model.walls.map(wall => [wall.id, wall.levelId, wall.lengthM, wall.grossAreaM2, wall.netAreaM2, wall.volumeM3]))
      .toEqual(model.walls.map(wall => [wall.id, wall.levelId, wall.lengthM, wall.grossAreaM2, wall.netAreaM2, wall.volumeM3]));
    expect(imported.model.openings.map(opening => [opening.id, opening.wallId, opening.offsetM, opening.sillM, opening.widthM, opening.heightM, opening.areaM2]))
      .toEqual(model.openings.map(opening => [opening.id, opening.wallId, opening.offsetM, opening.sillM, opening.widthM, opening.heightM, opening.areaM2]));
    expect(imported.model.rooms[0].calculatedAreaSquareMeters).toBeCloseTo(model.rooms[0].calculatedAreaSquareMeters, 8);
    expect(imported.model.rooms[0].calculatedVolumeCubicMeters).toBeCloseTo(model.rooms[0].calculatedVolumeCubicMeters, 8);
    expect(imported.model.plates.map(plate => [plate.id, plate.projectedAreaM2, plate.areaM2, plate.volumeM3]))
      .toEqual(model.plates.map(plate => [plate.id, plate.projectedAreaM2, plate.areaM2, plate.volumeM3]));

    const evidenceDir = process.env.DEVISIA_IFC_EVIDENCE_DIR;
    if (evidenceDir) {
      mkdirSync(evidenceDir, { recursive: true });
      writeFileSync(path.join(evidenceDir, 'maison-des-pins.ifc'), first.text, { encoding: 'utf8', flag: 'wx' });
      writeFileSync(path.join(evidenceDir, 'typescript-roundtrip.json'), JSON.stringify({
        schema: first.manifest.schema,
        profile: first.manifest.profile,
        units: first.manifest.units,
        revision: first.manifest.modelRevision,
        entityCount: first.manifest.entityCount,
        guidsStable: first.manifest.guidByElementId,
        counts: {
          levels: imported.model.levels.length, rooms: imported.model.rooms.length,
          walls: imported.model.walls.length, openings: imported.model.openings.length,
          plates: imported.model.plates.length,
        },
        quantities: {
          roomAreaM2: imported.model.rooms.reduce((sum, room) => sum + room.calculatedAreaSquareMeters, 0),
          roomVolumeM3: imported.model.rooms.reduce((sum, room) => sum + room.calculatedVolumeCubicMeters, 0),
          wallGrossAreaM2: imported.model.walls.reduce((sum, wall) => sum + wall.grossAreaM2, 0),
          wallNetAreaM2: imported.model.walls.reduce((sum, wall) => sum + wall.netAreaM2, 0),
          wallVolumeM3: imported.model.walls.reduce((sum, wall) => sum + wall.volumeM3, 0),
          plateVolumeM3: imported.model.plates.reduce((sum, plate) => sum + plate.volumeM3, 0),
        },
      }, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    }
  });

  it('détecte une dérive de relation de percement au lieu de reprendre les quantités déclarées', () => {
    const exported = exportIfc43(maisonModel());
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    const walls = Array.from(exported.text.matchAll(/#(\d+)=IFCWALL\(/g), match => match[1]);
    expect(walls.length).toBeGreaterThan(1);
    const drifted = exported.text.replace(
      /(IFCRELVOIDSELEMENT\([^\r\n]*,)(#\d+)(,#\d+\);)/,
      (_whole, prefix: string, _wall: string, suffix: string) => `${prefix}#${walls[1]}${suffix}`,
    );
    expect(drifted).not.toBe(exported.text);
    const imported = importIfc43(drifted);
    expect(imported.ok).toBe(false);
    if (!imported.ok) expect(imported.issues.map(issue => issue.code)).toContain('IFC_OPENING_INVALID');
  });

  it('refuse avant reconstruction les schémas, entités et tailles hors contrat, mais rapporte un style ignoré', () => {
    const exported = exportIfc43(maisonModel());
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;

    const wrongSchema = importIfc43(exported.text.replace('IFC4X3_ADD2', 'IFC4'));
    expect(wrongSchema.ok).toBe(false);
    if (!wrongSchema.ok) expect(wrongSchema.issues[0].code).toBe('IFC_SCHEMA_REFUSED');

    const wrongUnit = importIfc43(exported.text.replace(
      'IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)',
      'IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)',
    ));
    expect(wrongUnit.ok).toBe(false);
    if (!wrongUnit.ok) expect(wrongUnit.issues.map(issue => issue.code)).toContain('IFC_UNITS_REFUSED');

    const unknown = importIfc43(exported.text.replace('\nENDSEC;\nEND-ISO', '\n#999999=IFCBRIDGE($,$,$,$,$,$,$,$,$);\nENDSEC;\nEND-ISO'));
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.issues.map(issue => issue.code)).toContain('IFC_ENTITY_REFUSED');

    const styled = importIfc43(exported.text.replace('\nENDSEC;\nEND-ISO', '\n#999999=IFCCOLOURRGB($,1.,0.,0.);\nENDSEC;\nEND-ISO'));
    expect(styled.ok, styled.ok ? '' : JSON.stringify(styled.issues, null, 2)).toBe(true);
    if (styled.ok) expect(styled.ignoredEntities).toEqual([{ stepId: 999999, type: 'IFCCOLOURRGB', reason: 'presentation-only' }]);

    const oversized = importIfc43('X'.repeat(IFC_LIMITS.maxBytes + 1));
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.issues[0].code).toBe('IFC_INPUT_SIZE');
  });
});
