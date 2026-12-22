/**
 * Priorité 6 — reprise d'un ancien devis PDF, sans IA.
 *
 * Le texte du PDF est lu dans le navigateur (voir quote-pdf-text.ts). Ce
 * module, pur et déterministe, regroupe ce texte en lignes, reconnaît les
 * lignes d'ouvrage (désignation, quantité, unité, prix unitaire, total) et
 * contrôle chacune par quantité × prix = total. Rien n'est enregistré sans la
 * relecture de l'utilisateur ; le serveur recalcule ensuite tous les montants.
 */
import { calculateLineAmounts, roundCents } from './pricing/engine';
import { supabase } from './supabase';

export interface PdfTextItem { page: number; x: number; y: number; text: string; width?: number }
export interface PdfRow { page: number; y: number; text: string }

export type ImportLineStatus = 'verifiee' | 'ecart' | 'deduite';

export interface ParsedQuoteRow {
  designation: string;
  quantity: number;
  unit: string;
  unitPriceHt: number;
  totalHt: number;
  vatPercent: number | null;
  status: ImportLineStatus;
}

export interface ImportLine {
  key: string;
  included: boolean;
  poste: string;
  description: string;
  quantity: number;
  unit: string;
  unitPriceHt: number;
  /** Total HT imprimé sur le PDF, conservé pour la relecture. */
  readTotalHt: number;
  vatPercent: number | null;
  status: ImportLineStatus;
  /** Quantité ou prix corrigé pendant la relecture. */
  edited?: boolean;
  page: number;
}

export interface ImportCategory { key: string; name: string; lines: ImportLine[] }

export interface QuoteImportAnalysis {
  categories: ImportCategory[];
  documentTotalHt: number | null;
  vatRates: number[];
  discountDetected: boolean;
  headerFound: boolean;
  ignoredRows: number;
}

export interface ImportPayloadItem {
  poste: string; description: string; quantity: number; unit: string; unit_price_ht: number; tva_percent: number;
}
export interface ImportPayloadCategory { name: string; items: ImportPayloadItem[] }
export interface ImportPayload {
  categories: ImportPayloadCategory[];
  totals: { ht: number; tva: number; ttc: number };
  errors: string[];
}

export const VAT_RATES = [0, 2.1, 5.5, 10, 20] as const;
export const IMPORT_LIMITS = { categories: 40, linesPerCategory: 300, lines: 500, poste: 300, description: 2000, unit: 20, name: 160 } as const;
const DEFAULT_CATEGORY = 'Travaux importés';
const ROW_TOLERANCE = 3;
const CONTINUATION_GAP = 30;
const HEADING_GAP = 40;

const SPACES = /[\u00a0\u202f\u2007\u2009]/g;
const normalizeSpaces = (text: string) => text.replace(SPACES, ' ').replace(/\s+/g, ' ').trim();

/** Regroupe les fragments de texte d'un PDF en lignes, de haut en bas et de gauche à droite. */
export function groupPdfRows(items: PdfTextItem[], tolerance = ROW_TOLERANCE): PdfRow[] {
  const sorted = items
    .filter((item) => item.text.trim() !== '' && Number.isFinite(item.x) && Number.isFinite(item.y))
    .sort((left, right) => left.page - right.page || right.y - left.y || left.x - right.x);
  const groups: { page: number; y: number; items: PdfTextItem[] }[] = [];
  for (const item of sorted) {
    const current = groups[groups.length - 1];
    if (current && current.page === item.page && current.y - item.y <= tolerance) current.items.push(item);
    else groups.push({ page: item.page, y: item.y, items: [item] });
  }
  return groups.map((group) => {
    const parts = [...group.items].sort((left, right) => left.x - right.x);
    let text = '';
    parts.forEach((part, index) => {
      const previous = parts[index - 1];
      const glued = previous?.width !== undefined && part.x - (previous.x + previous.width) < 0.8;
      text += (index === 0 || glued ? '' : ' ') + part.text.trim();
    });
    return { page: group.page, y: group.y, text: normalizeSpaces(text) };
  }).filter((row) => row.text !== '');
}

