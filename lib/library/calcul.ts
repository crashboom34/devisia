export type Parameters = {
  mechanismCents: number;
  minutes: number;
  hourlyCents: number;
  saleCents: number;
  priceDate: string;
  source: string;
};

export const AS_OF = '2026-12-14' as const;
export const COMMON: Readonly<Parameters> = Object.freeze({
  mechanismCents: 480,
  minutes: 15,
  hourlyCents: 4600,
  saleCents: 2500,
  priceDate: '2026-01-15',
  source: 'Fiche commune EL-01 v1',
});

export type LibraryErrorCode =
  | 'INVALID_PARAMETERS'
  | 'INVALID_QUANTITY'
  | 'INVALID_GRAPH'
  | 'MISSING_COMPONENT'
  | 'DUPLICATE_REFERENCE'
  | 'CYCLE'
  | 'DEPTH_EXCEEDED'
  | 'UNIT_MISMATCH'
  | 'INVALID_YIELD'
  | 'NON_FINITE'
  | 'OUT_OF_RANGE'
  | 'ARITHMETIC_OVERFLOW';

export class LibraryCalculationError extends Error {
  constructor(
    public readonly code: LibraryErrorCode,
    message: string,
    public readonly componentId: string | null = null,
    public readonly path: readonly string[] = [],
  ) {
    super(message);
    this.name = 'LibraryCalculationError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export type GraphUnit = 'u' | 'm²' | 'm' | 'h';
export type GraphReference = {
  componentId: string;
  quantity: number;
  yield: number;
  unit: GraphUnit;
};
export type AssemblyNode = {
  id: string;
  label: string;
  kind: 'assembly';
  unit: GraphUnit;
  components: readonly GraphReference[];
};
export type MaterialNode = {
  id: string;
  label: string;
  kind: 'material';
  unit: GraphUnit;
  unitCents: number;
};
export type LaborNode = {
  id: string;
  label: string;
  kind: 'labor';
  unit: GraphUnit;
  minutes: number;
  hourlyCents: number;
};
export type OtherNode = {
  id: string;
  label: string;
  kind: 'other';
  unit: GraphUnit;
  unitCents: number;
};
export type GraphNode = AssemblyNode | MaterialNode | LaborNode | OtherNode;
export type CostGraph = { rootId: string; nodes: readonly GraphNode[] };

export type GraphComponentDetail = {
  id: string;
  label: string;
  kind: 'material' | 'labor' | 'other';
  depth: number;
  path: readonly string[];
  quantity: number;
  exactCents: number;
  minutes: number;
};

export type GraphCalculation = {
  materialCents: number;
  laborCents: number;
  otherCents: number;
  costCents: number;
  minutes: number;
  maxDepth: number;
  components: readonly GraphComponentDetail[];
};

const PARAMETER_KEYS = ['mechanismCents', 'minutes', 'hourlyCents', 'saleCents', 'priceDate', 'source'] as const;
const GRAPH_KEYS = ['rootId', 'nodes'] as const;
const REFERENCE_KEYS = ['componentId', 'quantity', 'yield', 'unit'] as const;
const ASSEMBLY_KEYS = ['id', 'label', 'kind', 'unit', 'components'] as const;
const MATERIAL_KEYS = ['id', 'label', 'kind', 'unit', 'unitCents'] as const;
const LABOR_KEYS = ['id', 'label', 'kind', 'unit', 'minutes', 'hourlyCents'] as const;
const OTHER_KEYS = ['id', 'label', 'kind', 'unit', 'unitCents'] as const;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const UNITS: readonly GraphUnit[] = ['u', 'm²', 'm', 'h'];
const MAX_NODES = 256;
const MAX_COMPONENTS = 32;
const MAX_DEPTH = 16;
// A shared subtree can occur on many paths even if the distinct node count is small.
const MAX_VISITS = 4096;
const MAX_FACTOR = 1_000_000;
const MAX_DECIMALS = 6;
const MAX_QUANTITY = 10_000;
const MAX_UNIT_CENTS = 1_000_000;
const MAX_MINUTES = 480;
const MAX_HOURLY_CENTS = 100_000;
const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);

type Fraction = { numerator: bigint; denominator: bigint };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value).sort();
  const sortedExpected = [...expected].sort();
  return keys.length === sortedExpected.length && keys.every((key, index) => key === sortedExpected[index]);
}

