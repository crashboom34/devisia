import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  AS_OF,
  COMMON,
  LibraryCalculationError,
  breakdown,
  breakdownDetail,
  calculateGraph,
  stalePrice,
  validParameters,
  type CostGraph,
  type GraphCalculation,
  type LibraryErrorCode,
  type Parameters,
} from '../lib/library/calcul';

const PRIVATE: Parameters = {
  mechanismCents: 456,
  minutes: 12,
  hourlyCents: 4600,
  saleCents: 2450,
  priceDate: '2026-12-04',
  source: 'Relevé atelier du 4 décembre',
};

function expectLibraryError(action: () => unknown, code: LibraryErrorCode, componentId?: string) {
  try {
    action();
    throw new Error('Erreur métier attendue.');
  } catch (error) {
    expect(error).toBeInstanceOf(LibraryCalculationError);
    expect(error).toMatchObject({ code, ...(componentId ? { componentId } : {}) });
  }
}

function leafGraph(overrides: Partial<CostGraph> = {}): CostGraph {
  return {
    rootId: 'root',
    nodes: [
      { id: 'root', label: 'Ouvrage', kind: 'assembly', unit: 'u', components: [{ componentId: 'material', quantity: 1, yield: 1, unit: 'u' }] },
      { id: 'material', label: 'Fourniture', kind: 'material', unit: 'u', unitCents: 100 },
    ],
    ...overrides,
  };
}

describe('library parameters and price date', () => {
  it('publishes the immutable common exercise and the fixed reference date', () => {
    expect(AS_OF).toBe('2026-12-14');
    expect(COMMON).toEqual({
      mechanismCents: 480, minutes: 15, hourlyCents: 4600, saleCents: 2500,
      priceDate: '2026-01-15', source: 'Fiche commune EL-01 v1',
    });
    expect(Object.isFrozen(COMMON)).toBe(true);
    expect(validParameters(COMMON)).toBe(true);
    expect(validParameters(PRIVATE)).toBe(true);
  });

  it.each([
    ['missing field', { ...PRIVATE, source: undefined }],
    ['extra field', { ...PRIVATE, note: 'hors contrat' }],
    ['fractional cents', { ...PRIVATE, mechanismCents: 456.5 }],
    ['mechanism lower bound', { ...PRIVATE, mechanismCents: 0 }],
    ['minutes upper bound', { ...PRIVATE, minutes: 481 }],
    ['hourly non-finite', { ...PRIVATE, hourlyCents: Number.POSITIVE_INFINITY }],
    ['sale upper bound', { ...PRIVATE, saleCents: 1_000_001 }],
    ['invalid calendar date', { ...PRIVATE, priceDate: '2026-02-30' }],
    ['future date', { ...PRIVATE, priceDate: '2026-12-15' }],
    ['old unsupported date', { ...PRIVATE, priceDate: '1999-12-31' }],
    ['short source', { ...PRIVATE, source: 'abc' }],
    ['untrimmed source', { ...PRIVATE, source: ' Relevé atelier' }],
    ['multiline source', { ...PRIVATE, source: 'Relevé\natelier' }],
    ['markup source', { ...PRIVATE, source: 'Relevé <atelier>' }],
  ])('rejects invalid parameters: %s', (_label, value) => {
    expect(validParameters(value)).toBe(false);
  });

  it('marks prices older than 180 days without rejecting the exact boundary', () => {
    expect(stalePrice(COMMON)).toBe(true);
    expect(stalePrice({ ...PRIVATE, priceDate: '2026-06-16' })).toBe(true);
    expect(stalePrice({ ...PRIVATE, priceDate: '2026-06-17' })).toBe(false);
    expect(stalePrice(PRIVATE)).toBe(false);
  });
});

