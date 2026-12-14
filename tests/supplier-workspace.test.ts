import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { makeSupplierPdf, sheetCodes } from '../lib/suppliers/sheets';
import { approvalMatches, parseSupplierWorkspace, prepareApproval } from '../lib/suppliers/workspace';

const id = (n: number) => '17000000-0000-4000-8000-' + String(n).padStart(12, '0');
const sha = (v: string | Uint8Array) => createHash('sha256').update(v).digest('hex');
const sources = sheetCodes.map((code, i) => {
  const b = makeSupplierPdf(code);
  return { code, documentVersionId: id(i + 10), sha256: sha(b), bytes: b.length, page: 1 };
});
const digest = sha(sources.map(s => [s.code, s.documentVersionId, s.sha256, s.bytes].join(':')).sort().join('|'));
const project = id(1), org = id(2);
const blank = { projectId: project, organizationId: org, canSave: true, revision: 0,
  need: { code: 'EL-01', quantity: 21, quote: 'DEV-TCE-001', version: 1 },
  fingerprint: digest, sources, history: [] };
const read = (d: unknown) => parseSupplierWorkspace(d, project, org);
const recorded = (i: number, version: number, received: number) => {
  const { code, sha256, documentVersionId } = sources[i];
  return { revision: version, code, requestId: id(40 + version), approvedAt: '2026-12-14T09:00:00.00123+00:00',
    documentVersionId, sha256, unitCents: code === 'B' ? 645 : 4800, received };
};
const invoice = recorded(2, 1, 20), credit = recorded(3, 2, -10);
const saved = { ...blank, revision: 1, history: [invoice] };
const dual = { ...blank, revision: 2, history: [invoice, credit] };

describe('Dossier fournisseur privé', () => {
  it('ne retient aucun prix avant une décision et ignore l’ordre de retour des sources', async () => {
    const w = await read({ ...blank, sources: [...sources].reverse() });
    expect(w?.files.map(s => s.document.code)).toEqual(sheetCodes);
    expect(w?.history).toHaveLength(0);
    expect(w?.canSave).toBe(true);
    expect((await read(dual))?.history).toHaveLength(2);
    expect((await read({ ...dual, canSave: false }))?.canSave).toBe(false);
  });

  it('refuse la dérive du dossier, du devis ou de chaque version et les formes non bornées', async () => {
    const deviations = [null, 1, {}, [], { ...blank, unsupported: true }, { ...blank, projectId: id(8) },
      { ...blank, organizationId: id(7) }, { ...blank, canSave: 1 }, { ...blank, revision: 5 },
      { ...blank, fingerprint: sha('shift') }, { ...blank, sources: sources.slice(1) },
      { ...blank, sources: [...sources, sources[0]] }, { ...blank, sources: [...sources.slice(1), sources[1]] },
      ...[{ quote: 'DEV-2' }, { quantity: 22 }, { code: 'EL-55' }, { version: 2 }]
        .map(delta => ({ ...blank, need: { ...blank.need, ...delta } })),
      ...[{ page: 2 }, { sha256: sha('another') }, { documentVersionId: id(11) }, { bytes: 777 },
        { page: true }, { security: 'ok' }, { code: 'Y' }].map(delta =>
        ({ ...blank, sources: [{ ...sources[0], ...delta }, ...sources.slice(1)] }))];
    for (const raw of deviations) expect(await read(raw)).toBeNull();
  });

  it('invalide les historiques incohérents, les acquittements inventés et le retour sans facture', async () => {
    for (const patch of [{ approvedAt: '2026-02-31T12:00:00Z' }, { revision: 3 }, { sha256: sources[0].sha256 },
      { received: 21 }, { unitCents: 4801 }, { documentVersionId: id(90) }, { code: 'X' }, { requestId: 'abc' }]) {
      expect(await read({ ...saved, history: [{ ...invoice, ...patch }] })).toBeNull();
    }
    for (const history of [[{ ...credit, revision: 1 }], [invoice, { ...credit, requestId: invoice.requestId }],
      [invoice, { ...invoice, revision: 2, requestId: id(95) }], [credit, invoice]]) {
      expect(await read({ ...blank, history, revision: history.length })).toBeNull();
    }
    const w = (await read(blank))!, current = (await read(dual))!;
    const draft = prepareApproval(w, 'F', { confirmed: true, amount: '', units: '20' }, invoice.requestId)!;
    const receipt = { code: 'F', requestId: invoice.requestId, revision: 1 };
    expect(approvalMatches(receipt, draft, current)).toBe(true);
    expect(approvalMatches(receipt, draft, w)).toBe(false);
    for (const patch of [{ code: 'C' }, { revision: 2 }, { requestId: id(70) }, { unexpected: 1 }]) {
      expect(approvalMatches({ ...receipt, ...patch }, draft, current)).toBe(false);
    }
    expect(approvalMatches(receipt, { ...draft, p_unit_cents: 12 }, current)).toBe(false);
    expect(approvalMatches(receipt, { ...draft, p_received: -10 }, current)).toBe(false);
  });

  it('exige relecture, confirmation des unités et autorisation avant enregistrement', async () => {
    const w = (await read(blank))!, inv = (await read(saved))!;
    const choice = { confirmed: true, amount: '', units: '' };
    const prepare = (code: typeof sheetCodes[number], value = choice, ctx = w) => prepareApproval(ctx, code, value, id(50));
    expect(prepare('A')?.p_received).toBe(0);
    expect(prepare('B')).toBeNull();
    for (const amount of ['6,44', '6.46', '6e0', '6,450', '+6.45', '6.45 EUR']) {
      expect(prepare('B', { ...choice, amount })).toBeNull();
    }
    expect(prepare('B', { ...choice, amount: '6,45' })?.p_unit_cents).toBe(645);
    expect(prepare('B', { ...choice, amount: '6.45', confirmed: false })).toBeNull();
    expect(prepare('A', choice, { ...w, canSave: false })).toBeNull();
    expect(prepare('C', { ...choice, units: '10' })).toBeNull();
    expect(prepare('C', { ...choice, units: '-10' }, inv)).toBeNull();
    expect(prepare('C', { ...choice, units: '10' }, inv)?.p_received).toBe(-10);
    expect(prepare('F', { ...choice, units: '20' }, inv)).toBeNull();
    expect(prepare('F', { ...choice, units: '19' })).toBeNull();
    expect(prepare('F', { ...choice, units: '20' })?.p_received).toBe(20);
  });
});