/** Lit un montant ou une quantité au format français (« 1 234,56 », « 1.234,56 », « 12,5 »). */
export function parseFrenchAmount(raw: string): number | null {
  const text = normalizeSpaces(raw).replace(/\s*(€|eur|euros?)$/i, '').trim();
  let normalized: string | null = null;
  if (/^\d{1,3}(?: \d{3})+(?:,\d+)?$/.test(text)) normalized = text.replace(/ /g, '').replace(',', '.');
  else if (/^\d{1,3}(?:\.\d{3})+,\d+$/.test(text)) normalized = text.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(?:\.\d{3})+$/.test(text)) normalized = text.replace(/\./g, '');
  else if (/^\d+(?:,\d+)?$/.test(text)) normalized = text.replace(',', '.');
  else if (/^\d+\.\d+$/.test(text)) normalized = text;
  if (normalized === null) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

const UNIT_ALIASES: Record<string, string> = {
  'm²': 'm²', m2: 'm²', 'm³': 'm³', m3: 'm³', ml: 'ml', m: 'm',
  u: 'u', un: 'u', 'unité': 'u', unite: 'u', 'unités': 'u', pce: 'u', pc: 'u', 'pièce': 'u', piece: 'u', 'pièces': 'u',
  ens: 'ens', ensemble: 'ens', forfait: 'forfait', forf: 'forfait', ft: 'forfait', fft: 'forfait', lot: 'lot',
  h: 'h', heure: 'h', heures: 'h', hr: 'h', j: 'j', jour: 'j', jours: 'j', kg: 'kg', t: 't', l: 'l',
};

function normalizeUnit(token: string): string | null {
  return UNIT_ALIASES[token.toLowerCase().replace(/\.$/, '')] ?? null;
}

type Token =
  | { type: 'num'; raw: string }
  | { type: 'unit'; raw: string; unit: string }
  | { type: 'pct'; raw: string; value: number }
  | { type: 'pctmark'; raw: string }
  | { type: 'skip'; raw: string }
  | { type: 'word'; raw: string };

const NUM_TOKEN = /^(?:\d+(?:[.,]\d+)?|\d{1,3}(?:\.\d{3})+(?:,\d+)?)$/;
const GLUED_UNIT = /^(\d+(?:[.,]\d+)?)(m²|m2|m³|m3|ml|u|h|kg)$/i;

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  for (const piece of normalizeSpaces(text).split(' ')) {
    if (!piece) continue;
    const raw = piece.replace(/€$/, '');
    if (raw === '' || /^(eur|ht|h\.t\.?|ttc)$/i.test(raw)) { tokens.push({ type: 'skip', raw: piece }); continue; }
    if (raw === '%') { tokens.push({ type: 'pctmark', raw }); continue; }
    const percent = /^(\d+(?:[.,]\d+)?)%$/.exec(raw);
    if (percent) { tokens.push({ type: 'pct', raw, value: Number(percent[1].replace(',', '.')) }); continue; }
    const glued = GLUED_UNIT.exec(raw);
    if (glued) {
      tokens.push({ type: 'num', raw: glued[1] });
      tokens.push({ type: 'unit', raw: glued[2], unit: normalizeUnit(glued[2]) as string });
      continue;
    }
    if (NUM_TOKEN.test(raw)) { tokens.push({ type: 'num', raw }); continue; }
    const unit = normalizeUnit(raw);
    tokens.push(unit ? { type: 'unit', raw, unit } : { type: 'word', raw: piece });
  }
  return tokens;
}

type Atom =
  | { type: 'num'; raw: string; value: number; money: boolean }
  | { type: 'unit'; raw: string; unit: string }
  | { type: 'pct'; raw: string; value: number };