describe('EL-01 nested work breakdown', () => {
  it('matches the independent common oracle without intermediate rounding or doubled labour', () => {
    expect(breakdown(COMMON, 21)).toEqual({
      materialCents: 10584,
      laborCents: 24150,
      otherCents: 546,
      costCents: 35280,
      minutes: 315,
    });
  });

  it('matches the private revision oracle', () => {
    expect(breakdown(PRIVATE, 21)).toEqual({
      materialCents: 10080,
      laborCents: 19320,
      otherCents: 546,
      costCents: 29946,
      minutes: 252,
    });
  });

  it('exposes paths and depth while counting the shared fixing once per legitimate placement', () => {
    const detail = breakdownDetail(COMMON, 21);
    expect(detail.maxDepth).toBe(2);
    expect(detail.components).toHaveLength(5);
    expect(detail.components.map((line) => [line.id, line.label])).toEqual([
      ['fixation', 'Fixation'],
      ['fixation', 'Fixation'],
      ['mecanisme', 'Mécanisme'],
      ['pose', 'Pose'],
      ['outillage', 'Petit outillage'],
    ]);
    expect(detail.components.filter((line) => line.id === 'fixation')).toEqual([
      { id: 'fixation', label: 'Fixation', kind: 'material', depth: 2, path: ['EL-01', 'support', 'fixation'], quantity: 21, exactCents: 252, minutes: 0 },
      { id: 'fixation', label: 'Fixation', kind: 'material', depth: 2, path: ['EL-01', 'ensemble-mecanisme', 'fixation'], quantity: 21, exactCents: 252, minutes: 0 },
    ]);
    expect(detail.components.filter((line) => line.kind === 'labor')).toEqual([
      { id: 'pose', label: 'Pose', kind: 'labor', depth: 1, path: ['EL-01', 'pose'], quantity: 21, exactCents: 24150, minutes: 315 },
    ]);
    expect(detail).toMatchObject(breakdown(COMMON, 21));
  });

  it('rounds a half-cent upward once after aggregating the labour type', () => {
    const parameters = { ...PRIVATE, mechanismCents: 1, minutes: 1, hourlyCents: 10 };
    expect(breakdown(parameters, 3)).toEqual({
      materialCents: 75,
      laborCents: 1,
      otherCents: 78,
      costCents: 154,
      minutes: 3,
    });
  });

  it.each([0, -1, 1.5, 10_001, Number.NaN])('rejects an invalid quantity: %s', (quantity) => {
    expectLibraryError(() => breakdown(PRIVATE, quantity), 'INVALID_QUANTITY');
  });

  it('rejects invalid parameters with a typed error', () => {
    expectLibraryError(() => breakdown({ ...PRIVATE, minutes: 0 }, 21), 'INVALID_PARAMETERS');
  });
});

