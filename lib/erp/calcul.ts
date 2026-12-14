import { laborCostCents } from '../job-costing';
import { calculateJobIntelligence } from '../job-intelligence';
import { COMMON, breakdown } from '../library/calcul';

export const SITE_EVENT_LIMIT = 1_000_000;

export type SiteDay = '2026-12-11' | '2026-12-14';
export type SiteWorker = 'A' | 'B';
export type SiteTaskCode = 'GO-01' | 'DB-01' | 'EL-01';
export type CorrectionReason = 'pause' | 'oubli' | 'erreur';

type ScheduleDecision = { action: 'schedule'; payload: { day: SiteDay; start: number } };
type TimeDecision = { action: 'time'; payload: { worker: SiteWorker; day: SiteDay; minutes: number } };
type CorrectDecision = {
  action: 'correct';
  payload: { worker: SiteWorker; day: SiteDay; minutes: number; reason: CorrectionReason };
};
type ApproveDecision = { action: 'approve'; payload: { document: 'AV-01' } };
type QuantityDecision = {
  action: 'order' | 'receive' | 'reserve' | 'release' | 'issue' | 'return' | 'count';
  payload: { quantity: number };
};
type DocumentDecision = { action: 'document'; payload: { document: 'FA-01' | 'BT-01' } };
type CloseDecision = { action: 'close'; payload: { confirmed: true } };
type SimulateDecision = { action: 'simulate'; payload: { consent: true; transferId: string } };

export type SiteDecision =
  | ScheduleDecision
  | TimeDecision
  | CorrectDecision
  | ApproveDecision
  | QuantityDecision
  | DocumentDecision
  | CloseDecision
  | SimulateDecision;

export type SiteAction = SiteDecision['action'];

type WithEventMetadata<Decision> = Decision extends SiteDecision
  ? Decision & {
    revision: number;
    requestId: string;
    createdAt: string;
    hourlyCents: number | null;
  }
  : never;

export type SiteEvent = WithEventMetadata<SiteDecision>;

export type SiteWorkerTime = {
  worker: SiteWorker;
  day: SiteDay;
  minutes: number;
  hourlyCents: number;
  costCents: number;
  sourceRevision: number;
  correctionCount: number;
};

export type SiteTaskState = {
  code: SiteTaskCode;
  soldCents: number;
  budgetCents: number;
  actualCents: number;
  varianceCents: number;
  contributionDirectCents: number | null;
  status: 'closed' | 'in_progress';
};

export type SiteAlert = {
  code: 'GO_DIRECT_MARGIN_REVIEW' | 'INCOMPLETE_ACTUALS';
  level: 'info' | 'warning';
  message: string;
};

export type SiteState = {
  revision: number;
  closed: boolean;
  closeRevision: number | null;
  simulated: boolean;
  currentSlot: { day: SiteDay; start: number; end: number } | null;
  approvedChange: boolean;
  documents: { invoice: boolean; workTicket: boolean };
  times: {
    A: SiteWorkerTime | null;
    B: SiteWorkerTime | null;
    totalMinutes: number;
    costCents: number;
  };
  requirements: { required: number; missing: number; excess: number };
  stock: {
    ordered: number;
    received: number;
    reserved: number;
    issued: number;
    returned: number;
    netIssued: number;
    projectStockDelta: number;
    lastCount: { quantity: number; revision: number } | null;
    freshCount: boolean;
  };
  committedCents: number;
  costs: { materialCents: number; laborCents: number; otherCents: number };
  soldCents: number;
  budgetCents: number;
  actualCents: number;
  varianceCents: number;
  tasks: Record<SiteTaskCode, SiteTaskState>;
  contributionDirectCents: number | null;
  outsideScopeActualCents: number;
  alerts: readonly SiteAlert[];
  limits: { maxEvents: number; maxQuantity: number };
};

