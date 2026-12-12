import {
  calculatePricingBasis,
  type PricingBasisInputs,
} from './pricing-basis';

export interface PurchaseMeasurement {
  id: string;
  label: string;
  lot?: string;
  quantity: number;
  unit: string;
}

export type PurchasePriceBasis = 'purchase_unit' | 'pack';
export type PurchasePriceSourceKind =
  | 'manual'
  | 'quote_cost_item'
  | 'job_cost_entry'
  | 'organization_catalog'
  | 'supplier_quote';

export interface PurchasePriceProvenance {
  kind: PurchasePriceSourceKind;
  /** Human-readable source, for example "Catalogue interne" or a quote filename. */
  label: string;
  reference?: string;
  observedAt?: string;
}

export interface PurchaseVendorProvenance {
  name: string;
  reference?: string;
}

export interface PurchasePriceInput {
  /** Integer cents, excluding tax. Decimal euro values are deliberately rejected. */
  priceHtCents: number;
  basis: PurchasePriceBasis;
  provenance: PurchasePriceProvenance;
  vendor?: PurchaseVendorProvenance;
}

export type PurchasePriceInputs = Record<string, PurchasePriceInput | undefined>;

export type PurchasePricingStatus =
  | 'priced'
  | 'missing_price'
  | 'invalid_price'
  | 'missing_purchase_quantity'
  | 'incompatible_price_basis';

export interface PurchaseListRow {
  measurementId: string;
  label: string;
  lot?: string;
  unit: string;
  /** Quantity of work measured on the validated plan. */
  workQuantity: number;
  /** Work quantity plus loss, before pack rounding. */
  requiredPurchaseQuantity: number | null;
  /** Quantity actually ordered after optional pack rounding. */
  orderQuantity: number | null;
  packSize: number | null;
  packCount: number | null;
  unitPriceHtCents: number | null;
  priceBasis: PurchasePriceBasis | null;
  totalHtCents: number | null;
  pricingStatus: PurchasePricingStatus;
  priceProvenance: PurchasePriceProvenance | null;
  vendorProvenance: PurchaseVendorProvenance | null;
  issues: string[];
}

export interface KnownPurchasePrice {
  id: string;
  label: string;
  unit: string;
  price: PurchasePriceInput;
}

const MAX_PRICE_CENTS = 100_000_000_000;

function isNonEmpty(value: string | undefined) {
  return Boolean(value?.trim());
}

function isValidPriceInput(input: PurchasePriceInput) {
  return Number.isSafeInteger(input.priceHtCents)
    && input.priceHtCents >= 0
    && input.priceHtCents <= MAX_PRICE_CENTS
    && isNonEmpty(input.provenance.label)
    && (!input.provenance.observedAt || !Number.isNaN(Date.parse(input.provenance.observedAt)))
    && (!input.vendor || isNonEmpty(input.vendor.name));
}

function calculateTotalCents(quantity: number, priceHtCents: number) {
  const total = Math.round(quantity * priceHtCents);
  return Number.isSafeInteger(total) ? total : null;
}

export function buildPurchaseList(
  measurements: readonly PurchaseMeasurement[],
  pricingInputs: PricingBasisInputs,
  priceInputs: PurchasePriceInputs = {},
): PurchaseListRow[] {
  return measurements.map((measurement) => {
    const basisInput = pricingInputs[measurement.id] ?? {};
    const calculation = calculatePricingBasis(measurement.quantity, basisInput);
    const price = priceInputs[measurement.id];
    const issues = calculation.issues.map((issue) => issue.message);
    let pricingStatus: PurchasePricingStatus = 'missing_price';
    let totalHtCents: number | null = null;

    if (calculation.purchaseQuantity === null) {
      pricingStatus = 'missing_purchase_quantity';
    } else if (!price) {
      issues.push('Prix HT manquant.');
    } else if (!isValidPriceInput(price)) {
      pricingStatus = 'invalid_price';
      issues.push('Prix ou provenance invalide.');
    } else if (price.basis === 'pack' && calculation.packCount === null) {
      pricingStatus = 'incompatible_price_basis';
      issues.push('Un prix par conditionnement exige un conditionnement calculé.');
    } else {
      const billedQuantity = price.basis === 'pack' ? calculation.packCount! : calculation.purchaseQuantity;
      totalHtCents = calculateTotalCents(billedQuantity, price.priceHtCents);
      if (totalHtCents === null) {
        pricingStatus = 'invalid_price';
        issues.push('Le total dépasse la plage de calcul sûre.');
      } else {
        pricingStatus = 'priced';
      }
    }

    return {
      measurementId: measurement.id,
      label: measurement.label,
      lot: measurement.lot,
      unit: measurement.unit,
      workQuantity: calculation.measuredQuantity,
      requiredPurchaseQuantity: calculation.quantityWithWaste,
      orderQuantity: calculation.purchaseQuantity,
      packSize: basisInput.packSize ?? null,
      packCount: calculation.packCount,
      unitPriceHtCents: price && isValidPriceInput(price) ? price.priceHtCents : null,
      priceBasis: price && isValidPriceInput(price) ? price.basis : null,
      totalHtCents,
      pricingStatus,
      priceProvenance: price && isValidPriceInput(price) ? { ...price.provenance } : null,
      vendorProvenance: price?.vendor && isValidPriceInput(price) ? { ...price.vendor } : null,
      issues,
    };
  });
}
