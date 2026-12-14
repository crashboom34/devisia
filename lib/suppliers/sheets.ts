import { referenceTable } from '../vision/reference-pdf';
import type { SupplierCode, SupplierDocument } from './calcul';

export const sheetCodes = ['A', 'B', 'F', 'C', 'X'] as const;
export type FieldOrigin = { page: 1; line: number; raw: string; label: string };
export type Reading = { document: SupplierDocument; origins: Record<keyof SupplierDocument, FieldOrigin> };

const labels = {
  code: 'Piece', supplier: 'Fournisseur', kind: 'Nature', number: 'Numero', date: 'Date', currency: 'Devise',
  reference: 'Reference', product: 'Article', unit: 'Unite de vente', pack: 'Unites par lot', count: 'Quantite',
  unitCents: 'Prix unitaire HT', discountBps: 'Remise en %', freightCents: 'Transport HT', taxBps: 'TVA en %',
  htCents: 'Total HT', vatCents: 'Montant de TVA', ttcCents: 'Total TTC', related: 'Piece liee', uncertain: 'Prix a relire',
} as const satisfies Record<keyof SupplierDocument, string>;
const fields = Object.keys(labels) as (keyof SupplierDocument)[];
const product = 'EL-01 / Interrupteur simple blanc 10 AX encastre';
const outdoor = 'EL-55 / Interrupteur exterieur IP55 en saillie';
const records: Record<SupplierCode, readonly string[]> = {
  A: ['A', 'Nord Elec', 'Offre', 'NE-2601', '2026-12-01', 'EUR', 'NE10', product, 'Boite', '10', '3',
    '48.00', '5.00', '6.00', '20.00', '142.80', '28.56', '171.36', '-', 'Non'],
  B: ['B', 'Sud Appareillage', 'Offre', 'SA-804', '2026-12-02', 'EUR', 'SA-U', product, 'Unite', '1', '21',
    '6.45', '2.50', '7.50', '20.00', '139.56', '27.91', '167.47', '-', 'Oui'],
  F: ['F', 'Nord Elec', 'Facture', 'NE-F312', '2026-12-08', 'EUR', 'NE10', product, 'Boite', '10', '2',
    '48.00', '5.00', '6.00', '20.00', '97.20', '19.44', '116.64', 'NE-2601', 'Non'],
  C: ['C', 'Nord Elec', 'Avoir', 'NE-A47', '2026-12-11', 'EUR', 'NE10', product, 'Boite', '10', '1',
    '48.00', '5.00', '0.00', '20.00', '45.60', '9.12', '54.72', 'NE-F312', 'Non'],
  X: ['X', 'Sud Appareillage', 'Offre', 'SA-809', '2026-12-03', 'EUR', 'SA-IP55', outdoor, 'Unite', '1', '21',
    '5.00', '0.00', '0.00', '20.00', '105.00', '21.00', '126.00', '-', 'Non'],
};

export function makeSupplierPdf(code: SupplierCode) {
  if (!Object.hasOwn(records, code) || records[code].length !== fields.length) throw Error('Pièce hors étude.');
  return referenceTable('Achat / Maison des pins / ' + records[code][3],
    fields.map((key, index) => labels[key] + ' : ' + records[code][index]));
}

function hundredths(value: string) {
  if (!/^\d{1,6}\.\d{2}$/.test(value)) throw Error('Décimales invalides.');
  return Number(value.replace('.', ''));
}

/** Only the exact five synthetic PDF streams. No upload, generic parser or OCR fallback. */
export function readSupplierPdf(bytes: Uint8Array): Reading {
  if (bytes.length < 500 || bytes.length > 8192) throw Error('Taille de la pièce refusée.');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const hits = Array.from(source.matchAll(/^BT \/F1 13 Tf 56 \d+ Td \(([^()\r\n]+)\) Tj ET$/gm));
  if (hits.length !== fields.length || !source.startsWith('%PDF-1.7\n')) throw Error('Structure PDF inconnue.');
  const origins = {} as Reading['origins'];
  for (let index = 0; index < fields.length; index++) {
    const field = fields[index];
    const prefix = labels[field] + ' : ';
    const text = hits[index][1];
    if (!text.startsWith(prefix) || text.length <= prefix.length) throw Error('Champ introuvable.');
    origins[field] = { page: 1, line: index + 1, raw: text.slice(prefix.length), label: labels[field] };
  }
  const code = sheetCodes.find(x => x === origins.code.raw);
  if (!code) throw Error('Pièce absente.');
  const original = makeSupplierPdf(code);
  if (bytes.length !== original.length || !bytes.every((value, i) => original[i] === value)) {
    throw Error('Original non reconnu.');
  }
  const r = (key: keyof SupplierDocument) => origins[key].raw;
  const amount = (key: keyof SupplierDocument) => hundredths(r(key));
  if (r('currency') !== 'EUR' || amount('taxBps') !== 2000) throw Error('Régime non pris en charge.');
  const document: SupplierDocument = {
    code, supplier: r('supplier'), kind: r('kind') === 'Facture' ? 'invoice' : r('kind') === 'Avoir' ? 'credit' : 'offer',
    number: r('number'), date: r('date'), currency: 'EUR', reference: r('reference'), product: r('product').split(' / ')[0],
    unit: r('unit') === 'Boite' ? 'box' : 'each', pack: Number(r('pack')), count: Number(r('count')),
    unitCents: amount('unitCents'), discountBps: amount('discountBps'), freightCents: amount('freightCents'),
    taxBps: 2000, htCents: amount('htCents'), vatCents: amount('vatCents'), ttcCents: amount('ttcCents'),
    related: r('related') === '-' ? null : r('related'), uncertain: r('uncertain') === 'Oui',
  };
  return { document, origins };
}