function safeInteger(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
}

function safeText(value: unknown, minimum: number, maximum: number, forbidMarkup = false): value is string {
  // PostgreSQL length(text) counts Unicode code points, not UTF-16 code units.
  if (typeof value !== 'string' || value.length > maximum * 2 || /[\ud800-\udfff]/u.test(value)) return false;
  const length = Array.from(value).length;
  return value === value.trim()
    && length >= minimum
    && length <= maximum
    && !CONTROL_CHARACTERS.test(value)
    && (!forbidMarkup || !/[<>]/u.test(value));
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf())
    && parsed.toISOString().slice(0, 10) === value
    && value >= '2000-01-01'
    && value <= AS_OF;
}

export function validParameters(value: unknown): value is Parameters {
  if (!isRecord(value) || !hasExactKeys(value, PARAMETER_KEYS)) return false;
  return safeInteger(value.mechanismCents, 1, 1_000_000)
    && safeInteger(value.minutes, 1, 480)
    && safeInteger(value.hourlyCents, 1, 100_000)
    && safeInteger(value.saleCents, 1, 1_000_000)
    && validDate(value.priceDate)
    && safeText(value.source, 4, 100, true);
}

function parametersError(): LibraryCalculationError {
  return new LibraryCalculationError('INVALID_PARAMETERS', 'Paramètres de l’ouvrage invalides.');
}

export function stalePrice(parameters: Parameters): boolean {
  if (!validParameters(parameters)) throw parametersError();
  const ageDays = (Date.parse(`${AS_OF}T00:00:00.000Z`) - Date.parse(`${parameters.priceDate}T00:00:00.000Z`)) / 86_400_000;
  return ageDays > 180;
}

function absolute(value: bigint): bigint {
  return value < ZERO ? -value : value;
}

function greatestCommonDivisor(left: bigint, right: bigint): bigint {
  let a = absolute(left);
  let b = absolute(right);
  while (b !== ZERO) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }
  return a === ZERO ? ONE : a;
}

function fraction(numerator: bigint, denominator: bigint = ONE): Fraction {
  if (denominator === ZERO) throw new LibraryCalculationError('INVALID_YIELD', 'Rendement nul.');
  const sign = denominator < ZERO ? -ONE : ONE;
  const divisor = greatestCommonDivisor(numerator, denominator);
  return { numerator: (numerator / divisor) * sign, denominator: absolute(denominator / divisor) };
}

function add(left: Fraction, right: Fraction): Fraction {
  return fraction(
    left.numerator * right.denominator + right.numerator * left.denominator,
    left.denominator * right.denominator,
  );
}

function multiply(left: Fraction, right: Fraction): Fraction {
  return fraction(left.numerator * right.numerator, left.denominator * right.denominator);
}

function divide(left: Fraction, right: Fraction): Fraction {
  return fraction(left.numerator * right.denominator, left.denominator * right.numerator);
}

function decimalPlaces(value: number): number {
  const [coefficient, exponentText] = value.toString().toLowerCase().split('e');
  const fractionLength = coefficient.split('.')[1]?.length ?? 0;
  const exponent = Number(exponentText ?? 0);
  return Math.max(0, fractionLength - exponent);
}

function decimalFraction(value: number): Fraction {
  const places = decimalPlaces(value);
  const scale = 10 ** places;
  return fraction(BigInt(Math.round(value * scale)), BigInt(scale));
}

function roundHalfUp(value: Fraction): bigint {
  if (value.numerator < ZERO) throw new LibraryCalculationError('ARITHMETIC_OVERFLOW', 'Coût négatif inattendu.');
  return (TWO * value.numerator + value.denominator) / (TWO * value.denominator);
}

function safeNumber(value: bigint, code: LibraryErrorCode, message: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new LibraryCalculationError(code, message);
  return number;
}

