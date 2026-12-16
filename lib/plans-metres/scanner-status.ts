export const PLAN_SCANNER_REACHABILITIES = ['reachable', 'stale', 'offline', 'never_seen'] as const;
export const PLAN_SCAN_STATES = ['waiting', 'scanning', 'expired', 'rejected', 'validated', 'failed'] as const;

export type PlanScannerReachability = typeof PLAN_SCANNER_REACHABILITIES[number];
export type PlanScanState = typeof PLAN_SCAN_STATES[number];

export interface ProjectPlanScannerStatus {
  project_id: string;
  reachability: PlanScannerReachability;
  last_poll_at: string | null;
  last_job_claimed_at: string | null;
}

export interface ProjectPlanScanVersion {
  document_id: string;
  version_id: string;
  version_number: number;
  scan_state: PlanScanState;
  reason: string | null;
  attempt_count: number;
  created_at: string;
  enqueued_at: string | null;
  deadline_at: string | null;
}

export interface BlockedPlanScanAlert {
  organization_id: string;
  project_id: string;
  document_id: string;
  version_id: string;
  scan_state: 'waiting' | 'expired' | 'failed';
  reason: string | null;
  blocked_since: string;
  last_poll_at: string | null;
  reachability: PlanScannerReachability;
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function parsePlanTimestamp(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return undefined;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const daysInMonth = month >= 1 && month <= 12
    ? new Date(Date.UTC(year, month, 0)).getUTCDate()
    : 0;
  if (day < 1 || day > daysInMonth || hour > 23 || minute > 59 || second > 59) return undefined;
  return Number.isFinite(Date.parse(value)) ? value : undefined;
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && uuid.test(value);
}

function isReachability(value: unknown): value is PlanScannerReachability {
  return typeof value === 'string' && PLAN_SCANNER_REACHABILITIES.includes(value as PlanScannerReachability);
}

function isScanState(value: unknown): value is PlanScanState {
  return typeof value === 'string' && PLAN_SCAN_STATES.includes(value as PlanScanState);
}

function isCounter(value: unknown, minimum = 0): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum;
}

export function parseProjectPlanScannerStatus(value: unknown): ProjectPlanScannerStatus | null {
  if (!Array.isArray(value) || value.length !== 1) return null;
  const row = value[0];
  if (!row || typeof row !== 'object') return null;
  const candidate = row as Record<string, unknown>;
  const lastPollAt = parsePlanTimestamp(candidate.last_poll_at);
  const lastJobClaimedAt = parsePlanTimestamp(candidate.last_job_claimed_at);
  if (
    !isUuid(candidate.project_id)
    || !isReachability(candidate.reachability)
    || lastPollAt === undefined
    || lastJobClaimedAt === undefined
    || (candidate.reachability === 'never_seen' && (lastPollAt !== null || lastJobClaimedAt !== null))
    || (candidate.reachability !== 'never_seen' && lastPollAt === null)
    || (lastPollAt !== null && lastJobClaimedAt !== null && Date.parse(lastJobClaimedAt) > Date.parse(lastPollAt))
  ) return null;
  return candidate as unknown as ProjectPlanScannerStatus;
}

export function parseProjectPlanScanVersions(value: unknown): ProjectPlanScanVersion[] | null {
  if (!Array.isArray(value)) return null;
  const rows: ProjectPlanScanVersion[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const row = item as Record<string, unknown>;
    const createdAt = parsePlanTimestamp(row.created_at);
    const enqueuedAt = parsePlanTimestamp(row.enqueued_at);
    const deadlineAt = parsePlanTimestamp(row.deadline_at);
    if (
      !isUuid(row.document_id) || !isUuid(row.version_id)
      || !isCounter(row.version_number, 1) || !isCounter(row.attempt_count)
      || !isScanState(row.scan_state)
      || !(row.reason === null || typeof row.reason === 'string')
      || typeof createdAt !== 'string' || enqueuedAt === undefined || deadlineAt === undefined
    ) return null;
    rows.push(row as unknown as ProjectPlanScanVersion);
  }
  return rows;
}

export function parseBlockedPlanScanAlerts(value: unknown): BlockedPlanScanAlert[] | null {
  if (!Array.isArray(value)) return null;
  const rows: BlockedPlanScanAlert[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const row = item as Record<string, unknown>;
    const blockedSince = parsePlanTimestamp(row.blocked_since);
    const lastPollAt = parsePlanTimestamp(row.last_poll_at);
    if (
      !isUuid(row.organization_id) || !isUuid(row.project_id)
      || !isUuid(row.document_id) || !isUuid(row.version_id)
      || !['waiting', 'expired', 'failed'].includes(String(row.scan_state))
      || !(row.reason === null || typeof row.reason === 'string')
      || typeof blockedSince !== 'string' || lastPollAt === undefined
      || !isReachability(row.reachability)
      || (row.reachability === 'never_seen' && lastPollAt !== null)
      || (row.reachability !== 'never_seen' && lastPollAt === null)
    ) return null;
    rows.push(row as unknown as BlockedPlanScanAlert);
  }
  return rows;
}

export function canImportWithScanner(status: ProjectPlanScannerStatus | null): boolean {
  return status?.reachability === 'reachable';
}
