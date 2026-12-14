import { describe, expect, it } from 'vitest';
import { parseScannerStatus } from '@/components/admin/ScannerStatus';

describe('scanner status boundary', () => {
  const row = {
    organization_id: '00000000-0000-4000-8000-000000000001',
    reachability: 'reachable',
    last_poll_at: '2026-12-13T17:00:00Z',
    last_job_claimed_at: null,
    pending_jobs: 0,
    scanning_jobs: 0,
    failed_jobs: 0,
  };

  it('accepts the narrow super-admin RPC contract', () => {
    expect(parseScannerStatus([row])).toEqual([row]);
  });

  it('fails closed on unknown states, invalid dates and negative counters', () => {
    expect(parseScannerStatus([{ ...row, reachability: 'healthy' }])).toBeNull();
    expect(parseScannerStatus([{ ...row, last_poll_at: 'unknown' }])).toBeNull();
    expect(parseScannerStatus([{ ...row, last_poll_at: '2026-02-31T17:00:00Z' }])).toBeNull();
    expect(parseScannerStatus([{ ...row, last_job_claimed_at: '2026-12-13T17:00:01Z' }])).toBeNull();
    expect(parseScannerStatus([{ ...row, failed_jobs: -1 }])).toBeNull();
    expect(parseScannerStatus(null)).toBeNull();
  });
});
