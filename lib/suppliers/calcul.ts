export type SupplierCode = 'A' | 'B' | 'F' | 'C' | 'X';

export type SupplierDocument = {
  code: SupplierCode;
  supplier: string;
  kind: 'offer' | 'invoice' | 'credit';
  number: string;
  date: string;
  currency: 'EUR';
  reference: string;
  product: string;
  unit: 'box' | 'each';
  pack: number;
  count: number;
  unitCents: number;
  discountBps: number;
  freightCents: number;
  taxBps: 2000;
  htCents: number;
  vatCents: number;
  ttcCents: number;
  related: string | null;
  uncertain: boolean;
};

export type SupplierIssueCode =
  | 'invalid_document'
  | 'total_mismatch'
  | 'invalid_need'
  | 'unsupported_kind'
  | 'incompatible_product'
  | 'insufficient_coverage'
  | 'invalid_approval'
  | 'invalid_provenance'
  | 'duplicate_hash'
  | 'duplicate_identity'
  | 'invalid_receipt'
  | 'missing_invoice'
  | 'invalid_relation'
  | 'invalid_chronology'
  | 'credit_exceeds_invoice'
  | 'arithmetic_overflow';

export type SupplierIssue = {
  code: SupplierIssueCode;
  documentCode: SupplierCode | null;
  reason: string;
};

export type SupplierDetail = {
  code: SupplierCode;
  saleUnits: number;
  coveredUnits: number;
  grossCents: number;
  discountCents: number;
  discountedCents: number;
  freightCents: number;
  htCents: number;
  vatCents: number;
  ttcCents: number;
};

export type SupplierDetailResult =
  | { ok: true; value: SupplierDetail }
  | { ok: false; issues: readonly SupplierIssue[] };

export type OfferComparison = {
  code: SupplierCode;
  supplier: string;
  reference: string;
  saleUnits: number;
  covered: number;
  surplus: number;
  htCents: number;
  differenceCents: number;
  uncertain: boolean;
  firm: false;
};

export type OfferComparisonValue = {
  need: number;
  offers: readonly OfferComparison[];
  excluded: readonly SupplierIssue[];
  bestCode: SupplierCode | null;
};

export type OfferComparisonResult =
  | { ok: true; value: OfferComparisonValue }
  | { ok: false; issues: readonly SupplierIssue[] };

export type ApprovedSupplierDocument = {
  document: SupplierDocument;
  sha256: string;
  received: number;
};

export type PurchaseObservation = {
  documentCode: SupplierCode;
  supplier: string;
  date: string;
  kind: 'offer' | 'invoice';
  product: string;
  reference: string;
  unit: 'box' | 'each';
  pack: number;
  unitCents: number;
  sha256: string;
};

export type PurchaseAnalysis = {
  need: number;
  received: number;
  missing: number;
  surplus: number;
  engagedHtCents: number;
  engagedVatCents: number;
  engagedTtcCents: number;
  included: readonly SupplierCode[];
  excluded: readonly SupplierIssue[];
  observations: readonly PurchaseObservation[];
};

export type PurchaseAnalysisResult =
  | { ok: true; value: PurchaseAnalysis }
  | { ok: false; issues: readonly SupplierIssue[] };

const DOCUMENT_KEYS = [
  'code', 'supplier', 'kind', 'number', 'date', 'currency', 'reference', 'product', 'unit', 'pack', 'count',
  'unitCents', 'discountBps', 'freightCents', 'taxBps', 'htCents', 'vatCents', 'ttcCents', 'related', 'uncertain',
] as const;
const APPROVAL_KEYS = ['document', 'sha256', 'received'] as const;
const CODES = ['A', 'B', 'F', 'C', 'X'] as const;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u;
const MAX_QUANTITY = 1_000_000;
const MAX_CENTS = 1_000_000_000_000;
const MAX_DOCUMENTS = 1_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value).sort();
  const sortedExpected = [...expected].sort();
  return keys.length === sortedExpected.length && keys.every((key, index) => key === sortedExpected[index]);
}

function isSupplierCode(value: unknown): value is SupplierCode {
  return typeof value === 'string' && (CODES as readonly string[]).includes(value);
}

function documentCodeOf(value: unknown): SupplierCode | null {
  return isRecord(value) && isSupplierCode(value.code) ? value.code : null;
}

function issue(code: SupplierIssueCode, documentCode: SupplierCode | null, reason: string): SupplierIssue {
  return { code, documentCode, reason };
}

function safeText(value: unknown, maximum: number): value is string {
  return typeof value === 'string'
    && value === value.trim()
    && value.length > 0
    && value.length <= maximum
    && !CONTROL_CHARACTERS.test(value);
}

function safeInteger(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function roundRatio(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / BigInt(2)) / denominator;
}