export type SiteErrorCode =
  | 'INVALID_EVENT'
  | 'INVALID_REVISION'
  | 'DUPLICATE_EVENT'
  | 'EVENT_LIMIT'
  | 'INVALID_SEQUENCE'
  | 'MISSING_PREREQUISITE'
  | 'INVALID_RATE'
  | 'STOCK_INVARIANT'
  | 'CLOSED';

export class SiteCalculationError extends Error {
  constructor(
    public readonly code: SiteErrorCode,
    message: string,
    public readonly eventRevision: number | null,
    public readonly action: SiteAction | null,
  ) {
    super(message);
    this.name = 'SiteCalculationError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export type SiteActionPreview =
  | { ok: true; state: SiteState; expectedHourlyCents: number | null }
  | {
    ok: false;
    error: {
      code: SiteErrorCode;
      message: string;
      eventRevision: number | null;
      action: SiteAction | null;
    };
  };

type CoreState = {
  revision: number;
  currentSlot: { day: SiteDay; start: number; end: number } | null;
  approvedChange: boolean;
  times: { A: SiteWorkerTime | null; B: SiteWorkerTime | null };
  ordered: number;
  received: number;
  reserved: number;
  issued: number;
  returned: number;
  lastMovementRevision: number;
  lastCount: { quantity: number; revision: number } | null;
  invoice: boolean;
  workTicket: boolean;
  closed: boolean;
  closeRevision: number | null;
  simulated: boolean;
};

const EVENT_KEYS = ['revision', 'requestId', 'createdAt', 'action', 'payload', 'hourlyCents'] as const;
const DECISION_KEYS = ['action', 'payload'] as const;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const HEX_64_PATTERN = /^[0-9a-f]{64}$/;
const DAYS: readonly SiteDay[] = ['2026-12-11', '2026-12-14'];
const WORKERS: readonly SiteWorker[] = ['A', 'B'];
const REASONS: readonly CorrectionReason[] = ['pause', 'oubli', 'erreur'];
const ACTIONS: readonly SiteAction[] = [
  'schedule', 'time', 'correct', 'approve', 'order', 'receive', 'reserve', 'release',
  'issue', 'return', 'count', 'document', 'close', 'simulate',
];

const ORDER_QUANTITY = 30;
const MECHANISM_CENTS = 456;
const INSTALLED_EXTRAS_CENTS = 50;
const BASE_SOLD_CENTS = 839_700;
const BASE_BUDGET_CENTS = 107_436;
const BASE_ACTUAL_CENTS = 76_860;
const BASE_MATERIAL_ACTUAL_CENTS = 26_460;
const BASE_LABOR_ACTUAL_CENTS = 50_400;
const CHANGE_SOLD_CENTS = 5000;
const CHANGE_BUDGET_CENTS = 3360;
const MAX_COUNT_QUANTITY = 1_000_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value).sort();
  const sortedExpected = [...expected].sort();
  return keys.length === sortedExpected.length && keys.every((key, index) => key === sortedExpected[index]);
}

function isSafeInteger(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === 'number'
    && Number.isSafeInteger(value)
    && value >= minimum
    && value <= maximum;
}

function isMember<T extends string>(value: unknown, choices: readonly T[]): value is T {
  return typeof value === 'string' && choices.includes(value as T);
}

function isSiteAction(value: unknown): value is SiteAction {
  return isMember(value, ACTIONS);
}

function validTimestamp(value: unknown): value is string {
  return typeof value === 'string'
    && value.length <= 40
    && TIMESTAMP_PATTERN.test(value)
    && Number.isFinite(Date.parse(value));
}

