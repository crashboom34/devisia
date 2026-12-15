import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import { analyzePlanTakeoff, extractPdfTakeoffInput, type TakeoffInput } from '@/lib/plans-metres/takeoff';

const root = new URL('../public/plans-takeoff-corpus/', import.meta.url);
const read = async (name: string) => new Uint8Array(await readFile(new URL(name, root)));
const analyze = async (name: string, page = 1) => analyzePlanTakeoff(await extractPdfTakeoffInput(
  await read(name), { documentId: `document-${name}`, versionId: `version-${name}`, page },
));
const quantities = (result: Awaited<ReturnType<typeof analyze>>, label: RegExp) =>
  result.measurements.filter((measurement) => label.test(measurement.label)).map((measurement) => measurement.quantity);
const syntheticInput = (textRuns: TakeoffInput['textRuns']): TakeoffInput => ({
  documentId: 'synthetic-document', versionId: 'synthetic-version', page: 1,
  pageSize: { width: 1000, height: 1000, unit: 'pt' }, textRuns,
  vectorPaths: [{
    bounds: { x: .1, y: .1, width: .226771654, height: .17007874 }, closed: true,
    vertices: [{ x: .1, y: .1 }, { x: .326771654, y: .1 }, { x: .326771654, y: .27007874 }, { x: .1, y: .27007874 }],
  }],
});

vi.setConfig({ testTimeout: 15_000 });

