import { hasShape, isHash, isId, isTimestamp } from '@/lib/studies/contract';
import type { StudyIdentity } from '@/lib/studies/use-private-study';
import { calculateSite, previewSiteAction, validSiteEvent, type SiteAction, type SiteDecision, type SiteEvent, type SiteState } from './calcul';
import { transferKey } from './central';

// A local study has two pinned sources. Their quote numbers are deliberately identical.
const fixtures = new Map([
  ['13700000-0000-4000-9000-000000000002', '40f325b88168b98331c7b5f6ecf6a6f237d830fdf009d42ff6d95c61bf0b1935'],
  ['18800000-0000-4000-9000-000000000002', 'd81238dbac84f14b1a5af41971f2f3f192b706a02335682a272916c77aa1e90d'],
]);
export const studyProject = (projectId: string, organizationId: string) =>
  fixtures.has(projectId) && organizationId === '13700000-0000-4000-8000-000000000002';

type Control = 'plan' | 'time' | 'stock' | 'review' | 'central';
const groups: Record<SiteAction, Control> = {
  schedule: 'plan', time: 'time', correct: 'time', approve: 'review', document: 'review', close: 'review',
  order: 'stock', receive: 'stock', reserve: 'stock', release: 'stock', issue: 'stock', return: 'stock',
  count: 'stock', simulate: 'central',
};
export interface ErpSite extends StudyIdentity {
  fingerprint: string;
  controls: Record<Control, boolean>;
  stock: { physical: number; reserved: number };
  events: SiteEvent[];
  state: SiteState;
  transferId: string | null;
}

export interface ErpRequest {
  p_project_id: string;
  p_expected_revision: number;
  p_fingerprint: string;
  p_action: SiteAction;
  p_payload: Record<string, unknown>;
  p_request_id: string;
}

export function permitted(scope: ErpSite, action: string): action is SiteAction {
  return scope.canSave && Object.hasOwn(groups, action) && scope.controls[groups[action as SiteAction]] === true;
}

const quantity = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

export async function parseErp(value: unknown, projectId: string, organizationId: string): Promise<ErpSite | null> {
  if (!studyProject(projectId, organizationId) ||
      !hasShape(value, 'projectId organizationId revision canSave fingerprint asOf quote base controls stock events') ||
      value.projectId !== projectId || value.organizationId !== organizationId ||
      typeof value.canSave !== 'boolean' || !isHash(value.fingerprint) || value.asOf !== '2026-12-14' ||
      !hasShape(value.quote, 'number version fingerprint') || value.quote.version !== 1 ||
      value.quote.number !== 'DEV-TCE-001' || value.quote.fingerprint !== fixtures.get(projectId) ||
      !hasShape(value.base, 'soldCents budgetCents actualCents') || value.base.soldCents !== 839700 ||
      value.base.budgetCents !== 107436 || value.base.actualCents !== 76860 ||
      !hasShape(value.stock, 'physical reserved') || !quantity(value.stock.physical) ||
      !quantity(value.stock.reserved) || value.stock.reserved > value.stock.physical ||
      !hasShape(value.controls, 'plan time stock review central') ||
      !Object.values(value.controls).every(v => typeof v === 'boolean' && (value.canSave || !v)) ||
      !Array.isArray(value.events) || value.revision !== value.events.length) return null;
  let previous = -Infinity;
  const keys = new Set<string>();
  const events: SiteEvent[] = [];
  for (const event of value.events) {
    if (!validSiteEvent(event) || !isId(event.requestId) || !isTimestamp(event.createdAt) ||
        keys.has(event.requestId) || event.revision !== events.length + 1 ||
        Date.parse(event.createdAt) < previous) return null;
    previous = Date.parse(event.createdAt);
    keys.add(event.requestId);
    events.push(event);
  }
  try {
    const state = calculateSite(events);
    const close = events.find(e => e.action === 'close');
    const transferId = close ? await transferKey(projectId, close.revision) : null;
    if (events.some(e => e.action === 'simulate' && e.payload.transferId !== transferId) ||
        state.stock.reserved > value.stock.reserved) return null;
    return {
      projectId, organizationId, revision: events.length, canSave: value.canSave, fingerprint: value.fingerprint,
      controls: value.controls as ErpSite['controls'], events, state, transferId,
      stock: { physical: value.stock.physical, reserved: value.stock.reserved },
    };
  } catch { return null; }
}