function validPayload(action: SiteAction, payload: unknown): boolean {
  if (!isRecord(payload)) return false;
  switch (action) {
    case 'schedule':
      return hasExactKeys(payload, ['day', 'start'])
        && isMember(payload.day, DAYS)
        && isSafeInteger(payload.start, 420, 840)
        && payload.start % 30 === 0;
    case 'time':
      return hasExactKeys(payload, ['worker', 'day', 'minutes'])
        && isMember(payload.worker, WORKERS)
        && isMember(payload.day, DAYS)
        && isSafeInteger(payload.minutes, 1, 240);
    case 'correct':
      return hasExactKeys(payload, ['worker', 'day', 'minutes', 'reason'])
        && isMember(payload.worker, WORKERS)
        && isMember(payload.day, DAYS)
        && isSafeInteger(payload.minutes, 1, 240)
        && isMember(payload.reason, REASONS);
    case 'approve':
      return hasExactKeys(payload, ['document']) && payload.document === 'AV-01';
    case 'order':
    case 'receive':
      return hasExactKeys(payload, ['quantity']) && payload.quantity === ORDER_QUANTITY;
    case 'reserve':
    case 'release':
    case 'issue':
    case 'return':
      return hasExactKeys(payload, ['quantity']) && isSafeInteger(payload.quantity, 1, ORDER_QUANTITY);
    case 'count':
      return hasExactKeys(payload, ['quantity']) && isSafeInteger(payload.quantity, 0, MAX_COUNT_QUANTITY);
    case 'document':
      return hasExactKeys(payload, ['document'])
        && (payload.document === 'FA-01' || payload.document === 'BT-01');
    case 'close':
      return hasExactKeys(payload, ['confirmed']) && payload.confirmed === true;
    case 'simulate':
      return hasExactKeys(payload, ['consent', 'transferId'])
        && payload.consent === true
        && typeof payload.transferId === 'string'
        && HEX_64_PATTERN.test(payload.transferId);
  }
}

function validSiteDecision(value: unknown): value is SiteDecision {
  return isRecord(value)
    && hasExactKeys(value, DECISION_KEYS)
    && isSiteAction(value.action)
    && validPayload(value.action, value.payload);
}

function expectedHourlyCents(decision: SiteDecision): number | null {
  if (decision.action !== 'time' && decision.action !== 'correct') return null;
  if (decision.payload.worker === 'B') return 4200;
  return decision.payload.day === '2026-12-14' ? 4800 : 4600;
}

function validEventStructure(value: unknown): value is SiteEvent {
  if (!isRecord(value) || !hasExactKeys(value, EVENT_KEYS)) return false;
  if (!isSafeInteger(value.revision, 1, SITE_EVENT_LIMIT)
    || typeof value.requestId !== 'string' || !UUID_PATTERN.test(value.requestId)
    || !validTimestamp(value.createdAt)) return false;
  const decision: unknown = { action: value.action, payload: value.payload };
  if (!validSiteDecision(decision)) return false;
  return value.hourlyCents === null || isSafeInteger(value.hourlyCents, 1, 100_000);
}

export function validSiteEvent(value: unknown): value is SiteEvent {
  if (!validEventStructure(value)) return false;
  return value.hourlyCents === expectedHourlyCents(value);
}

function actionFrom(value: unknown): SiteAction | null {
  return isRecord(value) && isSiteAction(value.action) ? value.action : null;
}

function revisionFrom(value: unknown): number | null {
  return isRecord(value) && Number.isSafeInteger(value.revision) ? value.revision as number : null;
}

function fail(
  code: SiteErrorCode,
  message: string,
  revision: number | null,
  action: SiteAction | null,
): never {
  throw new SiteCalculationError(code, message, revision, action);
}

function initialCoreState(): CoreState {
  return {
    revision: 0,
    currentSlot: null,
    approvedChange: false,
    times: { A: null, B: null },
    ordered: 0,
    received: 0,
    reserved: 0,
    issued: 0,
    returned: 0,
    lastMovementRevision: 0,
    lastCount: null,
    invoice: false,
    workTicket: false,
    closed: false,
    closeRevision: null,
    simulated: false,
  };
}

function ownNetIssued(state: CoreState): number {
  return state.issued - state.returned;
}

function requiredQuantity(state: CoreState): number {
  return state.approvedChange ? 23 : 21;
}