describe('intelligent plan takeoff', () => {
  it('extracts located PDF text and vector paths with immutable provenance', async () => {
    const input = await extractPdfTakeoffInput(await read('maison-plain-pied.pdf'), {
      documentId: 'document-a', versionId: 'version-b', page: 1,
    });
    expect(input.pageSize).toMatchObject({ unit: 'pt', width: 1190, height: 842 });
    expect(input.textRuns.some((run) => run.text === 'Séjour')).toBe(true);
    expect(input.vectorPaths?.length).toBeGreaterThanOrEqual(4);
    expect(input.textRuns.every((run) => run.bounds.x >= 0 && run.bounds.y >= 0)).toBe(true);
    const result = await analyzePlanTakeoff(input);
    expect(result.measurements.every((measurement) =>
      measurement.source.documentId === 'document-a' && measurement.source.documentVersionId === 'version-b' &&
      measurement.source.page === 1 && measurement.source.normalizedPoints.length === (measurement.kind === 'length' ? 5 : 4))).toBe(true);
  });

  it('computes room areas, perimeters, volumes and explicit opening counts', async () => {
    const result = await analyze('maison-plain-pied.pdf');
    expect(quantities(result, /^Sol/)).toEqual(expect.arrayContaining([20, 12, 12, 6]));
    expect(quantities(result, /^Volume intérieur/)).toEqual(expect.arrayContaining([50, 30, 30, 15]));
    expect(quantities(result, /^Portes/)).toEqual([1]);
    expect(quantities(result, /^Fenêtres/).toSorted()).toEqual([1, 2]);
    expect(result.measurements.filter((measurement) => measurement.kind === 'area').every((measurement) =>
      measurement.method === 'vector_geometry' || measurement.method === 'derived')).toBe(true);
  });

  it('deducts openings only when dimensions are explicitly tied to a room', async () => {
    const result = await analyze('ouvertures-multiples.pdf');
    const walls = result.measurements.find((measurement) => measurement.label.startsWith('Surface verticale'));
    expect(walls).toMatchObject({ gross: 64.8, deductions: 10.152, net: 54.648, quantity: 54.648 });
    expect(quantities(result, /^Portes/)).toEqual([2]);
    expect(quantities(result, /^Fenêtres/)).toEqual([4]);
  });

  it('uses the nearest explicit scale independently for each drawing zone', async () => {
    const result = await analyze('zones-multi-echelles.pdf');
    expect(quantities(result, /^Sol/).toSorted((a, b) => a - b)).toEqual([12, 48]);
    expect(new Set(result.measurements.map((measurement) => measurement.source.scale?.denominator))).toEqual(new Set([50, 100]));
  });

  it('keeps contradictory quantities blocked and reports their sources', async () => {
    const result = await analyze('cotes-contradictoires.pdf');
    expect(result.contradictions).toHaveLength(1);
    expect(result.contradictions[0].factIds).toHaveLength(2);
    expect(result.measurements.length).toBeGreaterThan(0);
    expect(result.measurements.every((measurement) => measurement.status === 'blocked')).toBe(true);
  });

  it('refuses automatic quantities when scale or vector information is missing', async () => {
    const incomplete = await analyze('plan-incomplet.pdf');
    expect(incomplete.measurements).toHaveLength(0);
    expect(incomplete.missingData.map((missing) => missing.code)).toContain('scale');
    const scanned = await analyze('plan-scanne.pdf');
    expect(scanned.measurements).toHaveLength(0);
    expect(scanned.missingData.map((missing) => missing.code)).toEqual(expect.arrayContaining(['scale', 'vector_geometry']));
  });

  it('preserves type, level and page identity on a multi-page document', async () => {
    const ground = await analyze('maison-etage.pdf', 1);
    const upper = await analyze('maison-etage.pdf', 2);
    expect(quantities(ground, /^Sol/).toSorted((a, b) => a - b)).toEqual([15, 30]);
    expect(quantities(upper, /^Sol/).toSorted((a, b) => a - b)).toEqual([8.75, 14, 14]);
    expect(upper.facts.some((fact) => fact.type === 'level' && fact.value === 'ETAGE 1')).toBe(true);
    expect(upper.measurements.every((measurement) => measurement.source.page === 2)).toBe(true);
  });

  it('measures a triangle and refuses neighboring open and compound paths', async () => {
    const input = await extractPdfTakeoffInput(await read('geometries-piegeuses.pdf'), {
      documentId: 'path-traps', versionId: 'path-traps-v1', page: 1,
    });
    expect(input.vectorPaths).toHaveLength(1);
    const result = await analyzePlanTakeoff(input);
    expect(result.measurements.find((item) => item.label === 'Sol · Atelier')?.quantity).toBeCloseTo(8.587, 2);
    expect(result.measurements.every((item) => item.label.endsWith('Atelier'))).toBe(true);
    expect(result.missingData.map((item) => item.code)).toContain('unsupported_contour');
  });

  it('applies graphics transforms, crop and page rotation before accepting a proven rectangle', async () => {
    const input = await extractPdfTakeoffInput(await read('rectangle-transforme.pdf'), {
      documentId: 'transformed', versionId: 'transformed-v1', page: 1,
    });
    expect(input.pageSize).toMatchObject({ width: 1130, height: 800, unit: 'pt' });
    expect(input.vectorPaths).toHaveLength(1);
    const result = await analyzePlanTakeoff(input);
    expect(result.measurements.find((item) => item.label === 'Sol · Garage')).toMatchObject({ quantity: 18.75, unit: 'm²' });
    expect(result.measurements.every((item) => item.source.normalizedPoints.every((point) =>
      point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1))).toBe(true);
  });

  it('refuses duplicate room labels, exact-matches opening targets and rejects ambiguous heights', async () => {
    const duplicated = await analyze('associations-ambigues.pdf', 1);
    expect(duplicated.measurements).toHaveLength(0);
    expect(duplicated.missingData.map((item) => item.code)).toContain('ambiguous_room_label:chambre-1');

    const prefix = await analyze('associations-ambigues.pdf', 2);
    expect(prefix.measurements.find((item) => item.label === 'Sol · Chambre 1')?.quantity).toBe(12);
    expect(prefix.measurements.some((item) => /^Fenêtres|^Portes/.test(item.label))).toBe(false);
    expect(prefix.measurements.find((item) => item.label.startsWith('Surface verticale'))).toMatchObject({ gross: 35, deductions: 0, net: 35 });

    const heights = await analyze('associations-ambigues.pdf', 3);
    expect(heights.measurements.map((item) => item.label)).toEqual([
      'Sol · Séjour', 'Plafond · Séjour', 'Périmètre intérieur · Séjour',
    ]);
    expect(heights.missingData.some((item) => item.code.startsWith('height_ambiguous:') && item.code.endsWith('-sejour'))).toBe(true);

    const noHeight = await analyze('associations-ambigues.pdf', 4);
    expect(quantities(noHeight, /^Portes/)).toEqual([1]);
    expect(quantities(noHeight, /^Fenêtres/)).toEqual([2]);
    expect(noHeight.measurements.some((item) => item.kind === 'volume' || item.label.startsWith('Surface verticale'))).toBe(false);
    expect(noHeight.missingData.some((item) => item.code.startsWith('height:'))).toBe(true);
  });

  it('refuses a negative wall surface while preserving independent quantities and annotation provenance', async () => {
    const openingBounds = { x: .7, y: .6, width: .25, height: .02 };
    const result = await analyzePlanTakeoff(syntheticInput([
      { text: 'Echelle 1:50', bounds: { x: .05, y: .05, width: .1, height: .02 } },
      { text: 'Salon', bounds: { x: .18, y: .17, width: .05, height: .02 } },
      { text: 'HSP : 0,50 m', bounds: { x: .7, y: .55, width: .1, height: .02 } },
      { text: 'Ouvertures Salon: 2 portes 2,00 x 2,00 m', bounds: openingBounds },
    ]));
    expect(result.measurements.some((item) => item.label.startsWith('Surface verticale'))).toBe(false);
    expect(result.measurements.find((item) => item.label === 'Portes · Salon')).toMatchObject({
      quantity: 2, status: 'proposed', source: { bounds: openingBounds, excerpt: 'Ouvertures Salon: 2 portes 2,00 x 2,00 m' },
    });
    expect(result.measurements.filter((item) => !item.label.startsWith('Surface verticale')).every((item) => item.status === 'proposed')).toBe(true);
    expect(result.contradictions).toContainEqual(expect.objectContaining({
      affectedMeasurementIds: ['synthetic-version-1-salon-walls'],
      message: expect.stringMatching(/déductions.+surface verticale brute/iu),
    }));
  });

  it('preserves literal building-element annotations without inferring structure or dimensions', async () => {
    const annotation = 'Mur porteur existant | Cloison 72/48 | Dalle BA | Plancher bois | Toiture zinc | Gaine technique GT-01 | Ouvrage technique CTA';
    const result = await analyzePlanTakeoff(syntheticInput([
      { text: annotation, bounds: { x: .1, y: .1, width: .8, height: .03 } },
      { text: 'Mur existant sans qualification', bounds: { x: .1, y: .2, width: .3, height: .03 } },
    ]));
    const elements = result.facts.filter((fact) => fact.type === 'element');
    expect(elements.map((fact) => fact.value)).toEqual([
      'Mur porteur', 'Cloison', 'Dalle', 'Plancher', 'Toiture', 'Gaine technique', 'Ouvrage technique',
    ]);
    expect(elements.every((fact) => fact.source.excerpt === annotation && fact.hypotheses.some((value) => /aucune fonction structurelle/iu.test(value)))).toBe(true);
    expect(result.measurements).toHaveLength(0);
  });

  it('keeps element and repeated-cartouche fact identifiers unique by source zone', async () => {
    const pluralAnnotation = 'Murs porteurs | Cloisons | Dalles | Planchers | Toitures | Gaines techniques | Ouvrages techniques';
    const cartouche = 'TYPE : PLAN DE NIVEAU | PLAN N° A-100 | REVISION A | NIVEAU : RDC | UNITE : m';
    const result = await analyzePlanTakeoff(syntheticInput([
      { text: pluralAnnotation, bounds: { x: .1, y: .25, width: .8, height: .03 } },
      { text: 'Dalle zone A', bounds: { x: .1, y: .35, width: .2, height: .03 } },
      { text: 'Dalle zone B', bounds: { x: .6, y: .35, width: .2, height: .03 } },
      { text: cartouche, bounds: { x: .05, y: .02, width: .7, height: .03 } },
      { text: cartouche, bounds: { x: .05, y: .82, width: .7, height: .03 } },
      { text: 'Echelle 1:50', bounds: { x: .8, y: .02, width: .1, height: .03 } },
      { text: 'Echelle 1:50', bounds: { x: .8, y: .82, width: .1, height: .03 } },
    ]));
    const elements = result.facts.filter((fact) => fact.type === 'element');
    expect(elements.map((fact) => fact.value)).toEqual(expect.arrayContaining([
      'Murs porteurs', 'Cloisons', 'Dalles', 'Planchers', 'Toitures', 'Gaines techniques', 'Ouvrages techniques',
    ]));
    const repeatedDalles = elements.filter((fact) => fact.value === 'Dalle');
    expect(repeatedDalles).toHaveLength(2);
    expect(new Set(repeatedDalles.map((fact) => fact.id)).size).toBe(2);
    for (const type of ['document_type', 'plan_number', 'revision', 'level', 'unit', 'scale'] as const) {
      const facts = result.facts.filter((fact) => fact.type === type);
      expect(facts).toHaveLength(2);
      expect(new Set(facts.map((fact) => fact.id)).size).toBe(2);
    }
  });
});