describe('generic bounded cost graph', () => {
  it('aggregates half-cents inside each family before rounding once', () => {
    const graph: CostGraph = {
      rootId: 'root',
      nodes: [
        { id: 'root', label: 'Ouvrage', kind: 'assembly', unit: 'u', components: [
          { componentId: 'm1', quantity: 1, yield: 2, unit: 'u' },
          { componentId: 'm2', quantity: 1, yield: 2, unit: 'u' },
          { componentId: 'l1', quantity: 1, yield: 1, unit: 'u' },
          { componentId: 'l2', quantity: 1, yield: 1, unit: 'u' },
          { componentId: 'o1', quantity: 1, yield: 2, unit: 'u' },
          { componentId: 'o2', quantity: 1, yield: 2, unit: 'u' },
        ] },
        { id: 'm1', label: 'Matière 1', kind: 'material', unit: 'u', unitCents: 1 },
        { id: 'm2', label: 'Matière 2', kind: 'material', unit: 'u', unitCents: 1 },
        { id: 'l1', label: 'Pose 1', kind: 'labor', unit: 'u', minutes: 3, hourlyCents: 10 },
        { id: 'l2', label: 'Pose 2', kind: 'labor', unit: 'u', minutes: 3, hourlyCents: 10 },
        { id: 'o1', label: 'Autre 1', kind: 'other', unit: 'u', unitCents: 1 },
        { id: 'o2', label: 'Autre 2', kind: 'other', unit: 'u', unitCents: 1 },
      ],
    };
    expect(calculateGraph(graph, 1)).toMatchObject({ materialCents: 1, laborCents: 1, otherCents: 1, costCents: 3, minutes: 6 });
  });

  it('allows one definition shared through two distinct parents and counts both placements', () => {
    const graph: CostGraph = {
      rootId: 'root',
      nodes: [
        { id: 'root', label: 'Root', kind: 'assembly', unit: 'u', components: [
          { componentId: 'left', quantity: 1, yield: 1, unit: 'u' },
          { componentId: 'right', quantity: 1, yield: 1, unit: 'u' },
        ] },
        { id: 'left', label: 'Left', kind: 'assembly', unit: 'u', components: [{ componentId: 'shared', quantity: 1, yield: 1, unit: 'u' }] },
        { id: 'right', label: 'Right', kind: 'assembly', unit: 'u', components: [{ componentId: 'shared', quantity: 1, yield: 1, unit: 'u' }] },
        { id: 'shared', label: 'Shared', kind: 'material', unit: 'u', unitCents: 12 },
      ],
    };
    expect(calculateGraph(graph, 21)).toMatchObject({ materialCents: 504, laborCents: 0, otherCents: 0, costCents: 504, maxDepth: 2 });
  });

  it('refuses a duplicate direct reference instead of silently doubling it', () => {
    const graph = leafGraph({
      nodes: [
        { id: 'root', label: 'Root', kind: 'assembly', unit: 'u', components: [
          { componentId: 'material', quantity: 1, yield: 1, unit: 'u' },
          { componentId: 'material', quantity: 2, yield: 1, unit: 'u' },
        ] },
        { id: 'material', label: 'Material', kind: 'material', unit: 'u', unitCents: 100 },
      ],
    });
    expectLibraryError(() => calculateGraph(graph, 1), 'DUPLICATE_REFERENCE', 'material');
  });

  it('reports a missing component with its parent path', () => {
    const graph = leafGraph({
      nodes: [{ id: 'root', label: 'Root', kind: 'assembly', unit: 'u', components: [{ componentId: 'missing', quantity: 1, yield: 1, unit: 'u' }] }],
    });
    expectLibraryError(() => calculateGraph(graph, 1), 'MISSING_COMPONENT', 'missing');
  });

  it('refuses cycles with the repeated component in the path', () => {
    const graph: CostGraph = {
      rootId: 'a',
      nodes: [
        { id: 'a', label: 'A', kind: 'assembly', unit: 'u', components: [{ componentId: 'b', quantity: 1, yield: 1, unit: 'u' }] },
        { id: 'b', label: 'B', kind: 'assembly', unit: 'u', components: [{ componentId: 'a', quantity: 1, yield: 1, unit: 'u' }] },
      ],
    };
    expectLibraryError(() => calculateGraph(graph, 1), 'CYCLE', 'a');
  });

  it('bounds graph depth', () => {
    const nodes: CostGraph['nodes'] = Array.from({ length: 18 }, (_, index) => index === 17
      ? { id: `n${index}`, label: `N${index}`, kind: 'material' as const, unit: 'u' as const, unitCents: 1 }
      : { id: `n${index}`, label: `N${index}`, kind: 'assembly' as const, unit: 'u' as const, components: [{ componentId: `n${index + 1}`, quantity: 1, yield: 1, unit: 'u' as const }] });
    expectLibraryError(() => calculateGraph({ rootId: 'n0', nodes }, 1), 'DEPTH_EXCEEDED', 'n17');
  });

  it('rejects unit mismatch, non-positive yield and non-finite factors', () => {
    const mismatch = leafGraph({ nodes: [
      { id: 'root', label: 'Root', kind: 'assembly', unit: 'u', components: [{ componentId: 'material', quantity: 1, yield: 1, unit: 'm²' }] },
      { id: 'material', label: 'Material', kind: 'material', unit: 'u', unitCents: 1 },
    ] });
    expectLibraryError(() => calculateGraph(mismatch, 1), 'UNIT_MISMATCH', 'material');
    const badYield = leafGraph({ nodes: [
      { id: 'root', label: 'Root', kind: 'assembly', unit: 'u', components: [{ componentId: 'material', quantity: 1, yield: 0, unit: 'u' }] },
      { id: 'material', label: 'Material', kind: 'material', unit: 'u', unitCents: 1 },
    ] });
    expectLibraryError(() => calculateGraph(badYield, 1), 'INVALID_YIELD', 'material');
    const nonFinite = leafGraph({ nodes: [
      { id: 'root', label: 'Root', kind: 'assembly', unit: 'u', components: [{ componentId: 'material', quantity: Number.NaN, yield: 1, unit: 'u' }] },
      { id: 'material', label: 'Material', kind: 'material', unit: 'u', unitCents: 1 },
    ] });
    expectLibraryError(() => calculateGraph(nonFinite, 1), 'NON_FINITE', 'material');
  });

  it('rejects duplicate nodes, a non-assembly root and out-of-range leaf values', () => {
    const duplicate = leafGraph({ nodes: [
      { id: 'root', label: 'Root', kind: 'assembly', unit: 'u', components: [] },
      { id: 'root', label: 'Other', kind: 'assembly', unit: 'u', components: [] },
    ] });
    expectLibraryError(() => calculateGraph(duplicate, 1), 'INVALID_GRAPH', 'root');
    expectLibraryError(() => calculateGraph({ rootId: 'material', nodes: [{ id: 'material', label: 'Material', kind: 'material', unit: 'u', unitCents: 1 }] }, 1), 'INVALID_GRAPH', 'material');
    expectLibraryError(() => calculateGraph(leafGraph({ nodes: [
      { id: 'root', label: 'Root', kind: 'assembly', unit: 'u', components: [{ componentId: 'material', quantity: 1, yield: 1, unit: 'u' }] },
      { id: 'material', label: 'Material', kind: 'material', unit: 'u', unitCents: 1_000_001 },
    ] }), 1), 'OUT_OF_RANGE', 'material');
  });
});