function countIsFresh(state: CoreState): boolean {
  return state.lastCount !== null && state.lastCount.revision > state.lastMovementRevision;
}

function assertLotMutable(state: CoreState, revision: number, action: SiteAction): void {
  if (state.workTicket) {
    fail('INVALID_SEQUENCE', 'Le lot matière est figé par BT-01.', revision, action);
  }
}

function applyDecision(
  state: CoreState,
  decision: SiteDecision,
  hourlyCents: number | null,
  revision: number,
): CoreState {
  const { action } = decision;
  if (state.closed && action !== 'simulate') {
    fail('CLOSED', 'Le constat est clos ; seule la simulation reste possible.', revision, action);
  }
  if (state.closed && action === 'simulate' && state.simulated) {
    fail('DUPLICATE_EVENT', 'La simulation a déjà été journalisée.', revision, action);
  }

  switch (decision.action) {
    case 'schedule': {
      if (state.times.A !== null || state.times.B !== null) {
        fail('INVALID_SEQUENCE', 'Le créneau ne peut plus changer après un pointage.', revision, action);
      }
      const current = state.currentSlot;
      if (current !== null && current.day === decision.payload.day && current.start === decision.payload.start) {
        fail('DUPLICATE_EVENT', 'Ce créneau est déjà planifié.', revision, action);
      }
      return {
        ...state,
        revision,
        currentSlot: { day: decision.payload.day, start: decision.payload.start, end: decision.payload.start + 240 },
      };
    }
    case 'time': {
      if (state.currentSlot === null) {
        fail('MISSING_PREREQUISITE', 'Un créneau doit être planifié avant le pointage.', revision, action);
      }
      if (state.currentSlot.day !== decision.payload.day) {
        fail('INVALID_SEQUENCE', 'Le jour du pointage doit correspondre au créneau.', revision, action);
      }
      if (state.times[decision.payload.worker] !== null) {
        fail('DUPLICATE_EVENT', 'Ce salarié possède déjà un pointage pour le créneau.', revision, action);
      }
      const expected = expectedHourlyCents(decision);
      if (hourlyCents !== expected || expected === null) {
        fail('INVALID_RATE', 'Le taux horaire ne correspond pas au salarié et au jour de travail.', revision, action);
      }
      const workerTime: SiteWorkerTime = {
        worker: decision.payload.worker,
        day: decision.payload.day,
        minutes: decision.payload.minutes,
        hourlyCents: expected,
        costCents: laborCostCents(decision.payload.minutes, expected),
        sourceRevision: revision,
        correctionCount: 0,
      };
      return { ...state, revision, times: { ...state.times, [decision.payload.worker]: workerTime } };
    }
    case 'correct': {
      const previous = state.times[decision.payload.worker];
      if (previous === null) {
        fail('MISSING_PREREQUISITE', 'Aucun pointage ne peut être corrigé pour ce salarié.', revision, action);
      }
      if (decision.payload.day !== previous.day) {
        fail('INVALID_SEQUENCE', 'Une correction conserve le jour de travail initial.', revision, action);
      }
      if (decision.payload.minutes === previous.minutes) {
        fail('DUPLICATE_EVENT', 'La correction doit modifier le nombre de minutes.', revision, action);
      }
      if (hourlyCents !== previous.hourlyCents) {
        fail('INVALID_RATE', 'Une correction conserve le taux horaire historique.', revision, action);
      }
      const corrected: SiteWorkerTime = {
        ...previous,
        minutes: decision.payload.minutes,
        costCents: laborCostCents(decision.payload.minutes, previous.hourlyCents),
        sourceRevision: revision,
        correctionCount: previous.correctionCount + 1,
      };
      return { ...state, revision, times: { ...state.times, [decision.payload.worker]: corrected } };
    }
    case 'approve':
      if (state.approvedChange) fail('DUPLICATE_EVENT', 'AV-01 est déjà approuvé.', revision, action);
      assertLotMutable(state, revision, action);
      return { ...state, revision, approvedChange: true };
    case 'order':
      assertLotMutable(state, revision, action);
      if (state.ordered !== 0) fail('DUPLICATE_EVENT', 'BC-01 est déjà commandé.', revision, action);
      return { ...state, revision, ordered: decision.payload.quantity };
    case 'receive':
      assertLotMutable(state, revision, action);
      if (state.ordered !== ORDER_QUANTITY) {
        fail('MISSING_PREREQUISITE', 'BC-01 doit précéder BR-01.', revision, action);
      }
      if (state.received !== 0) fail('DUPLICATE_EVENT', 'BR-01 est déjà réceptionné.', revision, action);
      return {
        ...state,
        revision,
        received: decision.payload.quantity,
        lastMovementRevision: revision,
      };
    case 'reserve': {
      assertLotMutable(state, revision, action);
      const nextReserved = state.reserved + decision.payload.quantity;
      if (nextReserved + ownNetIssued(state) > ORDER_QUANTITY) {
        fail('STOCK_INVARIANT', 'Réservation propre et consommation nette dépassent 30.', revision, action);
      }
      return { ...state, revision, reserved: nextReserved, lastMovementRevision: revision };
    }
    case 'release':
      assertLotMutable(state, revision, action);
      if (decision.payload.quantity > state.reserved) {
        fail('STOCK_INVARIANT', 'La libération dépasse la réservation propre.', revision, action);
      }
      return {
        ...state,
        revision,
        reserved: state.reserved - decision.payload.quantity,
        lastMovementRevision: revision,
      };
    case 'issue':
      assertLotMutable(state, revision, action);
      if (state.received !== ORDER_QUANTITY) {
        fail('MISSING_PREREQUISITE', 'BR-01 est obligatoire avant une sortie.', revision, action);
      }
      if (decision.payload.quantity > state.reserved) {
        fail('STOCK_INVARIANT', 'La sortie dépasse la réservation propre.', revision, action);
      }
      return {
        ...state,
        revision,
        reserved: state.reserved - decision.payload.quantity,
        issued: state.issued + decision.payload.quantity,
        lastMovementRevision: revision,
      };
    case 'return':
      assertLotMutable(state, revision, action);
      if (state.received !== ORDER_QUANTITY) {
        fail('MISSING_PREREQUISITE', 'BR-01 est obligatoire avant un retour.', revision, action);
      }
      if (decision.payload.quantity > ownNetIssued(state)) {
        fail('STOCK_INVARIANT', 'Le retour dépasse les sorties nettes propres.', revision, action);
      }
      return {
        ...state,
        revision,
        returned: state.returned + decision.payload.quantity,
        lastMovementRevision: revision,
      };
    case 'count':
      if (state.received !== ORDER_QUANTITY) {
        fail('MISSING_PREREQUISITE', 'Une réception est obligatoire avant l’inventaire.', revision, action);
      }
      if (state.lastCount !== null
        && countIsFresh(state)
        && state.lastCount.quantity === decision.payload.quantity) {
        fail('DUPLICATE_EVENT', 'Cet inventaire est déjà à jour.', revision, action);
      }
      return { ...state, revision, lastCount: { quantity: decision.payload.quantity, revision } };
    case 'document':
      if (decision.payload.document === 'FA-01') {
        if (state.received !== ORDER_QUANTITY) {
          fail('MISSING_PREREQUISITE', 'BR-01 doit précéder FA-01.', revision, action);
        }
        if (state.invoice) fail('DUPLICATE_EVENT', 'FA-01 est déjà rapprochée.', revision, action);
        return { ...state, revision, invoice: true };
      }
      if (state.workTicket) fail('DUPLICATE_EVENT', 'BT-01 est déjà rapproché.', revision, action);
      if (!state.invoice || state.times.A === null || state.times.B === null) {
        fail('MISSING_PREREQUISITE', 'FA-01 et les deux pointages sont obligatoires avant BT-01.', revision, action);
      }
      if (state.reserved !== 0 || ownNetIssued(state) !== requiredQuantity(state)) {
        fail('STOCK_INVARIANT', 'BT-01 exige zéro réservation et la quantité nette du besoin.', revision, action);
      }
      return { ...state, revision, workTicket: true };
    case 'close':
      if (state.currentSlot === null
        || state.times.A === null || state.times.B === null
        || state.received !== ORDER_QUANTITY
        || !state.invoice || !state.workTicket
        || state.reserved !== 0
        || ownNetIssued(state) !== requiredQuantity(state)
        || !countIsFresh(state)) {
        fail('MISSING_PREREQUISITE', 'Le planning, les temps, les pièces, le stock et un inventaire frais sont requis.', revision, action);
      }
      return { ...state, revision, closed: true, closeRevision: revision };
    case 'simulate':
      if (!state.closed) {
        fail('MISSING_PREREQUISITE', 'La clôture est obligatoire avant la simulation.', revision, action);
      }
      return { ...state, revision, simulated: true };
  }
}

