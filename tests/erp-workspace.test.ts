import { describe, expect, it } from 'vitest';
import { matchErpReceipt, parseErp, prepareEvent, resumeTime, timeTicket } from '@/lib/erp/workspace';
import { day, project, requestId, tenant, workspace } from './erp-fixture';

const read = (input: unknown) => parseErp(input, project, tenant);
const state = async (n: number) => (await read(workspace(n)))!;

describe('Journal d’intervention privé', () => {
  it('relit les seize états de la recette et recoupe les décisions reçues', async () => {
    for (let n = 0; n <= 15; n++) {
      const current = await state(n);
      expect(current?.revision).toBe(n);
      expect(current.events).toEqual(workspace(n).events);
      if (n === 15) break;
      const event = workspace(n + 1).events[n];
      const request = prepareEvent(current, event.action, event.payload, requestId(n + 1));
      const receipt = { requestId: requestId(n + 1), action: event.action, revision: n + 1 };
      expect(matchErpReceipt(receipt, request, await state(15))).toBe(true);
      expect(matchErpReceipt({ ...receipt, revision: n }, request, current)).toBe(false);
      expect(matchErpReceipt(receipt, { ...request, p_payload: { ...request.p_payload, hidden: true } }, await state(n + 1))).toBe(false);
    }
  });

  it('accepte les clés JSON dans un ordre différent', async () => {
    const op = prepareEvent(await state(2), 'time', { minutes: 195, day, worker: 'A' }, requestId(3));
    const receipt = { action: 'time', requestId: requestId(3), revision: 3 };
    expect(matchErpReceipt(receipt, op, await state(3))).toBe(true);
    expect(matchErpReceipt(receipt, { ...op, p_payload: { minutes: 194, day, worker: 'A' } }, await state(3))).toBe(false);
  });

  it('refuse les autres périmètres et les références incohérentes, même de même numéro', async () => {
    const input = workspace(3);
    const other = '18800000-0000-4000-9000-000000000002';
    expect(await parseErp(input, other, tenant)).toBeNull();
    expect(await parseErp(input, project, other)).toBeNull();
    expect(await parseErp({ ...input, projectId: other }, other, tenant)).toBeNull();
    expect(await parseErp({ ...input, organizationId: other }, project, other)).toBeNull();
    for (const patch of [
      { quote: { ...input.quote, version: 2 } }, { quote: { ...input.quote, fingerprint: 'a'.repeat(64) } },
      { base: { ...input.base, actualCents: 0 } }, { base: { ...input.base, soldCents: 844700 } },
      { asOf: '2026-12-15' }, { controls: { plan: true } }, { controls: { ...input.controls, plan: 1 } },
      { canSave: false }, { fingerprint: 'malformed' }, { stock: { physical: 5, reserved: 6 } },
      { stock: { physical: 1.5, reserved: 0 } }, { revision: 1 }, { actor: tenant },
    ]) expect(await read({ ...input, ...patch })).toBeNull();
  });

  it('exige des clés uniques, une trace chronologique et des empreintes de simulation cohérentes', async () => {
    for (const patch of [
      { requestId: requestId(1) }, { revision: 16 }, { createdAt: '2026-02-31T12:15:00Z' },
      { createdAt: '2026-12-13T04:22:05Z' }, { hourlyCents: 0 }, { actor: tenant },
      { payload: { consent: true, transferId: 'b'.repeat(64) } }, { action: 'push' },
    ]) {
      const input = workspace(15);
      Object.assign(input.events[14], patch);
      expect(await read(input)).toBeNull();
    }
    const input = workspace(8);
    input.stock.reserved = 24;
    expect(await read(input)).toBeNull();
  });

  it('autorise la relecture du journal, sans permettre une action fermée', async () => {
    const input = workspace(3);
    input.canSave = false;
    input.controls = { time: false, plan: false, stock: false, review: false, central: false };
    const locked = await read(input);
    expect(locked?.events.length).toBe(3);
    expect(() => prepareEvent(locked!, 'time', { day, worker: 'B', minutes: 120 })).toThrow();
    for (const kind of ['plan', 'time', 'stock', 'review', 'central'] as const) {
      const item = workspace(kind === 'central' ? 14 : 1);
      item.controls[kind] = false;
      const action = { plan: 'schedule', time: 'time', stock: 'receive', review: 'approve', central: 'simulate' }[kind];
      const scope = await read(item);
      expect(scope).toBeTruthy();
      expect(() => prepareEvent(scope!, action, {})).toThrow();
    }
    expect(() => prepareEvent(locked!, 'other', {})).toThrow();
  });
});

describe('Brouillon de pointage sans réseau', () => {
  it('ne retient ni taux, ni lignes, ni pièces dans le ticket et ne change jamais la clé de reprise', async () => {
    const ready = await state(2);
    const ticket = timeTicket(ready, 1000)!;
    expect(ticket.workers).toEqual(['A', 'B']);
    expect(JSON.stringify(ticket)).not.toMatch(/DEV-TCE|hourly|soldCents|budgetCents|AV-01|controls|events/);
    const draft = { worker: 'A' as const, minutes: 195, requestId: requestId(3) };
    const op = resumeTime(ticket, draft, ready, 2000)!;
    expect(op).toEqual(prepareEvent(ready, 'time', { worker: 'A', minutes: 195, day }, requestId(3)));
    expect(resumeTime(ticket, draft, ready, 3000)).toEqual(op);
    for (const patch of [{ minutes: 0 }, { minutes: 241 }, { minutes: 2.5 }, { requestId: '' }]) {
      expect(resumeTime(ticket, { ...draft, ...patch }, ready, 2000)).toBeNull();
    }
    expect(timeTicket(await state(0), 0)).toBeNull();
    expect(timeTicket(await state(3), 0)?.workers).toEqual(['B']);
    expect(timeTicket(await state(5), 0)).toBeNull();
  });

  it('interdit un envoi expiré, après suspension, changement de dossier ou de révision', async () => {
    const ready = await state(2);
    const ticket = timeTicket(ready, 1000)!;
    const draft = { worker: 'A' as const, minutes: 180, requestId: requestId(3) };
    for (const target of [null, await state(3), { ...ready, projectId: requestId(2) },
      { ...ready, organizationId: requestId(2) }, { ...ready, canSave: false },
      { ...ready, fingerprint: 'd'.repeat(64) }, { ...ready, controls: { ...ready.controls, time: false } }]) {
      expect(resumeTime(ticket, draft, target, 2000)).toBeNull();
    }
    for (const instant of [999, 901000, Infinity, NaN]) {
      expect(resumeTime(ticket, draft, ready, instant)).toBeNull();
    }
  });
});
