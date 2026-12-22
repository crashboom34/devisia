import { describe, expect, it } from 'vitest';
import {
  analyzeQuoteRows,
  buildImportPayload,
  groupPdfRows,
  importLineCheck,
  parseFrenchAmount,
  parseItemRow,
  reconcileImportTotal,
  type ImportCategory,
  type ImportLine,
  type PdfRow,
} from '../lib/quote-pdf-import';

const row = (page: number, y: number, text: string): PdfRow => ({ page, y, text });

describe('lecture des montants français', () => {
  it.each([
    ['1 234,56', 1234.56],
    ['1\u202f234,56', 1234.56],
    ['1\u00a0250,00 €', 1250],
    ['1.234,56', 1234.56],
    ['1.234', 1234],
    ['1234.56', 1234.56],
    ['12,5', 12.5],
    ['0,75', 0.75],
    ['45,00€', 45],
  ])('%s vaut %d', (raw, expected) => {
    expect(parseFrenchAmount(raw)).toBe(expected);
  });

  it.each(['', 'abc', '12/11/2025', '1,2,3', '-'])('%s est refusé', (raw) => {
    expect(parseFrenchAmount(raw)).toBeNull();
  });
});

describe('regroupement du texte PDF en lignes', () => {
  it('assemble les fragments d’une même ligne de gauche à droite, page par page', () => {
    const rows = groupPdfRows([
      { page: 1, x: 300, y: 700.4, text: '45,00' },
      { page: 1, x: 40, y: 700, text: 'Pose carrelage' },
      { page: 1, x: 40, y: 650, text: 'Plinthes' },
      { page: 2, x: 40, y: 800, text: 'Suite' },
      { page: 1, x: 200, y: 699.2, text: '10 m²' },
    ]);
    expect(rows).toEqual([
      { page: 1, y: 700.4, text: 'Pose carrelage 10 m² 45,00' },
      { page: 1, y: 650, text: 'Plinthes' },
      { page: 2, y: 800, text: 'Suite' },
    ]);
  });

  it('recolle un mot coupé par le crénage sans ajouter d’espace', () => {
    const rows = groupPdfRows([
      { page: 1, x: 40, y: 500, width: 30, text: 'Fourni' },
      { page: 1, x: 70.4, y: 500, width: 20, text: 'ture' },
    ]);
    expect(rows[0].text).toBe('Fourniture');
  });

  it('ignore les fragments vides', () => {
    expect(groupPdfRows([{ page: 1, x: 1, y: 1, text: '   ' }])).toEqual([]);
  });
});