function fractionNumber(value: Fraction, componentId: string | null, path: readonly string[]): number {
  const number = Number(value.numerator) / Number(value.denominator);
  if (!Number.isFinite(number) || Math.abs(number) > Number.MAX_SAFE_INTEGER) {
    throw new LibraryCalculationError('ARITHMETIC_OVERFLOW', 'Valeur détaillée hors limites.', componentId, path);
  }
  return number;
}

function isUnit(value: unknown): value is GraphUnit {
  return typeof value === 'string' && (UNITS as readonly string[]).includes(value);
}

function graphError(
  code: LibraryErrorCode,
  message: string,
  componentId: string | null = null,
  path: readonly string[] = [],
): LibraryCalculationError {
  return new LibraryCalculationError(code, message, componentId, path);
}

function validateIdentity(value: Record<string, unknown>): value is Record<string, unknown> & { id: string; label: string; unit: GraphUnit } {
  return typeof value.id === 'string'
    && ID_PATTERN.test(value.id)
    && safeText(value.label, 1, 100)
    && isUnit(value.unit);
}

function validateLeafNumber(
  value: unknown,
  maximum: number,
  componentId: string,
  fieldLabel: string,
): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw graphError('NON_FINITE', `${fieldLabel} non fini.`, componentId, [componentId]);
  }
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw graphError('OUT_OF_RANGE', `${fieldLabel} hors limites.`, componentId, [componentId]);
  }
}

function validateGraphNode(value: unknown): asserts value is GraphNode {
  if (!isRecord(value) || !validateIdentity(value) || typeof value.kind !== 'string') {
    throw graphError('INVALID_GRAPH', 'Composant du graphe invalide.', isRecord(value) && typeof value.id === 'string' ? value.id : null);
  }
  if (value.kind === 'assembly') {
    if (!hasExactKeys(value, ASSEMBLY_KEYS) || !Array.isArray(value.components)
      || value.components.length < 1 || value.components.length > MAX_COMPONENTS) {
      throw graphError('INVALID_GRAPH', 'Sous-ensemble invalide.', value.id, [value.id]);
    }
    return;
  }
  if (value.kind === 'material' || value.kind === 'other') {
    const expected = value.kind === 'material' ? MATERIAL_KEYS : OTHER_KEYS;
    if (!hasExactKeys(value, expected)) throw graphError('INVALID_GRAPH', 'Poste de coût invalide.', value.id, [value.id]);
    validateLeafNumber(value.unitCents, MAX_UNIT_CENTS, value.id, 'Coût unitaire');
    return;
  }
  if (value.kind === 'labor') {
    if (!hasExactKeys(value, LABOR_KEYS)) throw graphError('INVALID_GRAPH', 'Poste de main-d’œuvre invalide.', value.id, [value.id]);
    validateLeafNumber(value.minutes, MAX_MINUTES, value.id, 'Temps de pose');
    validateLeafNumber(value.hourlyCents, MAX_HOURLY_CENTS, value.id, 'Coût horaire');
    return;
  }
  throw graphError('INVALID_GRAPH', 'Type de composant inconnu.', value.id, [value.id]);
}

function validateReference(value: unknown, parentPath: readonly string[]): asserts value is GraphReference {
  const componentId = isRecord(value) && typeof value.componentId === 'string' ? value.componentId : null;
  const path = componentId === null ? parentPath : [...parentPath, componentId];
  if (!isRecord(value) || !hasExactKeys(value, REFERENCE_KEYS) || componentId === null || !ID_PATTERN.test(componentId) || !isUnit(value.unit)) {
    throw graphError('INVALID_GRAPH', 'Référence de composant invalide.', componentId, path);
  }
  const rawQuantity = value.quantity;
  const rawYield = value.yield;
  for (const [field, raw] of [['quantity', rawQuantity], ['yield', rawYield]] as const) {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      throw graphError('NON_FINITE', `${field === 'quantity' ? 'Quantité' : 'Rendement'} non fini.`, componentId, path);
    }
  }
  if (typeof rawQuantity !== 'number' || typeof rawYield !== 'number') {
    throw graphError('NON_FINITE', 'Facteur de composant non numérique.', componentId, path);
  }
  if (rawYield <= 0) throw graphError('INVALID_YIELD', 'Le rendement doit être positif.', componentId, path);
  if (rawQuantity <= 0 || rawQuantity > MAX_FACTOR || rawYield > MAX_FACTOR
    || decimalPlaces(rawQuantity) > MAX_DECIMALS || decimalPlaces(rawYield) > MAX_DECIMALS) {
    throw graphError('OUT_OF_RANGE', 'Facteur de composant hors limites.', componentId, path);
  }
}