const isMoney = (raw: string) => /[.,]\d{2}$/.test(raw) && !/^\d{1,3}(?:\.\d{3})+$/.test(raw);

/** Toutes les façons de lire la fin de ligne, selon que les espaces séparent des milliers ou des colonnes. */
function segmentations(tokens: Token[]): Atom[][] {
  const results: Atom[][] = [];
  const walk = (index: number, atoms: Atom[]) => {
    if (results.length > 256) return;
    if (index >= tokens.length) { results.push(atoms); return; }
    const token = tokens[index];
    if (token.type === 'skip') { walk(index + 1, atoms); return; }
    if (token.type === 'unit') { walk(index + 1, [...atoms, { type: 'unit', raw: token.raw, unit: token.unit }]); return; }
    if (token.type === 'pct') { walk(index + 1, [...atoms, { type: 'pct', raw: token.raw, value: token.value }]); return; }
    if (token.type !== 'num') return;
    const next = tokens[index + 1];
    const single = parseFrenchAmount(token.raw);
    if (single !== null) {
      if (next?.type === 'pctmark') walk(index + 2, [...atoms, { type: 'pct', raw: `${token.raw} %`, value: single }]);
      else walk(index + 1, [...atoms, { type: 'num', raw: token.raw, value: single, money: isMoney(token.raw) }]);
    }
    if (!/^\d{1,3}$/.test(token.raw)) return;
    let joined = token.raw;
    for (let end = index + 1; end < tokens.length; end += 1) {
      const part = tokens[end];
      if (part.type !== 'num' || !/^\d{3}(?:,\d+)?$/.test(part.raw)) break;
      joined += ` ${part.raw}`;
      const value = parseFrenchAmount(joined);
      if (value !== null) walk(end + 1, [...atoms, { type: 'num', raw: joined, value, money: isMoney(part.raw) }]);
      if (part.raw.includes(',')) break;
    }
  };
  walk(0, []);
  return results;
}

interface Candidate { leftover: Atom[]; parsed: Omit<ParsedQuoteRow, 'designation'>; score: number }

const VAT_SET = new Set<number>(VAT_RATES);
const consistent = (quantity: number, price: number, total: number) =>
  Math.abs(quantity * price - total) <= Math.max(0.011, quantity * 0.005 + 0.0001);