describe('lecture d’une ligne d’ouvrage', () => {
  it('lit désignation, quantité, unité, prix unitaire et total vérifié', () => {
    expect(parseItemRow('Fourniture et pose de carrelage 25,50 m² 45,00 1 147,50')).toEqual({
      designation: 'Fourniture et pose de carrelage', quantity: 25.5, unit: 'm²',
      unitPriceHt: 45, totalHt: 1147.5, vatPercent: null, status: 'verifiee',
    });
  });

  it('garde dans la désignation les nombres qui ne sont pas des colonnes', () => {
    expect(parseItemRow('Prise de courant 16A 12 u 38,50 462,00')).toMatchObject({
      designation: 'Prise de courant 16A', quantity: 12, unit: 'u', unitPriceHt: 38.5, totalHt: 462, status: 'verifiee',
    });
    expect(parseItemRow('Tube PER 16 50 ml 2,10 105,00')).toMatchObject({
      designation: 'Tube PER 16', quantity: 50, unit: 'ml', unitPriceHt: 2.1, totalHt: 105,
    });
  });

  it('accepte l’unité avant la quantité et lève l’ambiguïté des milliers par le contrôle', () => {
    expect(parseItemRow('Dépose cloison m2 3 120,00 360,00')).toMatchObject({
      designation: 'Dépose cloison', quantity: 3, unit: 'm²', unitPriceHt: 120, totalHt: 360, status: 'verifiee',
    });
    expect(parseItemRow('Pose 1 1 250,00 1 250,00')).toMatchObject({
      designation: 'Pose', quantity: 1, unitPriceHt: 1250, totalHt: 1250, status: 'verifiee',
    });
  });

  it('normalise les unités courantes et accepte l’unité collée à la quantité', () => {
    expect(parseItemRow('Installation de chantier 1 Forfait 450,00 450,00')).toMatchObject({ quantity: 1, unit: 'forfait' });
    expect(parseItemRow('Chape 12m2 18,00 216,00')).toMatchObject({ designation: 'Chape', quantity: 12, unit: 'm²' });
    expect(parseItemRow('Béton 2,5 M3 140,00 350,00')).toMatchObject({ quantity: 2.5, unit: 'm³' });
  });

  it('lit le taux de TVA de la ligne, avec ou sans signe pour cent', () => {
    expect(parseItemRow('Peinture plafond 40 m² 12,00 10 % 480,00')).toMatchObject({ vatPercent: 10, totalHt: 480, status: 'verifiee' });
    expect(parseItemRow('Peinture murs 40 m² 12,00 20 480,00')).toMatchObject({ vatPercent: 20, quantity: 40, unitPriceHt: 12 });
    expect(parseItemRow('Isolation 10 m² 30,00 300,00 5,5%')).toMatchObject({ vatPercent: 5.5, totalHt: 300 });
  });

  it('accepte l’arrondi d’un prix unitaire affiché au centime', () => {
    expect(parseItemRow('Joint 3 m² 10,34 31,01')).toMatchObject({ status: 'verifiee', unitPriceHt: 10.34, totalHt: 31.01 });
  });

  it('signale un total qui ne correspond pas à la quantité et au prix', () => {
    expect(parseItemRow('Enduit 10 m² 12,00 125,00')).toMatchObject({
      designation: 'Enduit', quantity: 10, unitPriceHt: 12, totalHt: 125, status: 'ecart',
    });
  });

  it('déduit une quantité de 1 quand seul le montant est imprimé', () => {
    expect(parseItemRow('Évacuation des gravats 350,00')).toEqual({
      designation: 'Évacuation des gravats', quantity: 1, unit: 'forfait', unitPriceHt: 350, totalHt: 350,
      vatPercent: null, status: 'deduite',
    });
    expect(parseItemRow('Mise en service 150,00 150,00')).toMatchObject({ quantity: 1, unitPriceHt: 150, status: 'deduite' });
  });

  it('retire la numérotation de tête mais pas une quantité de désignation', () => {
    expect(parseItemRow('1.2 Dépose porte 1 u 80,00 80,00')).toMatchObject({ designation: 'Dépose porte' });
    expect(parseItemRow('2 portes isoplanes 2 u 95,00 190,00')).toMatchObject({ designation: '2 portes isoplanes', quantity: 2 });
  });

  it('lit les montants entiers, les majuscules et les références techniques', () => {
    expect(parseItemRow('Pose 3 u 120 360')).toMatchObject({ quantity: 3, unitPriceHt: 120, totalHt: 360, status: 'verifiee' });
    expect(parseItemRow('DÉPOSE CARRELAGE 25 M2 15,00 375,00')).toMatchObject({ designation: 'DÉPOSE CARRELAGE', unit: 'm²' });
    expect(parseItemRow('Câble R2V 3G2,5 100 ml 1,20 120,00')).toMatchObject({ designation: 'Câble R2V 3G2,5', quantity: 100 });
    expect(parseItemRow('Spots LED 12 u 25,00 € 300,00 €')).toMatchObject({ quantity: 12, unitPriceHt: 25, totalHt: 300 });
    expect(parseItemRow('Ragréage 1.250 m² 8,00 10 000,00')).toMatchObject({ quantity: 1250, totalHt: 10000, status: 'verifiee' });
  });

  it.each([
    'Pose 3 u 120 365',
    'Tél. 04 67 12 34 56',
    'Devis du 12/11/2025',
    'Fourniture et pose',
    '350,00',
  ])('ne lit aucune ligne d’ouvrage dans « %s »', (text) => {
    expect(parseItemRow(text)).toBeNull();
  });
});

