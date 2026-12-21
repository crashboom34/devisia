import { describe, expect, it } from 'vitest';
import type { EstimateCategory, EstimateItem } from '../lib/pricing/engine';
import { radarFingerprint, runQuoteRadar, type RadarInput } from '../lib/quote-radar';

function line(poste: string, overrides: Partial<EstimateItem> = {}): EstimateItem {
  const quantity = overrides.quantity ?? 1;
  const unit_price_ht = overrides.unit_price_ht ?? 100;
  return {
    poste, description: '', quantity, unit: 'u', unit_price_ht, amount_ht: quantity * unit_price_ht,
    tva_percent: 20, tva_amount: 0, amount_ttc: 0, materials_cost: 10, labor_cost: 10, ...overrides,
  };
}

function lot(name: string, items: EstimateItem[]): EstimateCategory {
  return { name, description: '', items, subtotal_ht: 0, subtotal_tva: 0, subtotal_ttc: 0 };
}

const complete: Omit<RadarInput, 'categories'> = {
  options_not_included: 'Fournitures du client', execution_delay: '3 semaines',
  special_conditions: 'Protection des sols et nettoyage de fin de chantier compris',
};

function rules(input: RadarInput) {
  return runQuoteRadar(input).map((finding) => finding.rule);
}

describe('radar anti-oubli : contrôles déterministes', () => {
  it('ne signale rien sur un devis propre', () => {
    expect(runQuoteRadar({ ...complete, categories: [lot('Électricité', [line('Prise 16 A', { quantity: 4 }), line('Tableau électrique')])] })).toEqual([]);
  });

  it('signale une ligne sans intitulé, une quantité nulle et un prix nul en gravité haute', () => {
    const findings = runQuoteRadar({ ...complete, categories: [lot('Lot', [line('  '), line('Plinthes', { quantity: 0 }), line('Faïence', { unit_price_ht: 0 })])] });
    expect(findings.filter((finding) => finding.severity === 'haute').map((finding) => finding.rule).sort()).toEqual(['prix-nul', 'quantite', 'sans-intitule']);
    expect(findings.find((finding) => finding.rule === 'prix-nul')).toMatchObject({ categoryName: 'Lot', lines: [{ categoryIndex: 0, itemIndex: 2 }] });
  });

  it('signale une quantité fractionnaire seulement à l’unité', () => {
    expect(rules({ ...complete, categories: [lot('Lot', [line('Spot', { quantity: 2.5 })])] })).toContain('unite-fraction');
    expect(rules({ ...complete, categories: [lot('Lot', [line('Enduit', { quantity: 2.5, unit: 'm²' })])] })).not.toContain('unite-fraction');
  });

  it('signale un lot vide', () => {
    const findings = runQuoteRadar({ ...complete, categories: [lot('Électricité', [line('Prise')]), lot('Peinture', [])] });
    expect(findings).toContainEqual(expect.objectContaining({ rule: 'lot-vide', categoryName: 'Peinture', severity: 'moyenne' }));
  });

  it('distingue un doublon d’une même prestation à deux prix', () => {
    const same = runQuoteRadar({ ...complete, categories: [lot('A', [line('Pose de prise')]), lot('B', [line('pose de PRISE')])] });
    expect(same).toContainEqual(expect.objectContaining({ rule: 'doublon', severity: 'moyenne', title: 'Prestation en double' }));
    const priced = runQuoteRadar({ ...complete, categories: [lot('A', [line('Pose de prise'), line('Pose de prise', { unit_price_ht: 80 })])] });
    expect(priced).toContainEqual(expect.objectContaining({ rule: 'doublon', severity: 'haute', categoryName: 'A' }));
    expect(rules({ ...complete, categories: [lot('A', [line('Plinthe', { unit: 'ml' }), line('Plinthe', { unit: 'u' })])] })).not.toContain('doublon');
  });

  it('signale l’évacuation oubliée après une dépose, sans accent requis', () => {
    expect(rules({ ...complete, categories: [lot('Démolition', [line('Dépose de la baignoire existante')])] })).toContain('evacuation');
    expect(rules({ ...complete, categories: [lot('Démolition', [line('Dépose baignoire'), line('Évacuation des gravats en déchetterie')])] })).not.toContain('evacuation');
  });

  it.each([
    ['peinture-preparation', [line('Peinture murs et plafonds', { unit: 'm²', quantity: 40 })], [line('Rebouchage et ponçage', { unit: 'm²', quantity: 40 })]],
    ['carrelage-support', [line('Pose de carrelage 60x60', { unit: 'm²', quantity: 12 })], [line('Ragréage fibré', { unit: 'm²', quantity: 12 })]],
    ['sanitaire-raccordement', [line('Receveur extra-plat')], [line('Mitigeur thermostatique')]],
  ])('règle métier %s : déclenchée seule, levée par le complément', (rule, trigger, companion) => {
    expect(rules({ ...complete, categories: [lot('Lot', trigger)] })).toContain(rule);
    expect(rules({ ...complete, categories: [lot('Lot', [...trigger, ...companion])] })).not.toContain(rule);
  });

  it('demande les exclusions, le délai, la protection et rappelle le justificatif de TVA réduite', () => {
    const findings = runQuoteRadar({ categories: [lot('Lot', [line('A', { tva_percent: 10 }), line('B'), line('C')])] });
    expect(findings.map((finding) => finding.rule)).toEqual(expect.arrayContaining(['exclusions', 'delai', 'protection-nettoyage', 'tva-reduite']));
    expect(findings.find((finding) => finding.rule === 'tva-reduite')?.action).toContain('n’est pas un avis fiscal');
    expect(rules({ ...complete, special_conditions: `${complete.special_conditions}. Attestation TVA à fournir.`, categories: [lot('Lot', [line('A', { tva_percent: 10 })])] })).not.toContain('tva-reduite');
  });

  it('signale le coût interne inconnu en information', () => {
    const findings = runQuoteRadar({ ...complete, categories: [lot('Lot', [line('A', { materials_cost: undefined, labor_cost: undefined })])] });
    expect(findings).toEqual([expect.objectContaining({ rule: 'cout', severity: 'info' })]);
  });

  it('trie par gravité et garde des identifiants uniques', () => {
    const findings = runQuoteRadar({ categories: [lot('Lot', [line(''), line('Dépose cloison'), line('Dépose cloison')]), lot('Vide', [])] });
    const order = { haute: 0, moyenne: 1, info: 2 };
    expect(findings.map((finding) => order[finding.severity])).toEqual([...findings.map((finding) => order[finding.severity])].sort());
    expect(new Set(findings.map((finding) => finding.id)).size).toBe(findings.length);
  });
});

describe('empreinte du radar', () => {
  const base: RadarInput = { ...complete, categories: [lot('Lot', [line('Prise')])] };

  it('reste stable pour un contenu identique', () => {
    expect(radarFingerprint(base)).toBe(radarFingerprint(structuredClone(base)));
    expect(radarFingerprint(base)).toMatch(/^[0-9a-f]{8}$/);
  });

  it.each([
    ['quantité', { categories: [lot('Lot', [line('Prise', { quantity: 2 })])] }],
    ['coût', { categories: [lot('Lot', [line('Prise', { materials_cost: 11 })])] }],
    ['exclusions', { options_not_included: 'Autre' }],
  ])('change quand %s change', (_label, change) => {
    expect(radarFingerprint({ ...base, ...change })).not.toBe(radarFingerprint(base));
  });

  it('ignore ce que le radar ne lit pas', () => {
    expect(radarFingerprint({ ...base, payment_terms: 'Virement' })).toBe(radarFingerprint(base));
  });
});
