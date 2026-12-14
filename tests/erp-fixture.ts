import { createHash } from 'node:crypto';

export const project = '13700000-0000-4000-9000-000000000002';
export const tenant = '13700000-0000-4000-8000-000000000002';
export const fingerprint = 'c'.repeat(64);
export const quoteHash = '40f325b88168b98331c7b5f6ecf6a6f237d830fdf009d42ff6d95c61bf0b1935';
export const day = '2026-12-11';
export const transferId = createHash('sha256').update('devisia-central-test-v1|' + project + '|14').digest('hex');
export const requestId = (n: number) => '20700000-0000-4000-9000-' + String(n).padStart(12, '0');

const decisions: [string, Record<string, unknown>, number?][] = [
  ['schedule', { day, start: 480 }],
  ['approve', { document: 'AV-01' }],
  ['time', { worker: 'A', day, minutes: 195 }, 4600],
  ['correct', { worker: 'A', day, minutes: 180, reason: 'pause' }, 4600],
  ['time', { worker: 'B', day, minutes: 180 }, 4200],
  ['order', { quantity: 30 }],
  ['receive', { quantity: 30 }],
  ['reserve', { quantity: 25 }],
  ['issue', { quantity: 25 }],
  ['return', { quantity: 2 }],
  ['count', { quantity: 7 }],
  ['document', { document: 'FA-01' }],
  ['document', { document: 'BT-01' }],
  ['close', { confirmed: true }],
  ['simulate', { consent: true, transferId }],
];

export function workspace(revision = 0) {
  return {
    projectId: project, organizationId: tenant, revision, canSave: true, fingerprint,
    asOf: '2026-12-14',
    quote: { number: 'DEV-TCE-001', version: 1, fingerprint: quoteHash },
    base: { soldCents: 839700, budgetCents: 107436, actualCents: 76860 },
    controls: { plan: revision < 3, time: revision >= 1 && revision < 14, stock: revision < 14, review: revision < 14, central: revision >= 14 },
    stock: { physical: revision < 7 ? 0 : revision < 9 ? 30 : revision < 10 ? 5 : 7, reserved: revision === 8 ? 25 : 0 },
    events: decisions.slice(0, revision).map(([action, payload, rate], i) => ({
      revision: i + 1, requestId: requestId(i + 1), createdAt: new Date(Date.UTC(2026, 11, 14, 14, i)).toISOString(),
      action, payload: { ...payload }, hourlyCents: rate ?? null,
    })),
  };
}
