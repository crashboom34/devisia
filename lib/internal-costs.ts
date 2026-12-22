/** Coverage of the internal costs behind a job budget, returned with the job financial summary. */
export interface CostCoverage {
  status: 'complete' | 'partial' | 'unknown';
  lines: number;
  known_lines: number;
  partial_lines: number;
  unknown_lines: number;
  /** Lines sold with a cost of exactly 0: accepted as a value, to be checked. */
  zero_cost_lines: number;
  uncovered_sale_ht_cents: number;
}

/**
 * The database says, quote by quote, whether internal costs were returned. Before the confidentiality
 * migration the field is absent: only administrators are then shown costs.
 */
export function internalCostsVisible(estimate: { internal_costs_visible?: unknown }, isAdmin: boolean): boolean {
  return typeof estimate.internal_costs_visible === 'boolean' ? estimate.internal_costs_visible : isAdmin;
}

/** Planned margin of a job, or null when the budget does not cover every line sold. */
export function reliableMarginCents(marginCents: number, coverage: CostCoverage | null | undefined): number | null {
  return coverage?.status === 'complete' ? marginCents : null;
}

const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;

/** Plain explanation shown beside the budget, or null when there is nothing to report. */
export function costCoverageNotice(coverage: CostCoverage | null | undefined): string | null {
  if (!coverage) return 'La couverture des coûts de ce chantier est inconnue : sa marge prévue n’est pas calculable.';
  if (coverage.status === 'unknown') return 'Aucun coût interne n’était renseigné dans le devis accepté : le budget et la marge prévue ne sont pas calculables.';
  if (coverage.status === 'partial') {
    const missing = coverage.partial_lines + coverage.unknown_lines;
    return `Budget partiel : ${plural(missing, 'poste vendu sur', 'postes vendus sur')} ${coverage.lines} sans coût complet. La marge prévue n’est pas calculable.`;
  }
  if (coverage.zero_cost_lines > 0) return `${plural(coverage.zero_cost_lines, 'poste vendu a', 'postes vendus ont')} un coût interne égal à 0 € : à vérifier.`;
  return null;
}