function replayEvents(events: readonly SiteEvent[]): CoreState {
  if (!Array.isArray(events)) fail('INVALID_EVENT', 'Le journal doit être une liste.', null, null);
  if (events.length > SITE_EVENT_LIMIT) {
    fail('EVENT_LIMIT', `Le journal local est limité à ${SITE_EVENT_LIMIT} événements.`, null, null);
  }
  let state = initialCoreState();
  const requestIds = new Set<string>();
  for (let index = 0; index < events.length; index += 1) {
    const raw: unknown = events[index];
    if (!validSiteEvent(raw)) {
      if (validEventStructure(raw)) {
        fail('INVALID_RATE', 'Le taux horaire de l’événement ne correspond pas au contrat.', raw.revision, raw.action);
      }
      fail('INVALID_EVENT', 'Événement ERP invalide ou clés inattendues.', revisionFrom(raw), actionFrom(raw));
    }
    const expectedRevision = index + 1;
    if (raw.revision !== expectedRevision) {
      fail('INVALID_REVISION', 'Les révisions doivent être continues à partir de 1.', raw.revision, raw.action);
    }
    if (requestIds.has(raw.requestId)) {
      fail('DUPLICATE_EVENT', 'Un requestId ne peut apparaître qu’une fois dans le journal.', raw.revision, raw.action);
    }
    requestIds.add(raw.requestId);
    state = applyDecision(state, raw, raw.hourlyCents, raw.revision);
  }
  return state;
}

