/** Narrow JSON contracts for the local study readers. Never infer access from a missing flag. */
export function hasShape(value: unknown, keys: string): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const expected = keys.split(' ');
  return Object.keys(value).length === expected.length && expected.every(k => Object.hasOwn(value, k));
}

export function isId(v: unknown): v is string {
  return typeof v === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v) &&
    v !== '00000000-0000-0000-0000-000000000000';
}

export function isHash(v: unknown): v is string {
  return typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
}

export function isTimestamp(v: unknown): v is string {
  if (typeof v !== 'string' ||
      !/^20\d\d-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(v) ||
      !Number.isFinite(Date.parse(v))) return false;
  const day = v.slice(0, 10);
  return new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) === day;
}

export async function sha256(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, x => x.toString(16).padStart(2, '0')).join('');
}
