import { describe, it, expect } from 'vitest';
import type { BimWorkspace } from '@/lib/bim/workspace';
import { syntheticSheets } from '@/lib/vision/workspace';
import { costDefaults, sourceSchedule } from '@/lib/tce/quantities';
import { parseTce, currentInputs, prepareSave, confirmReceipt, lineSet } from '@/lib/tce/workspace';

const uid = (n: number) => '16000000-0000-4000-8000-' + String(n).padStart(12, '0');
const bim: BimWorkspace = {
  projectId: uid(1), organizationId: uid(2), revision: 1, workspaceRevision: 2, fingerprint: 'd'.repeat(64),
  latest: 6400, canConfirm: true, corrections: [],
  sources: (['plan', 'facade'] as const).map((role, i) => ({
    role, name: role + '.pdf', page: 1, versionId: uid(i + 3), version: 1, sha256Hex: syntheticSheets[role],
    sourceId: uid(i + 7), documentId: uid(i + 9), status: 'validated',
  })),
};
const lines = costDefaults();
const quote = {
  id: uid(15), number: 'DEV-16', status: 'accepted', fingerprint: 'a'.repeat(64),
  items: [{ id: uid(16), code: 'GO-01', label: 'Film', unit: 'm²', quantity: 69.12, unitPriceCents: 500 }],
};
const scope = {
  projectId: uid(1), organizationId: uid(2), permission: 'tce_costing', accessEnabled: true, canSave: true,
  requiredPermissions: ['tce_costing', 'plan_bim_reconstruction', 'plans_3d', 'plans_metres'],
  sourceFingerprint: bim.fingerprint, revision: 0, quote, history: [], bimRevision: 2,
  sources: sourceSchedule(bim)!, warnings: [], saveBlockedReason: null,
};
const version = {
  id: uid(20), revision: 1, sourceFingerprint: bim.fingerprint, quoteFingerprint: quote.fingerprint, bimRevision: 2,
  createdAt: '2026-12-14T12:15:00Z', priceDate: '2026-12-14', lines, ruleVersion: 'tce-rive-03-v1',
  bindings: lines.map((x, i) => ({
    code: x.code, sourceQuantity: [69.12, 14.3432, 80.4232, null][i], sourceUnit: i < 3 ? 'm²' : 'u',
    quantityOrigin: i < 3 ? 'bim' : 'manual', quoteItemId: i === 0 ? uid(16) : null,
    quoteQuantity: i === 0 ? 69.12 : null, quoteUnit: i === 0 ? 'm²' : null,
  })),
};

describe('Étude TCE privée', () => {
  it('exige la même organisation, la même version contrôlée et la totalité des sources', () => {
    expect(parseTce(scope, bim)?.canSave).toBe(true);
    for (const patch of [
      { projectId: uid(3) }, { organizationId: uid(4) }, { accessEnabled: false }, { permission: 'other' },
      { requiredPermissions: scope.requiredPermissions.slice(1) }, { quote: { ...quote, status: 'unknown' } },
      { quote: { ...quote, items: [...quote.items, ...quote.items] } },
      { quote: { ...quote, fingerprint: '00' } }, { sourceFingerprint: 'a'.repeat(64) }, { bimRevision: 3 },
      { sources: [] }, { sources: scope.sources.map(x => ({ ...x, deductions: 0 })) },
      { sources: scope.sources.map(x => ({ ...x, measurementIds: ['unknown'] })) },
      { sources: scope.sources.map(x => ({ ...x, scaleVerified: false })) },
      { sources: scope.sources.map(x => ({ ...x, gross: x.gross + .0001 })) },
    ]) expect(parseTce({ ...scope, ...patch }, bim)).toBeNull();
    expect(parseTce(scope, { ...bim, latest: null })).toBeNull();
  });
  it('masque les montants sans confirmation et ne réutilise pas les anciennes conditions', () => {
    const unverified = parseTce({ ...scope, canSave: false, warnings: ['bim_confirmation_missing'],
      saveBlockedReason: 'bim_confirmation_missing' }, { ...bim, latest: null });
    expect(unverified?.sources).toEqual([]);
    expect(currentInputs({ ...version, bimRevision: 1 }, scope)).toBe(false);
    expect(currentInputs({ ...version, quoteFingerprint: 'b'.repeat(64) }, scope)).toBe(false);
    expect(currentInputs(version, scope)).toBe(true);
    const frozen = (patch: Record<string, unknown> = {}) =>
      parseTce({ ...scope, revision: 1, history: [{ ...version, ...patch }] }, bim);
    expect(frozen()?.history[0].bindings).toEqual(version.bindings);
    expect(frozen({ ruleVersion: 'another-formula' })).toBeNull();
    expect(frozen({ bindings: version.bindings.slice(1) })).toBeNull();
    const optional = { ...quote, items: [{ ...quote.items[0], option: true }] };
    const separate = version.bindings.map(b => ({ ...b, quoteItemId: null, quoteQuantity: null, quoteUnit: null }));
    expect(parseTce({ ...scope, quote: optional, revision: 1, history: [{ ...version, bindings: separate }] }, bim)).not.toBeNull();
    expect(parseTce({ ...scope, quote: optional, revision: 1, history: [version] }, bim)).toBeNull();
    expect(frozen({ bindings: version.bindings.map((x, i) => i ? x : { ...x, sourceQuantity: 69.13 }) })).toBeNull();
    expect(frozen({ bindings: version.bindings.map((x, i) => i ? x : { ...x, quoteItemId: uid(13) }) })).toBeNull();
    expect(parseTce({ ...scope, revision: 2, history: [version] }, bim)).toBeNull();
    expect(parseTce({ ...scope, revision: 1, history: [{ ...version, lines: [] }] }, bim)).toBeNull();
  });
  it('n’accepte que les paramètres datés des quatre ouvrages, sans coût global fourni', () => {
    const view = parseTce(scope, bim)!;
    expect(lineSet(lines)).toBe(true);
    expect(lineSet([...lines.slice(1), lines[0]])).toBe(false);
    expect(lineSet(lines.map(x => ({ ...x, totalCents: 1 })))).toBe(false);
    const draft = prepareSave(view, '2026-12-14', lines)!;
    expect(draft.p_lines).toEqual(lines);
    expect(draft.p_quote_fingerprint).toBe(scope.quote.fingerprint);
    expect(prepareSave({ ...view, canSave: false }, '2026-12-14', lines)).toBeNull();
    expect(prepareSave(view, '2026-02-29', lines)).toBeNull();
    expect(prepareSave(view, '2026-12-14', [])).toBeNull();
    const receipt = { projectId: uid(1), revision: 1, id: version.id, idempotentReplay: true };
    const after = { ...view, revision: 1, history: [version] };
    expect(confirmReceipt(receipt, draft, after)).toBe(true);
    expect(confirmReceipt({ ...receipt, id: uid(3) }, draft, after)).toBe(false);
    expect(confirmReceipt(receipt, { ...draft, p_price_date: '2026-12-13' }, after)).toBe(false);
    expect(confirmReceipt(receipt, { ...draft, p_lines: lines.map(x => ({ ...x, packCostCents: 3 })) }, after)).toBe(false);
  });
});
