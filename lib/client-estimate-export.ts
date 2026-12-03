import { recalculateEstimateTotals, roundCents, type EstimateCategory } from './pricing/engine';

export interface ClientEstimateExportSource {
  companyName?: string;
  companyAddress?: string;
  companyVatNumber?: string;
  companyWebsite?: string;
  companyPhone?: string;
  companyLegalDetails?: string;
  companyInsuranceDetails?: string;
  companyLogoUrl?: string;
  brandColor?: string;
  estimateNumber?: string;
  projectTitle?: string;
  projectAddress?: string;
  clientName?: string;
  clientAddress?: string;
  estimateDate?: string;
  validityDays?: number;
  paymentTerms?: string;
  executionDelay?: string;
  depositRequired?: number;
  specialConditions?: string;
  optionsNotIncluded?: string;
  totalHt: number;
  totalTva: number;
  totalTtc: number;
  discountAmount?: number;
  categories: EstimateCategory[];
  preserveStoredAmounts?: boolean;
}

export function normalizeStoredCommercialCategories(categories: EstimateCategory[]): EstimateCategory[] {
  return categories.map((category) => {
    const storedAmountsValid = category.items.every((item) =>
      [item.amount_ht, item.tva_amount, item.amount_ttc].every(Number.isFinite)
    );
    if (!storedAmountsValid) return category;
    return {
      ...category,
      subtotal_ht: roundCents(category.items.reduce((sum, item) => sum + item.amount_ht, 0)),
      subtotal_tva: roundCents(category.items.reduce((sum, item) => sum + item.tva_amount, 0)),
      subtotal_ttc: roundCents(category.items.reduce((sum, item) => sum + item.amount_ttc, 0)),
    };
  });
}

export function buildClientEstimateExport(source: ClientEstimateExportSource) {
  const amountsValid = source.categories.every((category) => category.items.every((item) =>
    (source.preserveStoredAmounts
      ? [item.quantity, item.unit_price_ht, item.tva_percent, item.amount_ht, item.tva_amount, item.amount_ttc]
      : [item.quantity, item.unit_price_ht, item.tva_percent]).every(Number.isFinite)
  ));
  const calculated = amountsValid && !source.preserveStoredAmounts ? recalculateEstimateTotals(source.categories) : null;
  const categories = calculated?.categories
    ?? (source.preserveStoredAmounts ? normalizeStoredCommercialCategories(source.categories) : source.categories);
  const categoryTotals = amountsValid ? categories.reduce((totals, category) => ({
    total_ht: roundCents(totals.total_ht + category.subtotal_ht),
    total_tva: roundCents(totals.total_tva + category.subtotal_tva),
    total_ttc: roundCents(totals.total_ttc + category.subtotal_ttc),
  }), { total_ht: 0, total_tva: 0, total_ttc: 0 }) : null;
  const totalsConsistent = categoryTotals !== null
    && Math.abs(roundCents(source.totalHt - categoryTotals.total_ht)) <= 0.01
    && Math.abs(roundCents(source.totalTva - categoryTotals.total_tva)) <= 0.01
    && Math.abs(roundCents(source.totalTtc - categoryTotals.total_ttc)) <= 0.01;
  const vatBreakdown = new Map<number, { baseHt: number; vatAmount: number }>();
  for (const category of categories) {
    for (const item of category.items) {
      if (![item.tva_percent, item.amount_ht, item.tva_amount].every(Number.isFinite)) continue;
      const current = vatBreakdown.get(item.tva_percent) ?? { baseHt: 0, vatAmount: 0 };
      vatBreakdown.set(item.tva_percent, {
        baseHt: Math.round((current.baseHt + item.amount_ht) * 100) / 100,
        vatAmount: Math.round((current.vatAmount + item.tva_amount) * 100) / 100,
      });
    }
  }

  const missingInformation = [
    !source.companyName && 'Identité de l’entreprise',
    !source.companyAddress && 'Adresse de l’entreprise',
    !source.companyLegalDetails && 'Informations légales de l’entreprise',
    !source.estimateNumber && 'Numéro de devis',
    !source.estimateDate && 'Date du devis',
    !source.validityDays && 'Durée de validité',
    !source.clientName && 'Nom du client',
    !source.clientAddress && 'Adresse du client',
    !source.projectAddress && 'Adresse du chantier',
    !amountsValid && 'Montants de ligne à vérifier',
    amountsValid && !totalsConsistent && 'Totaux du devis à vérifier',
  ].filter((value): value is string => Boolean(value));

  return {
    companyName: source.companyName,
    companyAddress: source.companyAddress,
    companyVatNumber: source.companyVatNumber,
    companyWebsite: source.companyWebsite,
    companyPhone: source.companyPhone,
    companyLegalDetails: source.companyLegalDetails,
    companyInsuranceDetails: source.companyInsuranceDetails,
    companyLogoUrl: source.companyLogoUrl,
    brandColor: source.brandColor,
    estimateNumber: source.estimateNumber,
    projectTitle: source.projectTitle,
    projectAddress: source.projectAddress,
    clientName: source.clientName,
    clientAddress: source.clientAddress,
    estimateDate: source.estimateDate,
    validityDays: source.validityDays,
    paymentTerms: source.paymentTerms,
    executionDelay: source.executionDelay,
    depositRequired: source.depositRequired,
    specialConditions: source.specialConditions,
    optionsNotIncluded: source.optionsNotIncluded,
    totalHt: source.totalHt,
    totalTva: source.totalTva,
    totalTtc: source.totalTtc,
    discountAmount: source.discountAmount,
    vatBreakdown: Array.from(vatBreakdown.entries())
      .sort(([left], [right]) => left - right)
      .map(([rate, amounts]) => ({ rate, ...amounts })),
    missingInformation,
    amountsValid,
    totalsConsistent,
    categories: categories.map((category) => ({
      name: category.name,
      description: category.description,
      subtotalHt: category.subtotal_ht,
      subtotalTva: category.subtotal_tva,
      subtotalTtc: category.subtotal_ttc,
      items: category.items.map((item) => ({
        poste: item.poste,
        description: item.description,
        quantity: item.quantity,
        unit: item.unit,
        unitPriceHt: item.unit_price_ht,
        amountHt: item.amount_ht,
        vatPercent: item.tva_percent,
        vatAmount: item.tva_amount,
        amountTtc: item.amount_ttc,
      })),
    })),
  };
}