function workerCost(workerTime: SiteWorkerTime | null): number {
  return workerTime?.costCents ?? 0;
}

function taskState(
  code: SiteTaskCode,
  soldCents: number,
  budgetCents: number,
  actualCents: number,
  siteClosed: boolean,
  taskClosed: boolean,
): SiteTaskState {
  return {
    code,
    soldCents,
    budgetCents,
    actualCents,
    varianceCents: actualCents - budgetCents,
    contributionDirectCents: siteClosed ? soldCents - actualCents : null,
    status: taskClosed ? 'closed' : 'in_progress',
  };
}

function publicState(state: CoreState): SiteState {
  const required = requiredQuantity(state);
  const netIssued = ownNetIssued(state);
  const budgetEl = breakdown(COMMON, required);
  const timeCostCents = workerCost(state.times.A) + workerCost(state.times.B);
  const materialEl = netIssued * MECHANISM_CENTS + (state.workTicket ? netIssued * 24 : 0);
  const otherEl = state.workTicket ? netIssued * 26 : 0;
  const actualEl = materialEl + timeCostCents + otherEl;
  const intelligence = calculateJobIntelligence({
    initialSoldCents: BASE_SOLD_CENTS,
    planned: [{ category: 'other', otherCostCents: BASE_BUDGET_CENTS }],
    actual: [{ category: 'other', amountHtCents: BASE_ACTUAL_CENTS + actualEl }],
    time: [],
    changeOrders: state.approvedChange
      ? [{
        status: 'approved',
        soldDeltaCents: CHANGE_SOLD_CENTS,
        plannedCostDeltaCents: CHANGE_BUDGET_CENTS,
        category: 'other',
      }]
      : [],
    progressPercent: state.closed ? 100 : 0,
  });
  const tasks: Record<SiteTaskCode, SiteTaskState> = {
    'GO-01': taskState('GO-01', 691_200, 23_616, 24_120, state.closed, true),
    'DB-01': taskState('DB-01', 96_000, 48_540, 52_740, state.closed, true),
    'EL-01': taskState('EL-01', required * COMMON.saleCents, budgetEl.costCents, actualEl, state.closed, state.closed),
  };
  const alerts: SiteAlert[] = [{
    code: 'GO_DIRECT_MARGIN_REVIEW',
    level: 'warning',
    message: 'GO-01 présente un taux de marge directe artificiellement élevé ; relire sans modifier le prix.',
  }];
  if (!state.closed) {
    alerts.push({
      code: 'INCOMPLETE_ACTUALS',
      level: 'info',
      message: 'Les coûts et pièces sont incomplets : aucune contribution directe définitive avant clôture.',
    });
  }

  return {
    revision: state.revision,
    closed: state.closed,
    closeRevision: state.closeRevision,
    simulated: state.simulated,
    currentSlot: state.currentSlot === null ? null : { ...state.currentSlot },
    approvedChange: state.approvedChange,
    documents: { invoice: state.invoice, workTicket: state.workTicket },
    times: {
      A: state.times.A === null ? null : { ...state.times.A },
      B: state.times.B === null ? null : { ...state.times.B },
      totalMinutes: (state.times.A?.minutes ?? 0) + (state.times.B?.minutes ?? 0),
      costCents: timeCostCents,
    },
    requirements: {
      required,
      missing: Math.max(required - netIssued, 0),
      excess: Math.max(netIssued - required, 0),
    },
    stock: {
      ordered: state.ordered,
      received: state.received,
      reserved: state.reserved,
      issued: state.issued,
      returned: state.returned,
      netIssued,
      projectStockDelta: state.received - netIssued,
      lastCount: state.lastCount === null ? null : { ...state.lastCount },
      freshCount: countIsFresh(state),
    },
    committedCents: state.ordered * MECHANISM_CENTS,
    costs: {
      materialCents: BASE_MATERIAL_ACTUAL_CENTS + materialEl,
      laborCents: BASE_LABOR_ACTUAL_CENTS + timeCostCents,
      otherCents: otherEl,
    },
    soldCents: intelligence.soldCents,
    budgetCents: intelligence.plannedCostCents,
    actualCents: intelligence.actualCostCents,
    varianceCents: intelligence.varianceCents,
    tasks,
    contributionDirectCents: state.closed ? intelligence.currentMarginCents : null,
    outsideScopeActualCents: 0,
    alerts,
    limits: { maxEvents: SITE_EVENT_LIMIT, maxQuantity: MAX_COUNT_QUANTITY },
  };
}

export function calculateSite(events: readonly SiteEvent[]): SiteState {
  return publicState(replayEvents(events));
}

export function previewSiteAction(
  events: readonly SiteEvent[],
  decision: SiteDecision,
): SiteActionPreview {
  try {
    const state = replayEvents(events);
    if (!validSiteDecision(decision)) {
      fail('INVALID_EVENT', 'Décision ERP invalide ou clés inattendues.', null, actionFrom(decision));
    }
    const rate = expectedHourlyCents(decision);
    const next = applyDecision(state, decision, rate, state.revision + 1);
    return { ok: true, state: publicState(next), expectedHourlyCents: rate };
  } catch (error: unknown) {
    if (!(error instanceof SiteCalculationError)) throw error;
    return {
      ok: false,
      error: {
        code: error.code,
        message: error.message,
        eventRevision: error.eventRevision,
        action: error.action,
      },
    };
  }
}
