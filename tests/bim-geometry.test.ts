import { describe, expect, it } from 'vitest';
import { reconstructBim } from '@/lib/bim/geometry';
import type { BimInput, BimSource, Point2 } from '@/lib/bim/types';

const closed = (...points: Point2[]) => [...points, { ...points[0] }];

const source = (overrides: Partial<BimSource> = {}): BimSource => ({
  id: 'plan-rdc', versionId: 'plan-v1', page: 1, digest: 'sha256:plan-v1', label: 'Plan RDC synthétique',
  unit: 'pdf-pt', scale: { a: { x: 0, y: 0 }, b: { x: 55, y: 0 }, metres: 1 },
  control: { a: { x: 0, y: 0 }, b: { x: 0, y: 352 }, metres: 6.4, toleranceM: .01 },
  anchor: { x: 0, y: 0 }, originM: { x: 0, y: 0 }, rotationDeg: 0,
  ...overrides,
});

const rectangle = closed(
  { x: 0, y: 0 }, { x: 220, y: 0 }, { x: 220, y: 165 }, { x: 0, y: 165 },
);

const baseInput = (overrides: Partial<BimInput> = {}): BimInput => ({
  revision: 1,
  sources: [source()],
  levels: [{ id: 'rdc', label: 'RDC', elevationM: 0, heightM: 2.8 }],
  rooms: [{
    id: 'sejour', levelId: 'rdc', label: 'Séjour', sourceId: 'plan-rdc', measurementId: 'mesure-sejour',
    contour: rectangle, measuredAreaM2: 12, measuredVolumeM3: 33.6,
  }],
  walls: [{
    id: 'mur-sud', levelId: 'rdc', label: 'Mur sud', sourceId: 'plan-rdc', measurementId: 'mesure-mur-sud',
    kind: 'wall', a: { x: 0, y: 0 }, b: { x: 220, y: 0 }, thicknessM: .2,
  }],
  openings: [],
  plates: [{
    id: 'dalle-rdc', levelId: 'rdc', label: 'Dalle RDC', sourceId: 'plan-rdc', measurementId: 'mesure-dalle',
    kind: 'slab', contour: rectangle, zM: 0, thicknessM: .2, slope: { x: 0, y: 0 },
  }],
  ...overrides,
});

const issueCodes = (input: BimInput) => {
  const result = reconstructBim(input);
  expect(result.ok).toBe(false);
  return result.ok ? [] : result.issues.map(({ code }) => code);
};

