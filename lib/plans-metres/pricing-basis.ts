export interface PricingBasisInput {
  wastePercent?: number;
  packSize?: number;
  unitsPerHour?: number;
}

export type PricingBasisInputs = Record<string, PricingBasisInput>;
export type PricingBasisInputField = keyof PricingBasisInput;

export interface PricingBasisIssue {
  field: PricingBasisInputField;
  code: 'out_of_range' | 'precision' | 'not_finite' | 'waste_required';
  severity: 'error' | 'missing';
  message: string;
}

export interface PricingBasisCalculation {
  measuredQuantity: number;
  quantityWithWaste: number | null;
  purchaseQuantity: number | null;
  packCount: number | null;
  laborHours: number | null;
  issues: PricingBasisIssue[];
}

export interface PricingBasisDraftV1 {
  schemaVersion: 1;
  selectedMeasurementIds: string[];
  pricingInputs: PricingBasisInputs;
}

const SCALE = 1_000_000;
const SCALE_BIGINT = BigInt(1_000_000);
const ONE_HUNDRED_SCALED = BigInt(100) * SCALE_BIGINT;

function decimalPlaces(value: number) {
  const [coefficient, exponentText] = value.toString().toLowerCase().split('e');
  const fractionLength = coefficient.split('.')[1]?.length ?? 0;
  const exponent = Number(exponentText ?? 0);
  return Math.max(0, fractionLength - exponent);
}

function toScaled(value: number) {
  return BigInt(Math.round(value * SCALE));
}

function divideRounded(numerator: bigint, denominator: bigint) {
  return (numerator + denominator / BigInt(2)) / denominator;
}

function divideCeiling(numerator: bigint, denominator: bigint) {
  return (numerator + denominator - BigInt(1)) / denominator;
}

function fromScaled(value: bigint) {
  return Number(value) / SCALE;
}

function validateInputField(field: PricingBasisInputField, value: number | undefined): PricingBasisIssue[] {
  if (value === undefined) return [];
  if (!Number.isFinite(value)) return [{ field, code: 'not_finite', severity: 'error', message: 'Valeur numérique invalide.' }];
  if (decimalPlaces(value) > 6) return [{ field, code: 'precision', severity: 'error', message: 'Six décimales maximum.' }];
  if (field === 'wastePercent' && (value < 0 || value > 100)) {
    return [{ field, code: 'out_of_range', severity: 'error', message: 'Les pertes doivent être comprises entre 0 et 100 %.' }];
  }
  if (field !== 'wastePercent' && (value <= 0 || value > 1_000_000)) {
    return [{ field, code: 'out_of_range', severity: 'error', message: 'La valeur doit être supérieure à 0 et inférieure ou égale à 1 000 000.' }];
  }
  return [];
}

export function validatePricingBasisInput(input: PricingBasisInput): PricingBasisIssue[] {
  const issues = (['wastePercent', 'packSize', 'unitsPerHour'] as const)
    .flatMap((field) => validateInputField(field, input[field]));
  if (input.packSize !== undefined && input.wastePercent === undefined) issues.push({
    field: 'wastePercent', code: 'waste_required', severity: 'missing',
    message: 'Renseignez les pertes, même à 0 %, pour calculer la quantité à acheter.',
  });
  return issues;
}

export function calculatePricingBasis(quantity: number, input: PricingBasisInput): PricingBasisCalculation {
  if (!Number.isFinite(quantity) || quantity < 0 || decimalPlaces(quantity) > 6 || quantity > 9_000_000_000) {
    throw new RangeError('La quantité mesurée doit être positive, finie et limitée à six décimales.');
  }
  const issues = validatePricingBasisInput(input);
  const hasError = (field: PricingBasisInputField) => issues.some((issue) => issue.field === field && issue.severity === 'error');
  const quantityScaled = toScaled(quantity);
  let quantityWithWaste: number | null = null;
  let purchaseQuantity: number | null = null;
  let packCount: number | null = null;
  let laborHours: number | null = null;

  if (input.wastePercent !== undefined && !hasError('wastePercent')) {
    const wasteScaled = toScaled(input.wastePercent);
    const purchaseNumerator = quantityScaled * (ONE_HUNDRED_SCALED + wasteScaled);
    const withWasteScaled = divideRounded(purchaseNumerator, ONE_HUNDRED_SCALED);
    quantityWithWaste = fromScaled(withWasteScaled);
    if (input.packSize === undefined) {
      purchaseQuantity = quantityWithWaste;
    } else if (!hasError('packSize')) {
      const packScaled = toScaled(input.packSize);
      const packs = divideCeiling(purchaseNumerator, ONE_HUNDRED_SCALED * packScaled);
      packCount = Number(packs);
      purchaseQuantity = fromScaled(packs * packScaled);
    }
  }

  if (input.unitsPerHour !== undefined && !hasError('unitsPerHour')) {
    const rateScaled = toScaled(input.unitsPerHour);
    laborHours = fromScaled(divideRounded(quantityScaled * SCALE_BIGINT, rateScaled));
  }

  return { measuredQuantity: quantity, quantityWithWaste, purchaseQuantity, packCount, laborHours, issues };
}

export function setPricingBasisInput(
  current: PricingBasisInputs,
  measurementId: string,
  field: PricingBasisInputField,
  value: number | undefined,
): PricingBasisInputs {
  const nextLine = { ...(current[measurementId] ?? {}) };
  if (value === undefined) delete nextLine[field];
  else nextLine[field] = value;
  const next = { ...current };
  if (Object.keys(nextLine).length) next[measurementId] = nextLine;
  else delete next[measurementId];
  return next;
}

export function buildPricingBasisDraft(selectedMeasurementIds: readonly string[], inputs: PricingBasisInputs): PricingBasisDraftV1 {
  const uniqueIds = Array.from(new Set(selectedMeasurementIds));
  return {
    schemaVersion: 1,
    selectedMeasurementIds: uniqueIds,
    pricingInputs: Object.fromEntries(uniqueIds.flatMap((id) => inputs[id] ? [[id, { ...inputs[id] }]] : [])),
  };
}

export function preparePricingInputsForQuoteProposal(draft: PricingBasisDraftV1): PricingBasisInputs {
  return Object.fromEntries(draft.selectedMeasurementIds.flatMap((id) =>
    draft.pricingInputs[id] ? [[id, { ...draft.pricingInputs[id] }]] : []));
}
