import { describe, expect, it } from 'vitest';
import { matchReceipt, parseLibrary, prepareDecision } from '../lib/library/workspace';
import { lineForCustomer, preview, toFields, readFields } from '../lib/library/preview';

const id = (n: number) => '18000000-0000-4000-8000-' + String(n).padStart(12, '0');
const project = id(1), org = id(2);
const model = { mechanismCents: 480, minutes: 15, hourlyCents: 4600, saleCents: 2500,
  priceDate: '2026-01-15', source: 'Fiche commune EL-01 v1' };
const manual = { mechanismCents: 456, minutes: 12, hourlyCents: 4600, saleCents: 2450,
  priceDate: '2026-12-04', source: 'Relevé atelier du 4 décembre' };
const revised = { ...manual, minutes: 14, saleCents: 2520, source: 'Chronométrage sur site' };
const base = { projectId: project, organizationId: org, canSave: true, revision: 0, asOf: '2026-12-14',
  fingerprint: 'd'.repeat(64), model: 'EL-01@1', accepted: { number: 'DEV-TCE-001', version: 1, quantity: 21, saleCents: 2500 },
  draft: { number: 'DEV-OUV-002', quantity: 21, saleCents: 2500, version: null }, versions: [], applications: [] };
const first = { version: 1, requestId: id(10), createdAt: '2026-12-14T19:00:00+00:00', parameters: model };
const second = { version: 2, requestId: id(11), createdAt: '2026-12-14T19:01:00Z', parameters: manual };
const application = { version: 2, requestId: id(12), createdAt: '2026-12-14T19:02:00.128191+00:00',
  saleCents: 2450, costCents: 29946 };
const copied = { ...base, revision: 1, versions: [first] };
const ready = { ...base, revision: 2, versions: [first, second] };
const linked = { ...ready, revision: 3, applications: [application], fingerprint: 'a'.repeat(64),
  draft: { ...base.draft, saleCents: 2450, version: 2 } };
const read = (o: unknown) => parseLibrary(o, project, org);