const sample: PdfRow[] = [
  row(1, 800, 'ENTREPRISE DUPONT BTP'),
  row(1, 780, '12 rue des Artisans 34000 Montpellier'),
  row(1, 760, 'Tél. 04 67 12 34 56'),
  row(1, 700, 'DEVIS N° 2025-114'),
  row(1, 650, 'Désignation Qté U PU HT Total HT'),
  row(1, 630, 'LOT 1 - DÉMOLITION'),
  row(1, 610, "Dépose de l'ancien carrelage 25 m² 15,00 375,00"),
  row(1, 598, 'y compris évacuation en décharge'),
  row(1, 580, 'Évacuation des gravats 1 forfait 250,00 250,00'),
  row(1, 560, 'Lot 2 - Carrelage'),
  row(1, 540, 'Fourniture et pose carrelage 25 m² 52,00 1 300,00'),
  row(1, 520, 'Total LOT 2 1 300,00'),
  row(1, 60, 'SARL au capital de 10 000 € - SIRET 123 456 789 00012'),
  row(1, 40, 'Page 1/2'),
  row(2, 800, 'Plinthes assorties 18 ml 9,50 171,00'),
  row(2, 700, 'Total HT 2 096,00'),
  row(2, 680, 'TVA 10 % 209,60'),
  row(2, 660, 'Total TTC 2 305,60'),
  row(2, 640, 'Bon pour accord, date et signature'),
];

describe('analyse d’un devis complet', () => {
  const analysis = analyzeQuoteRows(sample);

  it('ignore l’en-tête de l’entreprise avant le tableau et les mentions légales', () => {
    expect(analysis.headerFound).toBe(true);
    const postes = analysis.categories.flatMap((category) => category.lines.map((line) => line.poste));
    expect(postes).toEqual([
      "Dépose de l'ancien carrelage", 'Évacuation des gravats', 'Fourniture et pose carrelage', 'Plinthes assorties',
    ]);
  });

  it('range les lignes sous leurs lots, à travers les pages', () => {
    expect(analysis.categories.map((category) => [category.name, category.lines.length])).toEqual([
      ['LOT 1 - DÉMOLITION', 2], ['Lot 2 - Carrelage', 2],
    ]);
    expect(analysis.categories[1].lines[1].page).toBe(2);
  });

  it('rattache la ligne de suite à la description de l’ouvrage précédent', () => {
    expect(analysis.categories[0].lines[0].description).toBe('y compris évacuation en décharge');
  });

  it('relève le total HT imprimé et le taux de TVA du récapitulatif', () => {
    expect(analysis.documentTotalHt).toBe(2096);
    expect(analysis.vatRates).toEqual([10]);
    expect(analysis.discountDetected).toBe(false);
  });

  it('propose chaque ligne incluse, avec une clé stable', () => {
    const lines = analysis.categories.flatMap((category) => category.lines);
    expect(lines.every((line) => line.included)).toBe(true);
    expect(new Set(lines.map((line) => line.key)).size).toBe(lines.length);
    expect(analyzeQuoteRows(sample).categories[0].lines[0].key).toBe(lines[0].key);
  });

  it('sans tableau repéré, garde les lignes chiffrées et un lot par défaut', () => {
    const result = analyzeQuoteRows([
      row(1, 700, 'Madame Martin'),
      row(1, 680, 'Pose évier 1 u 180,00 180,00'),
      row(1, 660, 'Remise 5 % -9,00'),
    ]);
    expect(result.headerFound).toBe(false);
    expect(result.categories).toHaveLength(1);
    expect(result.categories[0].name).toBe('Travaux importés');
    expect(result.categories[0].lines.map((line) => line.poste)).toEqual(['Pose évier']);
    expect(result.discountDetected).toBe(true);
  });

  it('ne prend pas une ligne éloignée ou d’une autre page pour une suite de désignation', () => {
    const result = analyzeQuoteRows([
      row(1, 700, 'Désignation Quantité Prix Total'),
      row(1, 680, 'Pose évier 1 u 180,00 180,00'),
      row(1, 400, 'Conditions de paiement à réception'),
      row(2, 800, 'Validité de l’offre trois mois'),
    ]);
    expect(result.categories[0].lines[0].description).toBe('');
  });
});

function editable(): ImportCategory[] {
  return analyzeQuoteRows(sample).categories;
}

