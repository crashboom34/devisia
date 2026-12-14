export const TCE_CODES = ['GO-01', 'DB-01', 'PE-01', 'EL-01'] as const;
export type TceCode = typeof TCE_CODES[number];
export type TceUnit = 'm²' | 'u';

/** Inputs in installation units. A pack price is the price of the entire purchase pack. */
export interface TceLine {
  code: TceCode;
  manualQuantity: number | null;
  manualReason: string;
  wastePercent: number;
  wasteReason: string;
  packSize: number;
  packCostCents: number;
  unitsPerHour: number;
  hourlyCostCents: number;
}
export interface TceSource {
  code: TceCode;
  unit: TceUnit;
  measurementIds: string[];
  revision: number;
  fingerprint: string;
  scaleVerified: boolean;
  gross: number;
  deductions: number;
}
export interface TceQuoteItem {
  id: string;
  code: string;
  label: string;
  unit: string;
  quantity: number;
  unitPriceCents: number;
  option?: boolean;
}
export interface TceQuote {
  id: string;
  number: string;
  status: string;
  fingerprint: string;
  items: TceQuoteItem[];
}
export interface TceCost {
  code: TceCode;
  unit: TceUnit;
  net: number;
  installed: number;
  withWaste: number;
  packs: number;
  purchased: number;
  hours: number;
  materialCents: number;
  labourCents: number;
  totalCents: number;
}
export interface TceStudy {
  lines: TceCost[];
  materialCents: number;
  labourCents: number;
  totalCents: number;
  hours: number;
}
export interface TceIssue {
  code: TceCode | null;
  reason: string;
}
export type TceResult = { ok: true; study: TceStudy } | { ok: false; issues: TceIssue[] };
export type TceMatchStatus = 'matched' | 'missing' | 'quantity' | 'ambiguous' | 'unit' | 'option' | 'stale';
export interface TceMatch {
  code: TceCode;
  status: TceMatchStatus;
  item: TceQuoteItem | null;
  /** Installed quantity minus the matching quantity in the quote. */
  delta: number | null;
}
