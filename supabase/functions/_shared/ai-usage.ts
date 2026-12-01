export type AiUsageStatus = 'success' | 'error' | 'timeout' | 'rate_limited';

export function classifyAiUsageStatus(httpStatus?: number, timedOut = false): AiUsageStatus {
  if (timedOut) return 'timeout';
  if (httpStatus === 429) return 'rate_limited';
  return httpStatus !== undefined && httpStatus >= 200 && httpStatus < 300 ? 'success' : 'error';
}

export function aiAttemptDurationMs(startedAtMs: number, endedAtMs = Date.now()): number {
  return Math.max(0, Math.round(endedAtMs - startedAtMs));
}

export function safeAiErrorMessage(status: AiUsageStatus, httpStatus?: number): string | null {
  if (status === 'success') return null;
  if (status === 'timeout') return 'AI request timed out';
  if (status === 'rate_limited') return 'AI provider rate limited the request';
  return httpStatus ? `AI provider returned HTTP ${httpStatus}` : 'AI request failed';
}

export function shouldFallbackAiProvider(status?: number, code?: string): boolean {
  if (code === 'credit_balance_exhausted' || code === 'insufficient_quota' || code === 'authentication_error') return false;
  return status === 404 || status === 429 || code === 'model_unavailable';
}

export function resolveAiRequestId(value?: unknown): string {
  if (value === undefined || value === null || value === '') return crypto.randomUUID();
  if (typeof value !== 'string' || value.length > 36
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error('Identifiant de requête IA invalide');
  }
  return value.toLowerCase();
}
