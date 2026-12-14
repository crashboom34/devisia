export type SimulationReading = {
  periodStart: string; simulationEnabled: boolean; aiStopped: true; providerCallsAllowed: false;
  remoteRenderClosed: true; visionAvailable: boolean; visionMode: 'closed' | 'beta' | 'commercial';
  limitPerProject: number; budgetPerProjectMicros: number; totalVariants: number; totalSimulatedMicros: number;
};

/** Reject stale, partial or contradictory server responses. No client-side
 * defaults can be mistaken for an authenticated administrative reading. */
export function simulationReading(data: unknown, now = new Date()): SimulationReading | null {
  if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).length !== 11) return null;
  const item = data as Record<string, unknown>;
  const inRange = (x: unknown, low: number, high: number = Number.MAX_SAFE_INTEGER) =>
    typeof x === 'number' && Number.isSafeInteger(x) && x >= low && x <= high;
  if (typeof item.periodStart !== 'string' ||
      Date.parse(item.periodStart) !== Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) ||
      typeof item.simulationEnabled !== 'boolean' || item.aiStopped !== true || item.providerCallsAllowed !== false ||
      item.remoteRenderClosed !== true || typeof item.visionAvailable !== 'boolean' ||
      !['closed', 'beta', 'commercial'].includes(String(item.visionMode)) ||
      typeof item.visionMode !== 'string' ||
      !inRange(item.limitPerProject, 1, 100) || !inRange(item.budgetPerProjectMicros, 1, 100000000) ||
      !inRange(item.totalVariants, 0) || !inRange(item.totalSimulatedMicros, 0) ||
      ((item.totalVariants === 0) !== (item.totalSimulatedMicros === 0))) return null;
  return data as SimulationReading;
}