function candidatesFor(atoms: Atom[]): Candidate[] {
  const found: Candidate[] = [];
  let end = atoms.length - 1;
  let pctAfter: number | null = null;
  if (atoms[end]?.type === 'pct') { pctAfter = (atoms[end] as { value: number }).value; end -= 1; }
  const total = atoms[end];
  if (!total || total.type !== 'num') return found;

  // Forme complète : quantité, unité, prix unitaire, éventuel taux de TVA, total.
  const vatVariants: { index: number; vat: number | null }[] = [{ index: end - 1, vat: pctAfter }];
  const before = atoms[end - 1];
  if (before?.type === 'pct') vatVariants[0] = { index: end - 2, vat: before.value };
  else if (before?.type === 'num' && VAT_SET.has(before.value) && !before.money) vatVariants.push({ index: end - 2, vat: before.value });
  for (const variant of vatVariants) {
    let index = variant.index;
    const price = atoms[index];
    if (!price || price.type !== 'num') continue;
    index -= 1;
    let unit: string | null = null;
    if (atoms[index]?.type === 'unit') { unit = (atoms[index] as { unit: string }).unit; index -= 1; }
    const quantity = atoms[index];
    if (!quantity || quantity.type !== 'num' || quantity.value <= 0) continue;
    index -= 1;
    if (!unit && atoms[index]?.type === 'unit') { unit = (atoms[index] as { unit: string }).unit; index -= 1; }
    const ok = consistent(quantity.value, price.value, total.value);
    if (!ok && !total.money) continue;
    found.push({
      leftover: atoms.slice(0, index + 1),
      parsed: {
        quantity: quantity.value, unit: unit ?? 'u', unitPriceHt: price.value, totalHt: total.value,
        vatPercent: variant.vat !== null && VAT_SET.has(variant.vat) ? variant.vat : null, status: ok ? 'verifiee' : 'ecart',
      },
      score: (ok ? 100 : 20) + (price.money ? 4 : 0) + (total.money ? 4 : 0) + (unit ? 2 : 0),
    });
  }

  // Formes réduites, seulement si aucun autre nombre ne précède le montant.
  if (!total.money) return found;
  const vat = pctAfter !== null && VAT_SET.has(pctAfter) ? pctAfter : null;
  const rest = atoms.slice(0, end);
  const lastRest = rest[rest.length - 1];
  const unitAt = (atom: Atom | undefined) => (atom?.type === 'unit' ? atom.unit : null);
  if (rest.every((atom) => atom.type !== 'num')) {
    found.push({
      leftover: unitAt(lastRest) ? rest.slice(0, -1) : rest,
      parsed: { quantity: 1, unit: unitAt(lastRest) ?? 'forfait', unitPriceHt: total.value, totalHt: total.value, vatPercent: vat, status: 'deduite' },
      score: 50 + 4,
    });
  }
  if (lastRest?.type === 'num' && lastRest.value === total.value && rest.slice(0, -1).every((atom) => atom.type !== 'num')) {
    const head = rest.slice(0, -1);
    found.push({
      leftover: unitAt(head[head.length - 1]) ? head.slice(0, -1) : head,
      parsed: { quantity: 1, unit: unitAt(head[head.length - 1]) ?? 'forfait', unitPriceHt: total.value, totalHt: total.value, vatPercent: vat, status: 'deduite' },
      score: 50 + 8,
    });
  }
  return found;
}

function cleanDesignation(text: string): string {
  return normalizeSpaces(text)
    .replace(/^(?:\d+(?:\.\d+)+\.?|\d+\.|\d+\s*[-–)])\s+(?=\S)/, '')
    .replace(/^[-–•·*]\s*/, '')
    .trim();
}

/** Lit une ligne d'ouvrage, ou renvoie null si la ligne n'en est pas une. */
export function parseItemRow(text: string): ParsedQuoteRow | null {
  const tokens = tokenize(text);
  let start = tokens.length;
  while (start > 0 && tokens[start - 1].type !== 'word') start -= 1;
  const tail = tokens.slice(start);
  if (!tail.some((token) => token.type === 'num')) return null;
  let best: Candidate | null = null;
  for (const atoms of segmentations(tail)) {
    for (const candidate of candidatesFor(atoms)) {
      if (!best || candidate.score > best.score
        || (candidate.score === best.score && candidate.leftover.length < best.leftover.length)) best = candidate;
    }
  }
  if (!best) return null;
  const head = tokens.slice(0, start).map((token) => token.raw);
  const designation = cleanDesignation([...head, ...best.leftover.map((atom) => atom.raw)].join(' '));
  if (!/\p{L}/u.test(designation)) return null;
  return { designation, ...best.parsed };
}

const SUMMARY_ROW = /^(?:sous[-\s]?total|total|montant\s+(?:total|h\.?t|t\.?t\.?c)|net\s+(?:à|a)\s+payer|t\.?v\.?a\b|acompte|reste\s+(?:à|a)|remise|escompte|base\s+h\.?t|report|(?:à|a)\s+reporter|arr[êe]t[ée])/i;
const LEGAL_ROW = /\b(?:siret|siren|iban|bic|r\.?c\.?s\.?|capital\s+de|code\s+ape|naf|tva\s+intra|n°\s*tva)\b|^page\s+\d+|\bpage\s+\d+\s*(?:\/|sur)\s*\d+/i;
const HEADER_ROW = (text: string) => /d[ée]signation|libell[ée]/i.test(text)
  && /\b(?:qt[ée]|quantit[ée]s?|q\.|prix|p\.?\s?u\.?)(?=\s|$)/i.test(text);