describe('public calculation types', () => {
  it('keeps the mandatory result and detailed UI contract explicit', () => {
    expectTypeOf(breakdown).returns.toEqualTypeOf<{ materialCents: number; laborCents: number; otherCents: number; costCents: number; minutes: number }>();
    expectTypeOf(breakdownDetail).returns.toEqualTypeOf<GraphCalculation>();
  });
});

it('borne les occurrences d’un petit graphe très partagé avant de développer tout le détail', () => {
  const edge = (componentId: string) => ({ componentId, quantity: 1, yield: 1, unit: 'u' as const });
  const children = (n: number) => [edge('A' + n), edge('B' + n)];
  const nodes: CostGraph['nodes'][number][] = [
    { id: 'root', label: 'Lot', unit: 'u', kind: 'assembly', components: children(1) },
    { id: 'piece', label: 'Pièce', unit: 'u', kind: 'material', unitCents: 25 },
  ];
  for (let i = 1; i <= 11; i++) {
    for (const prefix of ['A', 'B']) {
      nodes.push({ id: prefix + i, label: 'Ensemble', unit: 'u', kind: 'assembly',
        components: i === 11 ? [edge('piece')] : children(i + 1) });
    }
  }
  expectLibraryError(() => calculateGraph({ rootId: 'root', nodes }, 1), 'OUT_OF_RANGE');
});

it('compte les points Unicode comme PostgreSQL et refuse les sources invisibles ou non transmissibles', () => {
  const valid = (source: string) => validParameters({ ...PRIVATE, source });
  expect(valid('🔧'.repeat(3))).toBe(false);
  expect(valid('🔧'.repeat(4))).toBe(true);
  expect(valid('🔧'.repeat(100))).toBe(true);
  expect(valid('🔧'.repeat(101))).toBe(false);
  for (const control of ['\u0001', '\u007f', '\u0081', '\u009f', '\u2028', '\u2029', '\ud800', '\udfff']) {
    expect(valid('Vis' + control + 'no 4')).toBe(false);
  }
  for (const sep of ['\u00a0', '\u2028', '\ufeff', '\u3000', '\u2003', '\u202f']) {
    expect(valid(sep + 'Fiche')).toBe(false);
    expect(valid('Fiche' + sep)).toBe(false);
  }
  expect(valid('Lot\u00a0A')).toBe(true);
});
