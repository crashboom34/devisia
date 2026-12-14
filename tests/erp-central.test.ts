import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { previewCentral, simulateCentral } from '@/lib/erp/central';

const projectId = '13700000-0000-4000-9000-000000000002';
const closure = { projectId, revision: 14, installed: 23 };
const transferId = createHash('sha256').update('devisia-central-test-v1|' + projectId + '|14').digest('hex');
const message = {
  schema: 'devisia.central.local/1',
  transferId,
  kind: 'site.closed',
  revision: 14,
  lines: [
    { code: 'GO-01', quantity: '69.12', unit: 'm2' },
    { code: 'DB-01', quantity: '16', unit: 'm2' },
    { code: 'EL-01', quantity: '23', unit: 'u' },
  ],
};

afterEach(() => vi.unstubAllGlobals());

describe('Contrat local de clôture', () => {
  it('ne projette que les quantités contractuelles et une clé opaque stable', async () => {
    const input = { ...closure, owner: 'Privé', hourlyCents: 4800, marginCents: 729802, vat: 20 };
    const envelope = await previewCentral(input);
    expect(envelope).toEqual(message);
    expect(JSON.stringify(envelope)).not.toContain(projectId);
    expect(await previewCentral({ ...input, installed: 21 })).toMatchObject({
      lines: [message.lines[0], message.lines[1], { code: 'EL-01', quantity: '21' }],
    });
    for (const change of [{ revision: 15 }, { projectId: '18800000-0000-4000-9000-000000000002' }]) {
      expect((await previewCentral({ ...closure, ...change })).transferId).not.toBe(transferId);
    }
  });

  it('reconnaît la décision existante sans second transfert ni mémorisation navigateur', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const copy = structuredClone(message);
    const initial = await simulateCentral(closure, message, true, null);
    expect(initial).toEqual({ transferId, repeated: false });
    expect(await simulateCentral(closure, copy, true, initial.transferId)).toEqual({ transferId, repeated: true });
    expect(fetch).not.toHaveBeenCalled();
    expect(copy).toEqual(message);
  });

  it('refuse sans consentement même sur une répétition et sans pièce de clôture valide', async () => {
    for (const consent of [false, null, 1, 'true', undefined]) {
      await expect(simulateCentral(closure, message, consent, transferId)).rejects.toThrow();
    }
    await expect(simulateCentral(closure, message, true, 'e'.repeat(64))).rejects.toThrow();
    for (const change of [{ projectId: 'invalid' }, { revision: 0 }, { revision: 1.1 },
      { installed: 22 }, { installed: 23.001 }, { revision: 2 ** 54 }]) {
      await expect(previewCentral({ ...closure, ...change })).rejects.toThrow();
    }
  });

  it.each([
    { schema: 'devisia.central.local/2' }, { kind: 'job.billed' }, { transferId: 'a'.repeat(64) },
    { employee: 'interne' }, { revision: '14' }, { lines: [] }, { lines: [...message.lines].reverse() },
    { lines: [...message.lines, message.lines[0]] },
    { lines: [{ ...message.lines[0], quantity: '69.120' }, ...message.lines.slice(1)] },
    { lines: [message.lines[0], message.lines[1], { ...message.lines[2], cost: 38038 }] },
    { lines: [message.lines[0], message.lines[1], { ...message.lines[2], quantity: '21' }] },
  ])('refuse toute altération du message y compris au rejeu, cas %#', async patch => {
    for (const old of [null, transferId]) {
      await expect(simulateCentral(closure, { ...message, ...patch }, true, old)).rejects.toThrow();
    }
  });
});