describe('reconstruction géométrique BIM', () => {
  it('contrôle les deux extrémités d’une jonction en T sans sommet partagé', () => {
    const first = { ...baseInput().plates[0], kind: 'roof' as const, zM: 3, slope: { x: 0, y: .2 } };
    const second = { ...first, id: 'toit-b', measurementId: 'mesure-toit-b', zM: 3.2,
      contour: closed({ x: 220, y: 55 }, { x: 330, y: 55 }, { x: 330, y: 110 }, { x: 220, y: 110 }) };
    for (const pair of [[first, second], [second, first]]) {
      expect(reconstructBim(baseInput({ plates: pair })).ok).toBe(true);
      const stepped = pair.map(p => p === second ? { ...second, zM: 3.21 } : p);
      const diverging = pair.map(p => p === second ? { ...second, slope: { x: 0, y: .18 } } : p);
      expect(issueCodes(baseInput({ plates: stepped }))).toContain('altitude_conflict');
      expect(issueCodes(baseInput({ plates: diverging }))).toContain('altitude_conflict');
    }
  });

  it('détecte deux plaques concaves identiques même si leur centre de gravité est dans le vide', () => {
    const u = closed({x:0,y:0},{x:220,y:0},{x:220,y:220},{x:165,y:220},
      {x:165,y:55},{x:55,y:55},{x:55,y:220},{x:0,y:220});
    const a = { ...baseInput().plates[0], contour: u };
    for (const contour of [u, [...u].reverse()]) {
      const b = { ...a, id: 'dalle-b', measurementId: 'mesure-b', contour };
      expect(issueCodes(baseInput({ plates: [a, b] }))).toContain('geometry_overlap');
    }
  });

  it('borne la complexité avant les comparaisons par paire et refuse une maquette vide', () => {
    const plates = Array.from({ length: 650 }, (_, i) => ({
      ...baseInput().plates[0], id: String(i), measurementId: 'p' + i,
    }));
    expect(issueCodes(baseInput({ plates }))).toContain('limit_exceeded');
    expect(issueCodes(baseInput({ rooms: [], walls: [], plates: [] }))).toContain('empty_model');
  });

  it('signale une échelle incomplète sans lever une exception', () => {
    const broken = { ...source(), scale: { a: null, b: { x: 55, y: 0 }, metres: 1 } } as unknown as BimSource;
    expect(issueCodes(baseInput({ sources: [broken] }))).toContain('invalid_scale');
  });

  it('reconstruit une pièce rectangulaire et réutilise le modèle volumique Plans', () => {
    const result = reconstructBim(baseInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.model.rooms).toHaveLength(1);
    expect(result.model.rooms[0]).toMatchObject({
      id: 'sejour', measurementId: 'mesure-sejour', level: 'rdc', levelElevationMeters: 0,
      heightMeters: 2.8, areaSquareMeters: 12, volumeCubicMeters: 33.6,
      calculatedAreaSquareMeters: 12, calculatedVolumeCubicMeters: 33.6,
    });
    expect(result.model.rooms[0].footprintMeters).toEqual([
      { x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 },
    ]);
    expect(result.model.walls[0]).toMatchObject({ lengthM: 4, heightM: 2.8, grossAreaM2: 11.2, netAreaM2: 11.2, volumeM3: 2.24 });
    expect(result.model.plates[0]).toMatchObject({ projectedAreaM2: 12, areaM2: 12, volumeM3: 2.4 });
  });

  it('transforme un plan oblique avec une longueur indépendante et conserve les quantités', () => {
    const oblique = source({
      id: 'plan-oblique', unit: 'm',
      scale: { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, metres: 1 },
      control: { a: { x: 0, y: 0 }, b: { x: 0, y: 2 }, metres: 2, toleranceM: .001 },
      originM: { x: 10, y: 20 }, rotationDeg: 90,
    });
    const contour = closed({ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 2 }, { x: 0, y: 2 });
    const result = reconstructBim(baseInput({
      sources: [oblique], walls: [], plates: [],
      rooms: [{
        id: 'atelier', levelId: 'rdc', label: 'Atelier oblique', sourceId: oblique.id, measurementId: 'mesure-atelier',
        contour, measuredAreaM2: 7, measuredVolumeM3: 19.6,
      }],
    }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.model.rooms[0].footprintMeters).toEqual([
      { x: 10, y: 20 }, { x: 10, y: 23 }, { x: 8, y: 24 }, { x: 8, y: 20 },
    ]);
    expect(result.model.rooms[0].calculatedAreaSquareMeters).toBe(7);
  });

  it('place une ouverture cotée depuis une façade sur son mur parent et retranche sa surface', () => {
    const facade = source({
      id: 'facade-sud', versionId: 'facade-v1', page: 2, digest: 'sha256:facade-v1', label: 'Façade sud synthétique',
      control: { a: { x: 0, y: 0 }, b: { x: 0, y: 180.4 }, metres: 3.28, toleranceM: .01 },
    });
    const result = reconstructBim(baseInput({
      sources: [source(), facade],
      openings: [{
        id: 'porte-sud', levelId: 'rdc', label: 'Porte sud', sourceId: 'facade-sud', measurementId: 'mesure-porte',
        kind: 'door', wallId: 'mur-sud', offsetM: 1, sillM: 0, widthM: 1, heightM: 2,
      }],
    }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.model.openings[0]).toMatchObject({
      wallId: 'mur-sud', start: { x: 1, y: 0, z: 0 }, end: { x: 2, y: 0, z: 0 }, areaM2: 2,
    });
    expect(result.model.walls[0]).toMatchObject({ grossAreaM2: 11.2, netAreaM2: 9.2, volumeM3: 1.84 });
  });

  it('construit deux niveaux et deux pans de toiture contigus sans les traiter comme un recouvrement', () => {
    const firstRoof = closed({ x: 0, y: 0 }, { x: 220, y: 0 }, { x: 220, y: 176 }, { x: 0, y: 176 });
    const secondRoof = closed({ x: 220, y: 0 }, { x: 440, y: 0 }, { x: 440, y: 176 }, { x: 220, y: 176 });
    const upperRoom = closed({ x: 330, y: 0 }, { x: 440, y: 0 }, { x: 440, y: 110 }, { x: 330, y: 110 });
    const result = reconstructBim(baseInput({
      levels: [
        { id: 'rdc', label: 'RDC', elevationM: 0, heightM: 2.8 },
        { id: 'r1', label: 'R+1', elevationM: 3, heightM: 2.5 },
      ],
      rooms: [
        baseInput().rooms[0],
        { id: 'bureau', levelId: 'r1', label: 'Bureau', sourceId: 'plan-rdc', measurementId: 'mesure-bureau', contour: upperRoom, measuredAreaM2: 4, measuredVolumeM3: 10 },
      ],
      walls: [],
      plates: [
        { id: 'toit-a', levelId: 'rdc', label: 'Pan A', sourceId: 'plan-rdc', measurementId: 'mesure-toit-a', kind: 'roof', contour: firstRoof, zM: 2.8, thicknessM: .2, slope: { x: 0, y: .15 } },
        { id: 'toit-b', levelId: 'rdc', label: 'Pan B', sourceId: 'plan-rdc', measurementId: 'mesure-toit-b', kind: 'roof', contour: secondRoof, zM: 2.8, thicknessM: .2, slope: { x: 0, y: .15 } },
      ],
    }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.model.levels.map(({ id }) => id)).toEqual(['rdc', 'r1']);
    expect(result.model.plates).toHaveLength(2);
    expect(result.model.plates[0].areaM2).toBeCloseTo(12.8 * Math.sqrt(1 + .15 ** 2), 6);
    expect(result.model.plates[0].volumeM3).toBe(2.56);
  });

  it('bloque toute la maquette sur ambiguïtés de calibration, topologie, filiation ou altitude', () => {
    expect(issueCodes(baseInput({ sources: [source({ scale: null })] }))).toContain('missing_scale');
    expect(issueCodes(baseInput({ sources: [source({ control: null })] }))).toContain('missing_control');
    expect(issueCodes(baseInput({ sources: [source({
      control: { a: { x: 0, y: 0 }, b: { x: 0, y: 330 }, metres: 6.4, toleranceM: .01 },
    })] }))).toContain('scale_control_conflict');
    expect(issueCodes(baseInput({ sources: [source({
      unit: 'mm', scale: { a: { x: 0, y: 0 }, b: { x: 55, y: 0 }, metres: 1 },
    })] }))).toContain('unit_scale_conflict');

    const openRoom = { ...baseInput().rooms[0], contour: rectangle.slice(0, -1) };
    expect(issueCodes(baseInput({ rooms: [openRoom] }))).toContain('open_contour');

    const overlapping = {
      ...baseInput().rooms[0], id: 'sejour-2', measurementId: 'mesure-sejour-2',
      contour: closed({ x: 110, y: 0 }, { x: 330, y: 0 }, { x: 330, y: 165 }, { x: 110, y: 165 }),
    };
    expect(issueCodes(baseInput({ rooms: [baseInput().rooms[0], overlapping] }))).toContain('geometry_overlap');

    const crossingWall = {
      ...baseInput().walls[0], id: 'mur-croise', measurementId: 'mesure-mur-croise',
      a: { x: 110, y: -55 }, b: { x: 110, y: 55 },
    };
    expect(issueCodes(baseInput({ walls: [baseInput().walls[0], crossingWall] }))).toContain('wall_intersection');

    const foreignOpening = {
      id: 'fenetre', levelId: 'rdc', label: 'Fenêtre', sourceId: 'plan-rdc', measurementId: 'mesure-fenetre',
      kind: 'window' as const, wallId: 'mur-inconnu', offsetM: 1, sillM: 1, widthM: 1, heightM: 1,
    };
    expect(issueCodes(baseInput({ openings: [foreignOpening] }))).toContain('missing_parent');

    expect(issueCodes(baseInput({
      levels: [
        { id: 'rdc', label: 'RDC', elevationM: 0, heightM: 3.2 },
        { id: 'r1', label: 'R+1', elevationM: 3, heightM: 2.5 },
      ],
    }))).toContain('level_overlap');
  });

  it('refuse les dépassements de tolérance, les valeurs non finies et les entrées non bornées', () => {
    expect(issueCodes(baseInput({
      rooms: [{ ...baseInput().rooms[0], measuredAreaM2: 12.02 }],
    }))).toContain('area_mismatch');
    expect(issueCodes(baseInput({
      walls: [{ ...baseInput().walls[0], thicknessM: Number.POSITIVE_INFINITY }],
    }))).toContain('invalid_wall');
    expect(issueCodes(baseInput({
      plates: [{ ...baseInput().plates[0], contour: closed(...Array.from({ length: 257 }, (_, index) => ({
        x: 100 + 50 * Math.cos(2 * Math.PI * index / 257),
        y: 100 + 50 * Math.sin(2 * Math.PI * index / 257),
      }))) }],
    }))).toContain('limit_exceeded');
  });

  it('reste déterministe aux angles presque colinéaires et aux superpositions inversées', () => {
    const almostCollinear = closed(
      { x: 0, y: 0 }, { x: 110, y: 0 }, { x: 220, y: .000001 },
      { x: 220, y: 165 }, { x: 0, y: 165 },
    );
    const accepted = reconstructBim(baseInput({
      walls: [], plates: [],
      rooms: [{ ...baseInput().rooms[0], contour: almostCollinear }],
    }));
    expect(accepted.ok).toBe(true);
    if (accepted.ok) expect(accepted.model.rooms[0].calculatedAreaSquareMeters).toBe(12);

    const reversedOverlap = {
      ...baseInput().walls[0], id: 'mur-superpose', measurementId: 'mesure-mur-superpose',
      a: { x: 165, y: 0 }, b: { x: 55, y: 0 },
    };
    expect(issueCodes(baseInput({ walls: [baseInput().walls[0], reversedOverlap] }))).toContain('wall_overlap');
  });

  it('refuse une baie hors limites et des calibrations ou contrôles incomplets', () => {
    expect(issueCodes(baseInput({
      openings: [{
        id: 'baie-large', levelId: 'rdc', label: 'Baie large', sourceId: 'plan-rdc', measurementId: 'mesure-baie',
        kind: 'window', wallId: 'mur-sud', offsetM: 3.5, sillM: 1, widthM: 1, heightM: 1,
      }],
    }))).toContain('opening_out_of_bounds');

    expect(issueCodes(baseInput({
      sources: [source({ scale: { a: { x: 10, y: 10 }, b: { x: 10, y: 10 }, metres: 1 } })],
    }))).toContain('invalid_scale');

    expect(issueCodes(baseInput({
      sources: [source({
        control: { a: { x: 0, y: 0 }, b: { x: 0, y: 352 }, metres: 6.4, toleranceM: Number.NaN },
      })],
    }))).toContain('invalid_control');
  });
});