export function calculateGraph(graph: CostGraph, quantity: number): GraphCalculation {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    throw graphError('INVALID_QUANTITY', 'La quantité doit être un entier de 1 à 10 000.');
  }
  if (!isRecord(graph) || !hasExactKeys(graph, GRAPH_KEYS)
    || typeof graph.rootId !== 'string' || !ID_PATTERN.test(graph.rootId)
    || !Array.isArray(graph.nodes) || graph.nodes.length < 1 || graph.nodes.length > MAX_NODES) {
    throw graphError('INVALID_GRAPH', 'Graphe d’ouvrage invalide.');
  }
  const nodes = new Map<string, GraphNode>();
  for (const rawNode of graph.nodes as readonly unknown[]) {
    validateGraphNode(rawNode);
    if (nodes.has(rawNode.id)) throw graphError('INVALID_GRAPH', 'Identifiant de composant dupliqué.', rawNode.id, [rawNode.id]);
    nodes.set(rawNode.id, rawNode);
  }
  const root = nodes.get(graph.rootId);
  if (root === undefined || root.kind !== 'assembly') {
    throw graphError('INVALID_GRAPH', 'La racine doit être un sous-ensemble.', graph.rootId, [graph.rootId]);
  }

  let material = fraction(ZERO);
  let labor = fraction(ZERO);
  let other = fraction(ZERO);
  let minutes = fraction(ZERO);
  let maxDepth = 0;
  let visits = 0;
  const details: GraphComponentDetail[] = [];
  const reached = new Set<string>();

  const visit = (node: GraphNode, effectiveQuantity: Fraction, depth: number, path: readonly string[], ancestors: ReadonlySet<string>): void => {
    if (++visits > MAX_VISITS) throw graphError('OUT_OF_RANGE', 'Détail de composition trop volumineux.', node.id, path);
    if (depth > MAX_DEPTH) throw graphError('DEPTH_EXCEEDED', 'Profondeur maximale du graphe dépassée.', node.id, path);
    if (ancestors.has(node.id)) throw graphError('CYCLE', 'Cycle détecté dans la composition.', node.id, path);
    reached.add(node.id);
    maxDepth = Math.max(maxDepth, depth);
    if (node.kind === 'assembly') {
      const directReferences = new Set<string>();
      const nextAncestors = new Set(ancestors);
      nextAncestors.add(node.id);
      for (const rawReference of node.components as readonly unknown[]) {
        validateReference(rawReference, path);
        if (directReferences.has(rawReference.componentId)) {
          throw graphError('DUPLICATE_REFERENCE', 'Composant référencé deux fois directement.', rawReference.componentId, [...path, rawReference.componentId]);
        }
        directReferences.add(rawReference.componentId);
        const child = nodes.get(rawReference.componentId);
        const childPath = [...path, rawReference.componentId];
        if (child === undefined) throw graphError('MISSING_COMPONENT', 'Composant référencé absent.', rawReference.componentId, childPath);
        if (rawReference.unit !== child.unit) throw graphError('UNIT_MISMATCH', 'Unité du composant incompatible.', child.id, childPath);
        const childQuantity = divide(
          multiply(effectiveQuantity, decimalFraction(rawReference.quantity)),
          decimalFraction(rawReference.yield),
        );
        visit(child, childQuantity, depth + 1, childPath, nextAncestors);
      }
      return;
    }

    const detailQuantity = fractionNumber(effectiveQuantity, node.id, path);
    let exactCost = fraction(ZERO);
    let exactMinutes = fraction(ZERO);
    if (node.kind === 'material') {
      exactCost = multiply(effectiveQuantity, fraction(BigInt(node.unitCents)));
      material = add(material, exactCost);
    } else if (node.kind === 'other') {
      exactCost = multiply(effectiveQuantity, fraction(BigInt(node.unitCents)));
      other = add(other, exactCost);
    } else {
      exactMinutes = multiply(effectiveQuantity, fraction(BigInt(node.minutes)));
      exactCost = divide(multiply(exactMinutes, fraction(BigInt(node.hourlyCents))), fraction(BigInt(60)));
      minutes = add(minutes, exactMinutes);
      labor = add(labor, exactCost);
    }
    details.push({
      id: node.id,
      label: node.label,
      kind: node.kind,
      depth,
      path: [...path],
      quantity: detailQuantity,
      exactCents: fractionNumber(exactCost, node.id, path),
      minutes: fractionNumber(exactMinutes, node.id, path),
    });
  };

  visit(root, fraction(BigInt(quantity)), 0, [root.id], new Set<string>());
  if (reached.size !== nodes.size) throw graphError('INVALID_GRAPH', 'Le graphe contient des composants inaccessibles.');
  const materialCents = safeNumber(roundHalfUp(material), 'ARITHMETIC_OVERFLOW', 'Total matière hors limites.');
  const laborCents = safeNumber(roundHalfUp(labor), 'ARITHMETIC_OVERFLOW', 'Total main-d’œuvre hors limites.');
  const otherCents = safeNumber(roundHalfUp(other), 'ARITHMETIC_OVERFLOW', 'Total autres coûts hors limites.');
  const costCents = materialCents + laborCents + otherCents;
  if (!Number.isSafeInteger(costCents)) throw graphError('ARITHMETIC_OVERFLOW', 'Coût total hors limites.');
  return {
    materialCents,
    laborCents,
    otherCents,
    costCents,
    minutes: fractionNumber(minutes, null, [root.id]),
    maxDepth,
    components: details,
  };
}

