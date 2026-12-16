import { describe, expect, it, vi } from 'vitest';
import { PlansClientError, retryLostPlansResponseOnce } from '@/lib/plans-metres/api-client';
import {
  canImportWithScanner,
  parseBlockedPlanScanAlerts,
  parseProjectPlanScannerStatus,
  parseProjectPlanScanVersions,
} from '@/lib/plans-metres/scanner-status';

const projectId = 'c1100000-0000-4000-8000-000000000001';
const organizationId = 'c1100000-0000-4000-8000-000000000002';
const documentId = 'c1100000-0000-4000-8000-000000000003';
const versionId = 'c1100000-0000-4000-8000-000000000004';
const now = '2026-12-15T10:30:00Z';

describe('scanner incident UI contracts', () => {
  it('only enables import for a reachable, well-formed project heartbeat', () => {
    const reachable = parseProjectPlanScannerStatus([{
      project_id: projectId,
      reachability: 'reachable',
      last_poll_at: now,
      last_job_claimed_at: '2026-12-15T10:29:00Z',
    }]);
    expect(reachable).not.toBeNull();
    expect(canImportWithScanner(reachable)).toBe(true);

    for (const reachability of ['stale', 'offline'] as const) {
      const status = parseProjectPlanScannerStatus([{
        project_id: projectId, reachability, last_poll_at: now, last_job_claimed_at: null,
      }]);
      expect(status?.reachability).toBe(reachability);
      expect(canImportWithScanner(status)).toBe(false);
    }
    const neverSeen = parseProjectPlanScannerStatus([{
      project_id: projectId, reachability: 'never_seen', last_poll_at: null, last_job_claimed_at: null,
    }]);
    expect(neverSeen?.reachability).toBe('never_seen');
    expect(canImportWithScanner(neverSeen)).toBe(false);
    expect(canImportWithScanner(null)).toBe(false);
  });

  it('fails closed on an inconsistent or unreadable project heartbeat', () => {
    expect(parseProjectPlanScannerStatus([])).toBeNull();
    expect(parseProjectPlanScannerStatus([{
      project_id: projectId, reachability: 'never_seen', last_poll_at: now, last_job_claimed_at: null,
    }])).toBeNull();
    expect(parseProjectPlanScannerStatus([{
      project_id: projectId, reachability: 'reachable', last_poll_at: null, last_job_claimed_at: null,
    }])).toBeNull();
    expect(parseProjectPlanScannerStatus([{
      project_id: projectId, reachability: 'reachable', last_poll_at: '2026-02-31T10:30:00Z', last_job_claimed_at: null,
    }])).toBeNull();
    expect(parseProjectPlanScannerStatus([{
      project_id: projectId, reachability: 'healthy', last_poll_at: now, last_job_claimed_at: null,
    }])).toBeNull();
  });

  it('keeps waiting, scanning, expiry, rejection, validation and failure distinct', () => {
    const states = ['waiting', 'scanning', 'expired', 'rejected', 'validated', 'failed'];
    const rows = states.map((scan_state, index) => ({
      document_id: documentId,
      version_id: `c1100000-0000-4000-8000-${String(index + 10).padStart(12, '0')}`,
      version_number: index + 1,
      scan_state,
      reason: scan_state === 'failed' ? 'SCANNER_FAILURE' : null,
      attempt_count: index,
      created_at: now,
      enqueued_at: now,
      deadline_at: '2026-12-15T11:30:00Z',
    }));
    expect(parseProjectPlanScanVersions(rows)?.map(row => row.scan_state)).toEqual(states);
    expect(parseProjectPlanScanVersions([{ ...rows[0], scan_state: 'worker_unavailable' }])).toBeNull();
    expect(parseProjectPlanScanVersions([{ ...rows[0], attempt_count: -1 }])).toBeNull();
  });

  it('accepts a blocked alert without heartbeat and rejects leaked or unknown states', () => {
    const alert = {
      organization_id: organizationId,
      project_id: projectId,
      document_id: documentId,
      version_id: versionId,
      scan_state: 'waiting',
      reason: null,
      blocked_since: now,
      last_poll_at: null,
      reachability: 'never_seen',
    };
    expect(parseBlockedPlanScanAlerts([alert])).toEqual([alert]);
    expect(parseBlockedPlanScanAlerts([{ ...alert, scan_state: 'scanning' }])).toBeNull();
    expect(parseBlockedPlanScanAlerts([{ ...alert, reachability: 'offline' }])).toBeNull();
  });
});

describe('scanner recovery response loss', () => {
  it.each([0, 503])('replays the same operation once for retryable status %s', async (status) => {
    const operation = vi.fn()
      .mockRejectedValueOnce(new PlansClientError(status, 'Réponse perdue.'))
      .mockResolvedValueOnce('target-reused');
    await expect(retryLostPlansResponseOnce(operation)).resolves.toBe('target-reused');
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it('does not replay a guarded conflict or retry more than once', async () => {
    const guarded = vi.fn().mockRejectedValue(new PlansClientError(409, 'Reprise indisponible.'));
    await expect(retryLostPlansResponseOnce(guarded)).rejects.toMatchObject({ status: 409 });
    expect(guarded).toHaveBeenCalledTimes(1);

    const unavailable = vi.fn().mockRejectedValue(new PlansClientError(503, 'Indisponible.'));
    await expect(retryLostPlansResponseOnce(unavailable)).rejects.toMatchObject({ status: 503 });
    expect(unavailable).toHaveBeenCalledTimes(2);
  });
});