function toSafeNumber(value: bigint): number | null {
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
}

function calculateBreakdown(document: SupplierDocument, saleUnits: number): SupplierDetail | null {
  const gross = BigInt(saleUnits) * BigInt(document.unitCents);
  const discounted = roundRatio(gross * BigInt(10_000 - document.discountBps), BigInt(10_000));
  const ht = discounted + BigInt(document.freightCents);
  const vat = roundRatio(ht * BigInt(document.taxBps), BigInt(10_000));
  const ttc = ht + vat;
  const covered = BigInt(saleUnits) * BigInt(document.pack);
  const converted = [covered, gross, gross - discounted, discounted, ht, vat, ttc].map(toSafeNumber);
  if (converted.some((value) => value === null)) return null;
  const [coveredUnits, grossCents, discountCents, discountedCents, htCents, vatCents, ttcCents] = converted as number[];
  return {
    code: document.code,
    saleUnits,
    coveredUnits,
    grossCents,
    discountCents,
    discountedCents,
    freightCents: document.freightCents,
    htCents,
    vatCents,
    ttcCents,
  };
}

function validateDocumentShape(value: unknown): SupplierIssue[] {
  const documentCode = documentCodeOf(value);
  if (!isRecord(value) || !hasExactKeys(value, DOCUMENT_KEYS) || documentCode === null) {
    return [issue('invalid_document', documentCode, 'Structure de pièce fournisseur invalide.')];
  }
  const expectedKind: Record<SupplierCode, SupplierDocument['kind']> = {
    A: 'offer', B: 'offer', F: 'invoice', C: 'credit', X: 'offer',
  };
  const stringsValid = safeText(value.supplier, 120)
    && safeText(value.number, 80)
    && safeText(value.reference, 120)
    && safeText(value.product, 80);
  const integersValid = safeInteger(value.pack, 1, MAX_QUANTITY)
    && safeInteger(value.count, 1, MAX_QUANTITY)
    && safeInteger(value.unitCents, 1, MAX_CENTS)
    && safeInteger(value.discountBps, 0, 10_000)
    && safeInteger(value.freightCents, 0, MAX_CENTS)
    && safeInteger(value.htCents, 1, MAX_CENTS)
    && safeInteger(value.vatCents, 1, MAX_CENTS)
    && safeInteger(value.ttcCents, 1, MAX_CENTS);
  const relatedValid = value.related === null || safeText(value.related, 80);
  const expectedProduct = documentCode === 'X' ? 'EL-55' : 'EL-01';
  if (!stringsValid || !integersValid || !validDate(value.date)
    || value.kind !== expectedKind[documentCode]
    || value.currency !== 'EUR'
    || (value.unit !== 'box' && value.unit !== 'each')
    || (value.unit === 'each' && value.pack !== 1)
    || (value.unit === 'box' && typeof value.pack === 'number' && value.pack <= 1)
    || value.taxBps !== 2000
    || !relatedValid
    || (value.kind === 'offer' && value.related !== null)
    || (value.kind === 'credit' && value.related === null)
    || value.product !== expectedProduct
    || typeof value.uncertain !== 'boolean') {
    return [issue('invalid_document', documentCode, 'Valeur de pièce fournisseur invalide.')];
  }
  return [];
}

export function detailFor(document: SupplierDocument): SupplierDetailResult {
  const shapeIssues = validateDocumentShape(document);
  if (shapeIssues.length > 0) return { ok: false, issues: shapeIssues };
  const calculated = calculateBreakdown(document, document.count);
  if (calculated === null) {
    return { ok: false, issues: [issue('arithmetic_overflow', document.code, 'Montant fournisseur hors limites.')] };
  }
  if (calculated.htCents !== document.htCents
    || calculated.vatCents !== document.vatCents
    || calculated.ttcCents !== document.ttcCents) {
    return { ok: false, issues: [issue('total_mismatch', document.code, 'Totaux de la pièce incohérents.')] };
  }
  return { ok: true, value: calculated };
}

function validNeed(need: number): boolean {
  return Number.isSafeInteger(need) && need >= 1 && need <= MAX_QUANTITY;
}