function workGraph(parameters: Parameters): CostGraph {
  return {
    rootId: 'EL-01',
    nodes: [
      { id: 'EL-01', label: 'Interrupteur encastré posé', kind: 'assembly', unit: 'u', components: [
        { componentId: 'support', quantity: 1, yield: 1, unit: 'u' },
        { componentId: 'ensemble-mecanisme', quantity: 1, yield: 1, unit: 'u' },
        { componentId: 'pose', quantity: 1, yield: 1, unit: 'u' },
        { componentId: 'outillage', quantity: 1, yield: 1, unit: 'u' },
      ] },
      { id: 'support', label: 'Sous-ensemble support', kind: 'assembly', unit: 'u', components: [
        { componentId: 'fixation', quantity: 1, yield: 1, unit: 'u' },
      ] },
      { id: 'ensemble-mecanisme', label: 'Ensemble mécanisme', kind: 'assembly', unit: 'u', components: [
        { componentId: 'fixation', quantity: 1, yield: 1, unit: 'u' },
        { componentId: 'mecanisme', quantity: 1, yield: 1, unit: 'u' },
      ] },
      { id: 'fixation', label: 'Fixation', kind: 'material', unit: 'u', unitCents: 12 },
      { id: 'mecanisme', label: 'Mécanisme', kind: 'material', unit: 'u', unitCents: parameters.mechanismCents },
      { id: 'pose', label: 'Pose', kind: 'labor', unit: 'u', minutes: parameters.minutes, hourlyCents: parameters.hourlyCents },
      { id: 'outillage', label: 'Petit outillage', kind: 'other', unit: 'u', unitCents: 26 },
    ],
  };
}

export function breakdownDetail(parameters: Parameters, quantity: number): GraphCalculation {
  if (!validParameters(parameters)) throw parametersError();
  return calculateGraph(workGraph(parameters), quantity);
}

export function breakdown(parameters: Parameters, quantity: number): {
  materialCents: number;
  laborCents: number;
  otherCents: number;
  costCents: number;
  minutes: number;
} {
  const detail = breakdownDetail(parameters, quantity);
  return {
    materialCents: detail.materialCents,
    laborCents: detail.laborCents,
    otherCents: detail.otherCents,
    costCents: detail.costCents,
    minutes: detail.minutes,
  };
}