function sameEvent(event: SiteEvent | undefined, draft: ErpRequest) {
  return !!event && event.action === draft.p_action && event.revision === draft.p_expected_revision + 1 &&
    event.requestId === draft.p_request_id && hasShape(draft.p_payload, Object.keys(event.payload).join(' ')) &&
    Object.entries(event.payload).every(([key, value]) => value === draft.p_payload[key]);
}

export function matchErpReceipt(receipt: unknown, draft: ErpRequest, scope: ErpSite) {
  return hasShape(receipt, 'action requestId revision') && receipt.action === draft.p_action &&
    receipt.requestId === draft.p_request_id && receipt.revision === draft.p_expected_revision + 1 &&
    scope.projectId === draft.p_project_id && sameEvent(scope.events[draft.p_expected_revision], draft);
}

export function prepareEvent(scope: ErpSite, action: string, payload: Record<string, unknown>, id: string = crypto.randomUUID()): ErpRequest {
  if (!permitted(scope, action) || !isId(id) || scope.events.some(e => e.requestId === id) ||
      (action === 'simulate' && (!scope.transferId || payload.transferId !== scope.transferId))) throw new Error('Action refusée');
  const op = {
    p_project_id: scope.projectId, p_expected_revision: scope.revision, p_fingerprint: scope.fingerprint,
    p_action: action, p_payload: { ...payload }, p_request_id: id,
  };
  if (!canSubmit(scope, op)) throw new Error('Vérifiez les pièces et les quantités');
  return op;
}

export function canSubmit(scope: ErpSite, draft: ErpRequest): boolean {
  if (!hasShape(draft, 'p_project_id p_expected_revision p_fingerprint p_action p_payload p_request_id') ||
      !permitted(scope, draft.p_action) || scope.projectId !== draft.p_project_id ||
      !isId(draft.p_request_id) || !isHash(draft.p_fingerprint) || !quantity(draft.p_expected_revision)) return false;
  // A read may already show the acknowledged operation when a retry follows a lost response.
  if (scope.revision !== draft.p_expected_revision) return sameEvent(scope.events[draft.p_expected_revision], draft);
  if (scope.fingerprint !== draft.p_fingerprint || scope.events.some(e => e.requestId === draft.p_request_id)) return false;
  const { p_action: action, p_payload: payload } = draft;
  if (action === 'simulate' && (!scope.transferId || payload?.transferId !== scope.transferId)) return false;
  if (action === 'reserve' && Number(payload?.quantity) > scope.stock.physical - scope.stock.reserved) return false;
  if (action === 'count' && payload?.quantity !== scope.stock.physical) return false;
  // Everything crossing the RPC boundary is re-validated as untrusted input.
  return previewSiteAction(scope.events, { action, payload } as SiteDecision).ok;
}

// No employee identity, costs, document lines or history in the short-lived time slip.
export const TICKET_MS = 15 * 60 * 1000;
export type WorkerCode = 'A' | 'B';
export interface OfflineTime { worker: WorkerCode; minutes: number; requestId: string }
export interface TimeTicket {
  projectId: string;
  organizationId: string;
  fingerprint: string;
  revision: number;
  day: string;
  workers: WorkerCode[];
  openedAt: number;
}

export function timeTicket(scope: ErpSite | null, now: number): TimeTicket | null {
  if (!scope || !Number.isSafeInteger(now) || !permitted(scope, 'time') || scope.state.closed) return null;
  const slot = scope.state.currentSlot;
  if (!slot) return null;
  const workers = (['A', 'B'] as const).filter(code => !scope.state.times[code]);
  return workers.length ? {
    projectId: scope.projectId, organizationId: scope.organizationId,
    revision: scope.revision, fingerprint: scope.fingerprint, day: slot.day, workers, openedAt: now,
  } : null;
}

export function resumeTime(ticket: TimeTicket, draft: OfflineTime, scope: ErpSite | null, now: number): ErpRequest | null {
  const valid = timeTicket(scope, now);
  if (!scope || !valid || !Number.isSafeInteger(ticket.openedAt) || now < ticket.openedAt ||
      now - ticket.openedAt >= TICKET_MS || valid.day !== ticket.day ||
      ticket.fingerprint !== scope.fingerprint || ticket.revision !== scope.revision ||
      ticket.projectId !== scope.projectId || ticket.organizationId !== scope.organizationId ||
      !valid.workers.includes(draft.worker) || !ticket.workers.includes(draft.worker) ||
      !isId(draft.requestId)) return null;
  try {
    return prepareEvent(scope, 'time', { worker: draft.worker, day: ticket.day, minutes: draft.minutes }, draft.requestId);
  } catch { return null; }
}