describe('Ouvrages · autorité du serveur et version du devis', () => {
  it('n’accepte que le projet, le modèle et les champs attendus', () => {
    expect(read(base)).toEqual(base);
    expect(read(linked)).toEqual(linked);
    expect(read({ ...linked, canSave: false })?.canSave).toBe(false);
    for (const patch of [
      { projectId: id(3) }, { organizationId: id(3) }, { revision: 2 }, { canSave: 'true' },
      { fingerprint: '0' }, { model: 'EL-01@2' }, { asOf: '2026-12-15' }, { provider: true },
      { accepted: { ...base.accepted, quantity: 22 } }, { accepted: { ...base.accepted, version: 2 } },
      { draft: { ...linked.draft, number: 'DEV-TCE-001' } }, { draft: { ...linked.draft, saleCents: 2500 } },
      { draft: { ...linked.draft, version: null } }, { draft: { ...linked.draft, materials_cost: 5 } },
      { versions: [second, first] }, { versions: [{ ...first, parameters: manual }, second] },
      { versions: [first, { ...second, parameters: model }] }, { applications: [null] },
    ]) expect(read({ ...linked, ...patch })).toBeNull();
    expect(parseLibrary({ ...base, projectId: 'x' }, 'x', org)).toBeNull();
  });

  it('refuse une écriture inventée, en double, antérieure à sa version ou au coût incohérent', () => {
    for (const patch of [
      { version: 1 }, { version: 3 }, { version: 2.5 }, { costCents: 29945 }, { saleCents: 2449 },
      { createdAt: '2025-03-04T12:23:00Z' }, { createdAt: '2026-02-29T12:00:00Z' },
      { requestId: id(10) }, { requestId: '' }, { rawPrice: 1 },
    ]) expect(read({ ...linked, applications: [{ ...application, ...patch }] })).toBeNull();
    expect(read({ ...linked, revision: 4, applications: [application, { ...application, requestId: id(13) }] })).toBeNull();
    expect(read({ ...linked, revision: 4, versions: [...linked.versions,
      { ...second, version: 3, requestId: id(13) }] })).toBeNull();
  });

  it('sépare import, décision de prix, aperçu et choix explicite de la version', () => {
    const target = read(base)!;
    const copy = prepareDecision(target, { action: 'copy' }, id(10));
    expect(copy).toEqual({ p_project_id: project, p_expected_revision: 0, p_fingerprint: base.fingerprint,
      p_action: 'copy', p_parameters: null, p_version: 0, p_draft: null, p_request_id: id(10) });
    expect(prepareDecision(read(copied)!, { action: 'copy' }, id(14))).toBeNull();
    expect(prepareDecision(target, { action: 'revise', parameters: manual }, id(10))).toBeNull();
    for (const p of [model, { ...manual, source: model.source }, { ...manual, minutes: 0 },
      { ...manual, priceDate: '2026-01-15' }, { ...manual, sales: 0 }]) {
      expect(prepareDecision(read(copied)!, { action: 'revise', parameters: p }, id(14))).toBeNull();
    }
    const edit = prepareDecision(read(copied)!, { action: 'revise', parameters: manual }, id(11));
    expect(edit).toMatchObject({ p_action: 'revise', p_version: 1, p_parameters: manual, p_draft: null });
    expect(prepareDecision(read(ready)!, { action: 'revise', parameters: manual }, id(14))).toBeNull();
    expect(prepareDecision(read(ready)!, { action: 'revise', parameters: revised }, id(14))).toBeTruthy();
    for (const n of [0, 1, 3, 1.5, NaN]) expect(prepareDecision(read(ready)!, { action: 'apply', version: n }, id(12))).toBeNull();
    const apply = { action: 'apply', version: 2 } as const;
    expect(prepareDecision(read(ready)!, apply, id(12))).toMatchObject({ p_action: 'apply', p_version: 2,
      p_parameters: null, p_draft: 'DEV-OUV-002', p_expected_revision: 2 });
    expect(prepareDecision(read(ready)!, apply, id(11))).toBeNull();
    expect(prepareDecision(read(linked)!, apply, id(14))).toBeNull();
    expect(prepareDecision(read({ ...ready, canSave: false })!, apply, id(12))).toBeNull();
  });

  it('confirme le résultat sauvegardé, même après une révision concurrente ultérieure', () => {
    const request = prepareDecision(read(ready)!, { action: 'apply', version: 2 }, id(12))!;
    const receipt = { action: 'apply', version: 2, requestId: id(12) };
    expect(matchReceipt(receipt, request, read(linked)!)).toBe(true);
    expect(matchReceipt(receipt, request, read(ready)!)).toBe(false);
    const later = read({ ...linked, revision: 4, versions: [...linked.versions,
      { version: 3, createdAt: '2026-12-14T19:03:00Z', parameters: revised, requestId: id(13) }] })!;
    expect(matchReceipt(receipt, request, later)).toBe(true);
    for (const patch of [{ action: 'copy' }, { version: 3 }, { requestId: id(10) }, { token: 'no' }]) {
      expect(matchReceipt({ ...receipt, ...patch }, request, read(linked)!)).toBe(false);
    }
    const revise = prepareDecision(read(copied)!, { action: 'revise', parameters: manual }, id(11))!;
    const approval = { action: 'revise', version: 2, requestId: id(11) };
    expect(matchReceipt(approval, revise, later)).toBe(true);
    expect(matchReceipt(approval, { ...revise, p_parameters: revised }, later)).toBe(false);
    expect(matchReceipt(approval, { ...revise, p_project_id: id(9) }, later)).toBe(false);
  });
});

describe('Ouvrages · saisie, comparaison et projection client', () => {
  it('sépare coût, temps et vente, arrondit le lot complet une seule fois', () => {
    expect(preview(model, manual, 21)).toMatchObject({
      costDelta: -5334, saleDelta: -1050, minutesDelta: -63, grossCents: 21504,
      proposed: { materialCents: 10080, laborCents: 19320, otherCents: 546, costCents: 29946, minutes: 252 },
    });
    const fractional = { ...manual, minutes: 1, hourlyCents: 4590 };
    const plan = preview(model, fractional, 21);
    expect(plan.proposed.laborCents).toBe(1607);
    expect(plan.proposed.laborCents).not.toBe(21 * plan.unit.laborCents);
  });

  it('ne transmet que les champs du devis client et aucun coût privé', () => {
    const line = lineForCustomer({ ...manual, source: 'Texte privé à exclure' }, 21);
    expect(line).toEqual({ poste: 'Interrupteur encastré posé', unit: 'u', quantity: 21,
      unit_price_ht: 24.5, tva_percent: 20, amount_ht: 514.5, tva_amount: 102.9, amount_ttc: 617.4 });
    expect(() => lineForCustomer(manual, 0)).toThrow();
    expect(() => lineForCustomer({ ...manual, saleCents: NaN }, 1)).toThrow();
  });

  it('lit les décimales françaises sans conversion implicite', () => {
    const fields = toFields(manual);
    expect(readFields(fields)).toEqual(manual);
    expect(readFields({ ...fields, sale: '24,50', mechanism: '4.56' })).toEqual(manual);
    for (const patch of [{ minutes: '1,5' }, { minutes: '' }, { rate: '6e3' }, { rate: '-100' },
      { rate: '1,001' }, { mechanism: '0' }, { sale: '3.2.0' }, { sale: 'Infinity' },
      { priceDate: '2026-12-15' }, { source: '<script>secret' }]) {
      expect(readFields({ ...fields, ...patch })).toBeNull();
    }
  });
});