function compareNumbers(left: number, right: number): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function compareOffers(offers: readonly SupplierDocument[], need: number): OfferComparisonResult {
  if (!validNeed(need)) {
    return { ok: false, issues: [issue('invalid_need', null, 'Besoin fournisseur invalide.')] };
  }
  if (!Array.isArray(offers) || offers.length > MAX_DOCUMENTS) {
    return { ok: false, issues: [issue('invalid_approval', null, 'Nombre de pièces fournisseur hors limites.')] };
  }
  const compared: Omit<OfferComparison, 'differenceCents'>[] = [];
  const excluded: SupplierIssue[] = [];
  const seenIdentities = new Set<string>();
  for (const document of offers) {
    const detail = detailFor(document);
    if (!detail.ok) {
      excluded.push(...detail.issues);
      continue;
    }
    const identity = `${document.supplier}\u0000${document.number}`;
    if (seenIdentities.has(identity)) {
      excluded.push(issue('duplicate_identity', document.code, 'Pièce fournisseur dupliquée.'));
      continue;
    }
    seenIdentities.add(identity);
    if (document.kind !== 'offer') {
      excluded.push(issue('unsupported_kind', document.code, 'Seules les offres sont comparables.'));
      continue;
    }
    if (document.product !== 'EL-01') {
      excluded.push(issue('incompatible_product', document.code, 'Article incompatible avec le besoin.'));
      continue;
    }
    if (detail.value.coveredUnits < need) {
      excluded.push(issue('insufficient_coverage', document.code, 'Quantité proposée insuffisante.'));
      continue;
    }
    const saleUnits = Math.ceil(need / document.pack);
    const normalized = calculateBreakdown(document, saleUnits);
    if (normalized === null) {
      excluded.push(issue('arithmetic_overflow', document.code, 'Montant comparé hors limites.'));
      continue;
    }
    compared.push({
      code: document.code,
      supplier: document.supplier,
      reference: document.reference,
      saleUnits,
      covered: normalized.coveredUnits,
      surplus: normalized.coveredUnits - need,
      htCents: normalized.htCents,
      uncertain: document.uncertain,
      firm: false,
    });
  }
  compared.sort((left, right) => compareNumbers(left.htCents, right.htCents) || compareStrings(left.code, right.code));
  const best = compared[0];
  const normalizedOffers: OfferComparison[] = compared.map((entry) => ({
    ...entry,
    differenceCents: best === undefined ? 0 : entry.htCents - best.htCents,
  }));
  return {
    ok: true,
    value: { need, offers: normalizedOffers, excluded, bestCode: best?.code ?? null },
  };
}

function validApproval(value: unknown): value is ApprovedSupplierDocument {
  return isRecord(value)
    && hasExactKeys(value, APPROVAL_KEYS)
    && typeof value.sha256 === 'string'
    && /^[0-9a-f]{64}$/.test(value.sha256)
    && safeInteger(value.received, -MAX_QUANTITY, MAX_QUANTITY)
    && isRecord(value.document);
}

function receiptExpected(document: SupplierDocument, detail: SupplierDetail): number {
  if (document.kind === 'offer') return 0;
  return document.kind === 'invoice' ? detail.coveredUnits : -detail.coveredUnits;
}

type InvoiceState = {
  document: SupplierDocument;
  received: number;
  creditedReceived: number;
  creditedHtCents: number;
  creditedVatCents: number;
  creditedTtcCents: number;
};

function sameCreditScope(credit: SupplierDocument, invoice: SupplierDocument): boolean {
  return credit.supplier === invoice.supplier
    && credit.reference === invoice.reference
    && credit.product === invoice.product
    && credit.unit === invoice.unit
    && credit.pack === invoice.pack
    && credit.unitCents === invoice.unitCents
    && credit.discountBps === invoice.discountBps;
}

function invoiceKey(supplier: string, number: string): string {
  return `${supplier}\u0000${number}`;
}

