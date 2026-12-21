import { lineCost } from './quote-margin';
import type { EstimateCategory, EstimateItem } from './pricing/engine';

/**
 * Radar anti-oubli: deterministic checks run on demand before sending a quote.
 * It never edits the quote and gives no regulatory guarantee. Each finding
 * names its reason, severity, lot and the manual action to consider.
 */

export type RadarSeverity = 'haute' | 'moyenne' | 'info';

export interface RadarFinding {
  /** Stable within one quote content: rule plus the lines it points to. */
  id: string;
  rule: string;
  severity: RadarSeverity;
  title: string;
  reason: string;
  action: string;
  /** Lot concerned, when the finding belongs to one. */
  categoryName?: string;
  lines?: { categoryIndex: number; itemIndex: number }[];
}

export interface RadarInput {
  categories: EstimateCategory[];
  options_not_included?: string | null;
  special_conditions?: string | null;
  execution_delay?: string | null;
  payment_terms?: string | null;
}

export function foldText(text: string | null | undefined): string {
  return (text ?? '').toLocaleLowerCase('fr-FR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
}

function lineText(item: EstimateItem): string {
  return foldText(`${item.poste} ${item.description ?? ''}`);
}

function hasAny(text: string, words: readonly string[]): boolean {
  return words.some((word) => new RegExp(`\\b${word}`).test(text));
}

const SEVERITY_ORDER: Record<RadarSeverity, number> = { haute: 0, moyenne: 1, info: 2 };

/** Trade rules: a lot that suggests work usually comes with companion work. */
const COMPANIONS: { rule: string; trigger: readonly string[]; companion: readonly string[]; title: string; reason: string; action: string; severity: RadarSeverity }[] = [
  {
    rule: 'evacuation', severity: 'moyenne',
    trigger: ['demoli', 'depose', 'decroutage', 'arrachage', 'curage'],
    companion: ['evacuation', 'gravat', 'benne', 'decharge', 'dechetterie', 'dechet', 'enlevement'],
    title: 'Évacuation des gravats non chiffrée',
    reason: 'Le devis prévoit de la dépose ou de la démolition, sans ligne d’évacuation, de benne ou de déchetterie.',
    action: 'Ajoutez l’évacuation et le traitement des déchets, ou précisez qu’ils sont inclus ou exclus.',
  },
  {
    rule: 'peinture-preparation', severity: 'info',
    trigger: ['peinture', 'peindre', 'laque'],
    companion: ['preparation', 'rebouchage', 'enduit', 'poncage', 'lessivage', 'impression', 'sous-couche', 'sous couche'],
    title: 'Préparation des supports avant peinture',
    reason: 'Des travaux de peinture sont chiffrés sans préparation des supports (rebouchage, enduit, ponçage, impression).',
    action: 'Vérifiez l’état des supports et ajoutez la préparation, ou indiquez qu’elle est incluse.',
  },
  {
    rule: 'carrelage-support', severity: 'info',
    trigger: ['carrelage sol', 'carrelage au sol', 'pose de carrelage', 'parquet', 'sol souple', 'lino'],
    companion: ['ragreage', 'primaire', 'chape', 'sous-couche', 'sous couche', 'preparation'],
    title: 'Préparation du sol avant revêtement',
    reason: 'Un revêtement de sol est chiffré sans ragréage, primaire ni chape.',
    action: 'Contrôlez la planéité du support et ajoutez sa préparation si nécessaire.',
  },
  {
    rule: 'sanitaire-raccordement', severity: 'info',
    trigger: ['receveur', 'baignoire', 'lavabo', 'vasque', 'wc', 'evier', 'douche'],
    companion: ['raccordement', 'alimentation', 'evacuation', 'siphon', 'robinetterie', 'mitigeur', 'bonde'],
    title: 'Raccordements des appareils sanitaires',
    reason: 'Des appareils sanitaires sont posés sans raccordement, robinetterie ni évacuation chiffrés.',
    action: 'Vérifiez que l’alimentation, l’évacuation et la robinetterie sont prévues ou fournies par le client.',
  },
];

const SITE_PROTECTION = ['protection', 'bachage', 'nettoyage', 'nettoyage de fin', 'repli'];

export function runQuoteRadar(input: RadarInput): RadarFinding[] {
  const findings: RadarFinding[] = [];
  const allLines: { categoryIndex: number; itemIndex: number; item: EstimateItem; text: string; categoryName: string }[] = [];

  input.categories.forEach((category, categoryIndex) => {
    if (category.items.length === 0) {
      findings.push({
        id: `lot-vide:${categoryIndex}`, rule: 'lot-vide', severity: 'moyenne', categoryName: category.name,
        title: 'Lot sans ligne', reason: `Le lot « ${category.name} » ne contient aucune ligne.`,
        action: 'Chiffrez ce lot ou supprimez-le avant l’envoi.',
      });
    }
    category.items.forEach((item, itemIndex) => {
      allLines.push({ categoryIndex, itemIndex, item, text: lineText(item), categoryName: category.name });
    });
  });

  for (const { categoryIndex, itemIndex, item, categoryName } of allLines) {
    const ref = { categoryIndex, itemIndex };
    const label = item.poste.trim() || `Ligne ${categoryIndex + 1}.${itemIndex + 1}`;
    if (!item.poste.trim()) {
      findings.push({ id: `sans-intitule:${categoryIndex}.${itemIndex}`, rule: 'sans-intitule', severity: 'haute', categoryName, lines: [ref],
        title: 'Ligne sans intitulé', reason: `La ligne ${categoryIndex + 1}.${itemIndex + 1} n’a pas d’intitulé : le client ne saura pas ce qu’il paie.`,
        action: 'Décrivez la prestation ou supprimez la ligne.' });
    }
    if (!(item.quantity > 0)) {
      findings.push({ id: `quantite:${categoryIndex}.${itemIndex}`, rule: 'quantite', severity: 'haute', categoryName, lines: [ref],
        title: 'Quantité nulle', reason: `« ${label} » a une quantité nulle ou invalide.`, action: 'Saisissez la quantité réelle.' });
    } else if (foldText(item.unit) === 'u' && !Number.isInteger(item.quantity)) {
      findings.push({ id: `unite-fraction:${categoryIndex}.${itemIndex}`, rule: 'unite-fraction', severity: 'info', categoryName, lines: [ref],
        title: 'Quantité fractionnaire à l’unité', reason: `« ${label} » compte ${item.quantity.toLocaleString('fr-FR')} unités.`,
        action: 'Vérifiez l’unité (m², ml, forfait) ou arrondissez la quantité.' });
    }
    if (item.poste.trim() && item.quantity > 0 && !(item.unit_price_ht > 0)) {
      findings.push({ id: `prix-nul:${categoryIndex}.${itemIndex}`, rule: 'prix-nul', severity: 'haute', categoryName, lines: [ref],
        title: 'Prestation à 0 €', reason: `« ${label} » est chiffrée à 0 € HT.`,
        action: 'Indiquez le prix, ou précisez « offert » dans la description si c’est voulu.' });
    }
    if ((item.amount_ht ?? 0) > 0 && lineCost(item) === null) {
      findings.push({ id: `cout:${categoryIndex}.${itemIndex}`, rule: 'cout', severity: 'info', categoryName, lines: [ref],
        title: 'Coût interne inconnu', reason: `« ${label} » n’a pas de coût prévu : la marge du devis n’est pas calculable.`,
        action: 'Renseignez matériaux et main-d’œuvre dans la vue Rentabilité.' });
    }
  }

  // Duplicates: same wording and unit, anywhere in the quote.
  const byKey = new Map<string, typeof allLines>();
  for (const line of allLines) {
    if (!line.item.poste.trim()) continue;
    const key = `${foldText(line.item.poste)}|${foldText(line.item.unit)}`;
    byKey.set(key, [...(byKey.get(key) ?? []), line]);
  }
  for (const group of Array.from(byKey.values())) {
    if (group.length < 2) continue;
    const refs = group.map(({ categoryIndex, itemIndex }) => ({ categoryIndex, itemIndex }));
    const prices = new Set(group.map((line) => line.item.unit_price_ht));
    const where = group.map((line) => `${line.categoryIndex + 1}.${line.itemIndex + 1}`).join(', ');
    findings.push({
      id: `doublon:${where}`, rule: 'doublon', severity: prices.size > 1 ? 'haute' : 'moyenne',
      categoryName: group.every((line) => line.categoryName === group[0].categoryName) ? group[0].categoryName : undefined, lines: refs,
      title: prices.size > 1 ? 'Même prestation à des prix différents' : 'Prestation en double',
      reason: `« ${group[0].item.poste.trim()} » apparaît ${group.length} fois (lignes ${where})${prices.size > 1 ? ' avec des prix unitaires différents' : ''}.`,
      action: 'Fusionnez les lignes ou précisez ce qui les distingue dans leur description.',
    });
  }

  // Companion work possibly forgotten.
  const quoteText = allLines.map((line) => line.text).join(' | ');
  for (const rule of COMPANIONS) {
    const triggers = allLines.filter((line) => hasAny(line.text, rule.trigger));
    if (triggers.length === 0 || hasAny(quoteText, rule.companion)) continue;
    findings.push({
      id: `${rule.rule}:${triggers.map((line) => `${line.categoryIndex}.${line.itemIndex}`).join(',')}`,
      rule: rule.rule, severity: rule.severity, title: rule.title, reason: rule.reason, action: rule.action,
      categoryName: triggers[0].categoryName, lines: triggers.map(({ categoryIndex, itemIndex }) => ({ categoryIndex, itemIndex })),
    });
  }
  if (allLines.length >= 3 && !hasAny(quoteText, SITE_PROTECTION) && !hasAny(foldText(input.special_conditions), SITE_PROTECTION)) {
    findings.push({ id: 'protection-nettoyage', rule: 'protection-nettoyage', severity: 'info',
      title: 'Protection et nettoyage de chantier', reason: 'Aucune ligne ni condition ne mentionne la protection des existants ou le nettoyage de fin de chantier.',
      action: 'Ajoutez-les, ou indiquez qu’ils sont compris dans les prix.' });
  }

  // Hypotheses and exclusions.
  if (allLines.length > 0 && !foldText(input.options_not_included)) {
    findings.push({ id: 'exclusions', rule: 'exclusions', severity: 'moyenne',
      title: 'Exclusions non précisées', reason: 'La rubrique « options non comprises » est vide.',
      action: 'Listez ce qui n’est pas compris (fournitures client, réseaux, imprévus) pour limiter les litiges.' });
  }
  if (allLines.length > 0 && !foldText(input.execution_delay)) {
    findings.push({ id: 'delai', rule: 'delai', severity: 'info',
      title: 'Délai d’exécution absent', reason: 'Le devis n’indique pas de délai d’exécution.', action: 'Précisez la durée ou la date de début prévue.' });
  }
  const reducedVat = allLines.some((line) => line.item.tva_percent === 10 || line.item.tva_percent === 5.5);
  if (reducedVat && !/attestation/.test(foldText(`${input.special_conditions ?? ''} ${input.options_not_included ?? ''}`))) {
    findings.push({ id: 'tva-reduite', rule: 'tva-reduite', severity: 'info',
      title: 'TVA réduite : justificatif client', reason: 'Des lignes sont à 10 % ou 5,5 %. Ces taux supposent des conditions à vérifier auprès du client.',
      action: 'Vérifiez l’éligibilité et mentionnez le justificatif attendu dans les conditions. Ce contrôle n’est pas un avis fiscal.' });
  }

  return findings.sort((left, right) => SEVERITY_ORDER[left.severity] - SEVERITY_ORDER[right.severity]);
}

/** Fingerprint of everything the radar reads. A change invalidates stored statuses. */
export function radarFingerprint(input: RadarInput): string {
  const source = JSON.stringify([
    input.categories.map((category) => [category.name, category.items.map((item) => [item.poste, item.description, item.quantity, item.unit, item.unit_price_ht, item.tva_percent, lineCost(item)])]),
    input.options_not_included ?? '', input.special_conditions ?? '', input.execution_delay ?? '',
  ]);
  let hash = 0x811c9dc5;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}