describe('préparation de l’enregistrement', () => {
  it('recalcule les montants par ligne, lot et devis avec la TVA par défaut', () => {
    const result = buildImportPayload(editable(), 10);
    expect(result.errors).toEqual([]);
    expect(result.categories.map((category) => category.name)).toEqual(['LOT 1 - DÉMOLITION', 'Lot 2 - Carrelage']);
    expect(result.categories[0].items[0]).toEqual({
      poste: "Dépose de l'ancien carrelage", description: 'y compris évacuation en décharge',
      quantity: 25, unit: 'm²', unit_price_ht: 15, tva_percent: 10,
    });
    expect(result.totals).toEqual({ ht: 2096, tva: 209.6, ttc: 2305.6 });
  });

  it('préfère le taux lu sur la ligne au taux par défaut', () => {
    const categories = editable();
    categories[0].lines[0].vatPercent = 20;
    const result = buildImportPayload(categories, 10);
    expect(result.categories[0].items[0].tva_percent).toBe(20);
    expect(result.totals.tva).toBe(247.1);
  });

  it('écarte les lignes exclues et les lots vidés', () => {
    const categories = editable();
    categories[0].lines.forEach((line) => { line.included = false; });
    const result = buildImportPayload(categories, 10);
    expect(result.categories.map((category) => category.name)).toEqual(['Lot 2 - Carrelage']);
    expect(result.totals.ht).toBe(1471);
  });

  it('refuse une ligne incomplète en nommant le lot et la ligne', () => {
    const categories = editable();
    categories[1].lines[0].quantity = 0;
    categories[1].lines[1].poste = '  ';
    categories[0].name = '';
    expect(buildImportPayload(categories, 10).errors).toEqual([
      'Lot 1 : le nom du lot est obligatoire.',
      'Lot 2, ligne 1 : la quantité doit être supérieure à zéro.',
      'Lot 2, ligne 2 : la désignation est obligatoire.',
    ]);
  });

  it('exige un taux de TVA autorisé', () => {
    expect(buildImportPayload(editable(), null).errors[0]).toBe('Lot 1, ligne 1 : choisissez un taux de TVA.');
    const categories = editable();
    categories[0].lines[0].vatPercent = 7;
    expect(buildImportPayload(categories, 10).errors).toEqual(['Lot 1, ligne 1 : le taux de TVA doit être 0, 2,1, 5,5, 10 ou 20 %.']);
  });

  it('refuse un import sans ligne', () => {
    const categories = editable();
    categories.forEach((category) => category.lines.forEach((line) => { line.included = false; }));
    expect(buildImportPayload(categories, 10).errors).toEqual(['Gardez au moins une ligne à importer.']);
  });
});

describe('rapprochement avec le total imprimé', () => {
  it.each([
    [2096, 2096, 'concordant', 0],
    [2096.01, 2096, 'concordant', 0.01],
    [2000, 2096, 'ecart', -96],
    [2096, null, 'absent', null],
  ] as const)('%d contre %s : %s', (computed, printed, status, difference) => {
    expect(reconcileImportTotal(computed, printed)).toEqual({ status, difference });
  });
});

describe('contrôle affiché après correction', () => {
  const line = (patch: Partial<ImportLine>): ImportLine => ({
    key: 'k', included: true, poste: 'Dépose', description: '', quantity: 25, unit: 'm²', unitPriceHt: 15,
    readTotalHt: 375, vatPercent: null, status: 'verifiee', page: 1, ...patch,
  });

  it('garde le constat de lecture tant que rien n’est corrigé', () => {
    expect(importLineCheck(line({}))).toBe('verifiee');
    expect(importLineCheck(line({ status: 'deduite' }))).toBe('deduite');
    expect(importLineCheck(line({ status: 'ecart', quantity: 18 }))).toBe('ecart');
  });

  it('ne présente plus comme contrôlée une ligne dont le montant a changé', () => {
    expect(importLineCheck(line({ quantity: 27.5, edited: true }))).toBe('modifiee');
    expect(importLineCheck(line({ quantity: Number.NaN, edited: true }))).toBe('modifiee');
  });

  it('reconnaît une correction qui redonne le total imprimé', () => {
    expect(importLineCheck(line({ status: 'ecart', quantity: 18, unitPriceHt: 9.7222, readTotalHt: 175, edited: true }))).toBe('verifiee');
  });
});
