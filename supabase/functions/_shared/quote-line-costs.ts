// Internal costs of a quote line, shared by the manual editor and the AI command.
// Pure and dependency-free, like quote-command.ts.
//
// - A component that was never entered stays unknown: it is absent, never zero.
//   Zero is a value the user types.
// - materials_cost, labor_cost and cost_price are line totals. The cost per unit
//   is what stays true when the quantity changes, so totals follow the quantity.

export interface LineCosts {
  materials_cost?: number;
  labor_cost?: number;
  cost_price?: number | null;
}

/** Costs of a line at a known quantity. Scaling always starts from here, so typing never accumulates rounding. */
export interface CostBasis extends LineCosts {
  quantity: number;
}

const known = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

function cents(amount: number): number {
  const scaled = amount * 100;
  return Math.round(scaled + Number.EPSILON * Math.max(1, scaled) * 2) / 100;
}

export function costBasisOf(item: LineCosts & { quantity: number }): CostBasis | null {
  if (!Number.isFinite(item.quantity) || item.quantity <= 0) return null;
  const basis: CostBasis = { quantity: item.quantity };
  if (known(item.materials_cost)) basis.materials_cost = item.materials_cost;
  if (known(item.labor_cost)) basis.labor_cost = item.labor_cost;
  if (known(item.cost_price)) basis.cost_price = item.cost_price;
  return Object.keys(basis).length > 1 ? basis : null;
}

/** Known costs at another quantity, for a constant cost per unit. Unknown components are not returned. */
export function scaleLineCosts(basis: CostBasis, quantity: number): LineCosts {
  if (quantity === basis.quantity) {
    const { quantity: _quantity, ...costs } = basis;
    return costs;
  }
  const ratio = Number.isFinite(quantity) && quantity > 0 ? quantity / basis.quantity : 0;
  const costs: LineCosts = {};
  if (known(basis.materials_cost)) costs.materials_cost = cents(basis.materials_cost * ratio);
  if (known(basis.labor_cost)) costs.labor_cost = cents(basis.labor_cost * ratio);
  if (known(basis.cost_price)) {
    // Keep the total equal to its two parts when it already was their sum.
    const isSum = known(basis.materials_cost) && known(basis.labor_cost)
      && cents(basis.materials_cost + basis.labor_cost) === cents(basis.cost_price);
    costs.cost_price = isSum
      ? cents((costs.materials_cost as number) + (costs.labor_cost as number))
      : cents(basis.cost_price * ratio);
  }
  return costs;
}

/** Enters or clears one component. The total exists only once both components are known. */
export function changeLineCost<T extends LineCosts>(item: T, field: 'materials_cost' | 'labor_cost', value: number | undefined): T {
  const next: T = { ...item };
  delete next.cost_price;
  if (known(value)) next[field] = value as T[typeof field];
  else delete next[field];
  if (known(next.materials_cost) && known(next.labor_cost)) next.cost_price = cents(next.materials_cost + next.labor_cost);
  return next;
}