function safeAggregate(current: number, delta: number): number | null {
  const value = current + delta;
  return Number.isSafeInteger(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER ? value : null;
}

export function analysePurchases(
  approved: readonly ApprovedSupplierDocument[],
  need: number,
): PurchaseAnalysisResult {
  if (!validNeed(need)) {
    return { ok: false, issues: [issue('invalid_need', null, 'Besoin fournisseur invalide.')] };
  }
  if (!Array.isArray(approved) || approved.length > MAX_DOCUMENTS) {
    return { ok: false, issues: [issue('invalid_approval', null, 'Nombre d’approbations hors limites.')] };
  }
  const included: SupplierCode[] = [];
  const excluded: SupplierIssue[] = [];
  const observations: PurchaseObservation[] = [];
  const seenHashes = new Set<string>();
  const seenIdentities = new Set<string>();
  const invoices = new Map<string, InvoiceState>();
  let received = 0;
  let engagedHtCents = 0;
  let engagedVatCents = 0;
  let engagedTtcCents = 0;

  for (const entry of approved as readonly unknown[]) {
    const rawDocument = isRecord(entry) ? entry.document : null;
    const documentCode = documentCodeOf(rawDocument);
    if (!validApproval(entry)) {
      const approvalCode = isRecord(entry) && typeof entry.sha256 === 'string' && !/^[0-9a-f]{64}$/.test(entry.sha256)
        ? 'invalid_provenance' : 'invalid_approval';
      excluded.push(issue(approvalCode, documentCode, 'Approbation fournisseur invalide.'));
      continue;
    }
    const document = entry.document as SupplierDocument;
    const detail = detailFor(document);
    if (!detail.ok) {
      excluded.push(...detail.issues);
      continue;
    }
    if (seenHashes.has(entry.sha256)) {
      excluded.push(issue('duplicate_hash', document.code, 'Empreinte fournisseur déjà admise.'));
      continue;
    }
    const identity = `${document.supplier}\u0000${document.number}`;
    if (seenIdentities.has(identity)) {
      excluded.push(issue('duplicate_identity', document.code, 'Identité métier déjà admise.'));
      continue;
    }
    const expectedReceipt = receiptExpected(document, detail.value);
    if (entry.received !== expectedReceipt) {
      excluded.push(issue('invalid_receipt', document.code, 'Réception incohérente avec la pièce.'));
      continue;
    }
    let creditState: InvoiceState | undefined;
    let creditedReceived = 0;
    let creditedHt = 0;
    let creditedVat = 0;
    let creditedTtc = 0;
    if (document.kind === 'credit') {
      const relatedInvoice = document.related === null ? undefined : invoices.get(invoiceKey(document.supplier, document.related));
      if (relatedInvoice === undefined) {
        excluded.push(issue('missing_invoice', document.code, 'Facture liée non approuvée auparavant.'));
        continue;
      }
      if (!sameCreditScope(document, relatedInvoice.document)) {
        excluded.push(issue('invalid_relation', document.code, 'Avoir incompatible avec sa facture.'));
        continue;
      }
      if (document.date < relatedInvoice.document.date) {
        excluded.push(issue('invalid_chronology', document.code, 'Date de l’avoir antérieure à la facture.'));
        continue;
      }
      creditedReceived = relatedInvoice.creditedReceived + Math.abs(entry.received);
      creditedHt = relatedInvoice.creditedHtCents + document.htCents;
      creditedVat = relatedInvoice.creditedVatCents + document.vatCents;
      creditedTtc = relatedInvoice.creditedTtcCents + document.ttcCents;
      if (creditedReceived > relatedInvoice.received
        || creditedHt > relatedInvoice.document.htCents
        || creditedVat > relatedInvoice.document.vatCents
        || creditedTtc > relatedInvoice.document.ttcCents) {
        excluded.push(issue('credit_exceeds_invoice', document.code, 'Avoir supérieur à la facture liée.'));
        continue;
      }
      creditState = relatedInvoice;
    }

    const receiptDelta = document.product === 'EL-01' ? entry.received : 0;
    const costSign = document.kind === 'invoice' ? 1 : document.kind === 'credit' ? -1 : 0;
    const nextReceived = safeAggregate(received, receiptDelta);
    const nextHt = safeAggregate(engagedHtCents, costSign * document.htCents);
    const nextVat = safeAggregate(engagedVatCents, costSign * document.vatCents);
    const nextTtc = safeAggregate(engagedTtcCents, costSign * document.ttcCents);
    if (nextReceived === null || nextHt === null || nextVat === null || nextTtc === null) {
      excluded.push(issue('arithmetic_overflow', document.code, 'Agrégat fournisseur hors limites.'));
      continue;
    }
    received = nextReceived;
    engagedHtCents = nextHt;
    engagedVatCents = nextVat;
    engagedTtcCents = nextTtc;
    if (creditState !== undefined) {
      creditState.creditedReceived = creditedReceived;
      creditState.creditedHtCents = creditedHt;
      creditState.creditedVatCents = creditedVat;
      creditState.creditedTtcCents = creditedTtc;
    }
    seenHashes.add(entry.sha256);
    seenIdentities.add(identity);
    included.push(document.code);
    if (document.kind === 'invoice') {
      invoices.set(invoiceKey(document.supplier, document.number), {
        document, received: entry.received, creditedReceived: 0,
        creditedHtCents: 0, creditedVatCents: 0, creditedTtcCents: 0,
      });
    }
    if (document.kind !== 'credit') {
      observations.push({
        documentCode: document.code,
        supplier: document.supplier,
        date: document.date,
        kind: document.kind,
        product: document.product,
        reference: document.reference,
        unit: document.unit,
        pack: document.pack,
        unitCents: document.unitCents,
        sha256: entry.sha256,
      });
    }
  }

  observations.sort((left, right) => compareStrings(left.date, right.date)
    || compareStrings(left.supplier, right.supplier)
    || compareStrings(left.documentCode, right.documentCode));
  return {
    ok: true,
    value: {
      need,
      received,
      missing: Math.max(need - received, 0),
      surplus: Math.max(received - need, 0),
      engagedHtCents,
      engagedVatCents,
      engagedTtcCents,
      included,
      excluded,
      observations,
    },
  };
}
