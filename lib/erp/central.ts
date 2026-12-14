import { hasShape, isId, sha256 } from '@/lib/studies/contract';

export interface Closure {
  projectId: string;
  revision: number;
  installed: number;
}

export function transferKey(projectId: string, revision: number) {
  if (!isId(projectId) || !Number.isSafeInteger(revision) || revision < 1) throw new Error('Clôture invalide');
  return sha256('devisia-central-test-v1|' + projectId + '|' + revision);
}

/** Proposed local schema only. No transport, personal identifiers, free text or financial fields. */
export async function previewCentral({ projectId, revision, installed }: Closure) {
  if (installed !== 21 && installed !== 23) throw new Error('Quantité hors du dossier témoin');
  return {
    schema: 'devisia.central.local/1',
    transferId: await transferKey(projectId, revision),
    kind: 'site.closed',
    revision,
    lines: [
      { code: 'GO-01', quantity: '69.12', unit: 'm2' },
      { code: 'DB-01', quantity: '16', unit: 'm2' },
      { code: 'EL-01', quantity: String(installed), unit: 'u' },
    ],
  } as const;
}

export type CentralMessage = Awaited<ReturnType<typeof previewCentral>>;

/** The prior id comes only from the verified journal of this particular site. */
export async function simulateCentral(closure: Closure, message: unknown, consent: unknown, priorId: string | null) {
  if (consent !== true) throw new Error('Accord de simulation manquant');
  const expected = await previewCentral(closure);
  const match = (item: unknown, i: number) => hasShape(item, 'code quantity unit') &&
    item.code === expected.lines[i].code && item.unit === expected.lines[i].unit &&
    item.quantity === expected.lines[i].quantity;
  if (!hasShape(message, 'schema transferId kind revision lines') ||
      message.schema !== expected.schema || message.transferId !== expected.transferId ||
      message.kind !== expected.kind || message.revision !== expected.revision ||
      !Array.isArray(message.lines) || message.lines.length !== expected.lines.length ||
      !Array.from(message.lines).every(match) ||
      (priorId !== null && priorId !== expected.transferId)) throw new Error('Message de clôture incohérent');
  return { transferId: expected.transferId, repeated: priorId !== null };
}