const HEADING_ROW = (text: string) => {
  if (text.length > 120) return false;
  if (/^(?:lot|chapitre|partie|section|tranche)\b/i.test(text) || /^\d+(?:\.\d+)*\s*[-–.)]\s*\p{L}/u.test(text)) return true;
  const letters = text.match(/\p{L}/gu) ?? [];
  return letters.length >= 3 && letters.filter((letter) => letter === letter.toUpperCase() && letter !== letter.toLowerCase()).length / letters.length >= 0.7;
};

function splitDesignation(designation: string): { poste: string; description: string } {
  if (designation.length <= IMPORT_LIMITS.poste) return { poste: designation, description: '' };
  const cut = designation.lastIndexOf(' ', IMPORT_LIMITS.poste);
  const at = cut > IMPORT_LIMITS.poste / 2 ? cut : IMPORT_LIMITS.poste;
  return { poste: designation.slice(0, at).trim(), description: designation.slice(at).trim() };
}

/** Reconnaît les lots, les lignes d'ouvrage et le récapitulatif d'un devis. */
export function analyzeQuoteRows(rows: PdfRow[]): QuoteImportAnalysis {
  const headerIndex = rows.findIndex((row) => HEADER_ROW(row.text));
  const categories: ImportCategory[] = [];
  const vatRates = new Set<number>();
  let documentTotalHt: number | null = null;
  let discountDetected = false;
  let ignoredRows = 0;
  let pendingHeading: PdfRow | null = null;
  let lastItem: { line: ImportLine; page: number; y: number } | null = null;

  rows.forEach((row, index) => {
    const text = row.text;
    if (SUMMARY_ROW.test(text)) {
      if (/^(?:total|montant\s+total)\s+h\.?\s*t\b\.?/i.test(text) || /^montant\s+h\.?t\b/i.test(text)) {
        const amount = /(\d[\d\s.,]*\d|\d)\s*(?:€|eur)?\s*$/i.exec(normalizeSpaces(text));
        const value = amount ? parseFrenchAmount(amount[1].trim()) ?? parseFrenchAmount(amount[1].trim().split(' ').pop() ?? '') : null;
        if (value !== null) documentTotalHt = value;
      }
      if (/^t\.?v\.?a\b/i.test(text)) {
        const rate = /(\d+(?:[.,]\d+)?)\s*%/.exec(text);
        if (rate && VAT_SET.has(Number(rate[1].replace(',', '.')))) vatRates.add(Number(rate[1].replace(',', '.')));
      }
      if (/^(?:remise|escompte)/i.test(text)) discountDetected = true;
      lastItem = null;
      ignoredRows += 1;
      return;
    }
    if (LEGAL_ROW.test(text) || index === headerIndex || (headerIndex >= 0 && index < headerIndex)) {
      if (index !== headerIndex) ignoredRows += 1;
      return;
    }
    const parsed = parseItemRow(text);
    if (parsed) {
      const heading: PdfRow | null = pendingHeading;
      const useHeading = heading !== null && heading.page === row.page && heading.y - row.y <= HEADING_GAP;
      if (useHeading || categories.length === 0) {
        categories.push({ key: `c${categories.length + 1}`, name: useHeading && heading ? heading.text : DEFAULT_CATEGORY, lines: [] });
      }
      pendingHeading = null;
      const { poste, description } = splitDesignation(parsed.designation);
      const line: ImportLine = {
        key: `p${row.page}-r${index}`, included: true, poste, description,
        quantity: parsed.quantity, unit: parsed.unit, unitPriceHt: parsed.unitPriceHt, readTotalHt: parsed.totalHt,
        vatPercent: parsed.vatPercent, status: parsed.status, page: row.page,
      };
      categories[categories.length - 1].lines.push(line);
      lastItem = { line, page: row.page, y: row.y };
      return;
    }
    if (HEADING_ROW(text)) {
      pendingHeading = row;
      lastItem = null;
      return;
    }
    const previous: { line: ImportLine; page: number; y: number } | null = lastItem;
    if (previous && previous.page === row.page && previous.y - row.y <= CONTINUATION_GAP) {
      const description = previous.line.description ? `${previous.line.description} ${text}` : text;
      previous.line.description = description.slice(0, IMPORT_LIMITS.description);
      lastItem = { ...previous, y: row.y };
      return;
    }
    ignoredRows += 1;
  });

  return {
    categories, documentTotalHt, vatRates: Array.from(vatRates).sort((left, right) => left - right),
    discountDetected, headerFound: headerIndex >= 0, ignoredRows,
  };
}

const hasAtMostDecimals = (value: number, digits: number) =>
  Math.abs(value * 10 ** digits - Math.round(value * 10 ** digits)) < 1e-6;

function lineError(line: ImportLine, defaultVat: number | null): string | null {
  const poste = line.poste.trim();
  if (!poste) return 'la désignation est obligatoire.';
  if (poste.length > IMPORT_LIMITS.poste) return `la désignation dépasse ${IMPORT_LIMITS.poste} caractères.`;
  if (line.description.trim().length > IMPORT_LIMITS.description) return `la description dépasse ${IMPORT_LIMITS.description} caractères.`;
  if (!Number.isFinite(line.quantity) || line.quantity <= 0) return 'la quantité doit être supérieure à zéro.';
  if (line.quantity > 1_000_000 || !hasAtMostDecimals(line.quantity, 4)) return 'la quantité doit rester sous 1 000 000, avec au plus 4 décimales.';
  if (!line.unit.trim()) return 'l’unité est obligatoire.';
  if (line.unit.trim().length > IMPORT_LIMITS.unit) return `l’unité dépasse ${IMPORT_LIMITS.unit} caractères.`;
  if (!Number.isFinite(line.unitPriceHt) || line.unitPriceHt < 0) return 'le prix unitaire doit être positif ou nul.';
  if (line.unitPriceHt > 10_000_000 || !hasAtMostDecimals(line.unitPriceHt, 4)) return 'le prix unitaire doit rester sous 10 000 000 €, avec au plus 4 décimales.';
  const vat = line.vatPercent ?? defaultVat;
  if (vat === null) return 'choisissez un taux de TVA.';
  if (!VAT_SET.has(vat)) return 'le taux de TVA doit être 0, 2,1, 5,5, 10 ou 20 %.';
  return null;
}

/** Valide la relecture et prépare la charge envoyée à la RPC, avec les totaux attendus. */
export function buildImportPayload(categories: ImportCategory[], defaultVat: number | null): ImportPayload {
  const totals = { ht: 0, tva: 0, ttc: 0 };
  const kept = categories.filter((category) => category.lines.some((line) => line.included));
  if (kept.length === 0) return { categories: [], totals, errors: ['Gardez au moins une ligne à importer.'] };
  const errors: string[] = [];
  const payload: ImportPayloadCategory[] = [];
  let lineCount = 0;
  if (kept.length > IMPORT_LIMITS.categories) errors.push(`Un devis importé compte au plus ${IMPORT_LIMITS.categories} lots.`);
  categories.forEach((category, categoryIndex) => {
    const included = category.lines.map((line, lineIndex) => ({ line, lineIndex })).filter(({ line }) => line.included);
    if (included.length === 0) return;
    const label = `Lot ${categoryIndex + 1}`;
    const name = category.name.trim();
    if (!name) errors.push(`${label} : le nom du lot est obligatoire.`);
    else if (name.length > IMPORT_LIMITS.name) errors.push(`${label} : le nom du lot dépasse ${IMPORT_LIMITS.name} caractères.`);
    if (included.length > IMPORT_LIMITS.linesPerCategory) errors.push(`${label} : un lot compte au plus ${IMPORT_LIMITS.linesPerCategory} lignes.`);
    const items: ImportPayloadItem[] = [];
    for (const { line, lineIndex } of included) {
      const error = lineError(line, defaultVat);
      if (error) { errors.push(`${label}, ligne ${lineIndex + 1} : ${error}`); continue; }
      const tva = (line.vatPercent ?? defaultVat) as number;
      const amounts = calculateLineAmounts({ quantity: line.quantity, unit_price_ht: line.unitPriceHt, tva_percent: tva });
      totals.ht = roundCents(totals.ht + amounts.amount_ht);
      totals.tva = roundCents(totals.tva + amounts.tva_amount);
      totals.ttc = roundCents(totals.ttc + amounts.amount_ttc);
      items.push({
        poste: line.poste.trim(), description: line.description.trim(), quantity: line.quantity,
        unit: line.unit.trim(), unit_price_ht: line.unitPriceHt, tva_percent: tva,
      });
    }
    lineCount += included.length;
    payload.push({ name, items });
  });
  if (lineCount > IMPORT_LIMITS.lines) errors.push(`Un devis importé compte au plus ${IMPORT_LIMITS.lines} lignes.`);
  return { categories: errors.length ? [] : payload, totals, errors };
}

/** Constat à afficher : celui de la lecture, ou celui de la correction si la ligne a changé. */
export function importLineCheck(line: Pick<ImportLine, 'status' | 'edited' | 'quantity' | 'unitPriceHt' | 'readTotalHt'>): ImportLineStatus | 'modifiee' {
  if (!line.edited) return line.status;
  return Math.abs(line.quantity * line.unitPriceHt - line.readTotalHt) < 0.011 ? 'verifiee' : 'modifiee';
}

export type ImportReconciliation =
  | { status: 'concordant' | 'ecart'; difference: number }
  | { status: 'absent'; difference: null };

/** Compare le total recalculé au total HT imprimé sur le PDF. */
export function reconcileImportTotal(computedHt: number, printedHt: number | null): ImportReconciliation {
  if (printedHt === null) return { status: 'absent', difference: null };
  const difference = roundCents(computedHt - printedHt);
  return { status: Math.abs(difference) <= 0.01 ? 'concordant' : 'ecart', difference };
}

export interface ImportSource { fileName: string; pageCount: number; sha256: string; documentTotalHt: number | null }

export class PdfImportError extends Error {}

export function pdfImportErrorMessage(code: string | undefined, message: string | undefined): string {
  switch (code) {
    case '42501': return 'Vous n’avez pas accès à l’import de devis PDF pour ce projet.';
    case '23505': return 'Cet import a déjà créé un devis. Vérifiez la liste des devis du projet avant de recommencer.';
    case '22023':
    case '23514': return 'Le devis importé contient une donnée refusée. Vérifiez les lignes puis réessayez.';
    default: return message?.includes('Failed to fetch') ? 'Connexion impossible. Vérifiez le réseau puis réessayez.' : 'L’import n’a pas pu être enregistré.';
  }
}

/** Crée le devis brouillon. Le serveur revalide chaque ligne et recalcule tous les montants. */
export async function createImportedQuote(args: {
  projectId: string; importId: string; title: string; categories: ImportPayloadCategory[]; source: ImportSource;
}): Promise<string> {
  const { data, error } = await supabase.rpc('import_pdf_quote', {
    p_project_id: args.projectId,
    p_import_id: args.importId,
    p_title: args.title,
    p_categories: args.categories,
    p_source: {
      file_name: args.source.fileName, page_count: args.source.pageCount,
      sha256: args.source.sha256, document_total_ht: args.source.documentTotalHt,
    },
  });
  if (error) throw new PdfImportError(pdfImportErrorMessage(error.code, error.message));
  if (typeof data !== 'string') throw new PdfImportError('L’import n’a pas pu être enregistré.');
  return data;
}
