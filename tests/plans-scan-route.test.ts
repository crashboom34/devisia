import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET, POST } from '@/app/api/projects/[projectId]/plans/route';
import { createPlansReadClient, createPlansRequestClient } from '@/lib/plans-metres/server-auth';

vi.mock('@/lib/plans-metres/server-auth', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/plans-metres/server-auth')>(),
  createPlansRequestClient: vi.fn(),
  createPlansReadClient: vi.fn(),
}));

const projectId = 'c1100000-0000-4000-8000-000000000001';
const versionId = 'c1100000-0000-4000-8000-000000000002';
const availableId = 'c1100000-0000-4000-8000-000000000003';
const documentId = 'c1100000-0000-4000-8000-000000000004';
const recoveryId = 'c1100000-0000-4000-8000-000000000005';
const targetVersionId = 'c1100000-0000-4000-8000-000000000006';
const requestId = 'c1100000-0000-4000-8000-000000000007';
const endpoint = `http://127.0.0.1/api/projects/${projectId}/plans`;
const ctx = { params: Promise.resolve({ projectId }) };

function fixture(reason = 'SCAN_TIMEOUT', recoveryError?: { code: string; message: string }) {
  const statuses = [
    { version_id: versionId, status: 'failed', reason },
    { version_id: availableId, status: 'clean' },
  ];
  const rows = [
    { id: versionId, validation_status: 'quarantined', rejection_reason: null },
    { id: availableId, validation_status: 'validated', rejection_reason: null },
  ];
  const get = vi.fn().mockResolvedValue({ data: rows, error: null });
  const invoke = vi.fn(async (action: string) => action === 'manage-plan-storage'
    ? { data: { upload: { bucket: 'project-plans', path: 'fixture', token: 'signed-token' } }, error: null }
    : { data: { version: { id: versionId } }, error: null });
  const rpc = vi.fn(async (action: string, args?: Record<string, unknown>) => {
    if (action === 'get_plan_measurement_capability') return { data: { enabled: true, maxFileBytes: 20 * 1024 * 1024 }, error: null };
    if (action === 'get_plan_scan_status') return { data: statuses, error: null };
    if (action === 'enqueue_plan_scan') return { data: [statuses[0]], error: null };
    if (action === 'prepare_expired_plan_scan_recovery') {
      if (recoveryError) return { data: null, error: recoveryError };
      return { data: [{
        recovery_id: recoveryId,
        request_id: requestId,
        project_id: projectId,
        document_id: documentId,
        source_version_id: versionId,
        target_version_id: targetVersionId,
        target_version_number: 2,
        recovery_state: 'upload_required',
        upload_required: true,
        idempotent: args?.p_request_id !== requestId,
        scanner_last_poll_at: '2026-12-16T08:30:00Z',
      }], error: null };
    }
    throw new Error('Unexpected database call');
  });
  vi.mocked(createPlansRequestClient).mockResolvedValue({
    client: { rpc, functions: { invoke } },
  } as unknown as Awaited<ReturnType<typeof createPlansRequestClient>>);
  vi.mocked(createPlansReadClient).mockReturnValue(Promise.resolve({ get, rpc, signPreviews: vi.fn() }) as ReturnType<typeof createPlansReadClient>);
  return { rpc, invoke, get };
}

function finalizeRequest() {
  return new Request(endpoint, { method: 'POST', body: JSON.stringify({ action: 'finalizeUpload', versionId }) });
}

function recoveryRequest(id = requestId) {
  return new Request(endpoint, { method: 'POST', body: JSON.stringify({
    action: 'prepareExpiredScanRecovery', documentId, expiredVersionId: versionId, requestId: id,
  }) });
}

describe('Plans asynchronous admission route', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('uses the authenticated queue and sends HTTP 202 without invoking legacy validation', async () => {
    vi.stubEnv('PLAN_SCAN_QUEUE_ENABLED', 'true');
    const { rpc, invoke } = fixture();
    const response = await POST(finalizeRequest(), ctx);
    expect(response.status).toBe(202);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ queued: true, version: { id: versionId, validationStatus: 'quarantined', pageCount: null } });
    expect(rpc).toHaveBeenCalledWith('enqueue_plan_scan', { p_project_id: projectId, p_version_id: versionId });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('prepares one server-owned recovery target and signs only that target', async () => {
    vi.stubEnv('PLAN_SCAN_QUEUE_ENABLED', 'true');
    const { rpc, invoke } = fixture();
    const response = await POST(recoveryRequest(), ctx);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      recovery: {
        requestId, sourceVersionId: versionId, targetVersionId, targetVersionNumber: 2,
        recoveryState: 'upload_required', uploadRequired: true, idempotent: false,
      },
      upload: { bucket: 'project-plans', token: 'signed-token' },
    });
    expect(rpc).toHaveBeenCalledWith('prepare_expired_plan_scan_recovery', {
      p_project_id: projectId, p_document_id: documentId, p_expired_version_id: versionId, p_request_id: requestId,
    });
    expect(invoke).toHaveBeenCalledWith('manage-plan-storage', {
      body: { action: 'createUploadUrl', projectId, versionId: targetVersionId },
    });
  });

  it('accepts a canonical request key after a lost response without changing target', async () => {
    vi.stubEnv('PLAN_SCAN_QUEUE_ENABLED', 'true');
    const { invoke } = fixture();
    const first = await POST(recoveryRequest(), ctx);
    const replay = await POST(recoveryRequest('c1100000-0000-4000-8000-000000000008'), ctx);
    expect((await first.json()).recovery.targetVersionId).toBe(targetVersionId);
    await expect(replay.json()).resolves.toMatchObject({
      recovery: { requestId, targetVersionId, idempotent: true },
    });
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{ code: '42501', message: 'Plan recovery access denied' }, 403, 'droits nécessaires'],
    [{ code: '55000', message: 'Plan scanner is not reachable' }, 409, 'Reprise indisponible'],
    [{ code: '23505', message: 'Plan recovery request conflict' }, 409, 'autre demande'],
  ] as const)('fails closed when the recovery guard changes', async (databaseError, status, message) => {
    vi.stubEnv('PLAN_SCAN_QUEUE_ENABLED', 'true');
    const { invoke } = fixture('SCAN_TIMEOUT', databaseError);
    const response = await POST(recoveryRequest(), ctx);
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({ error: expect.stringContaining(message) });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('keeps a technical failure distinct from an expired scan', async () => {
    vi.stubEnv('PLAN_SCAN_QUEUE_ENABLED', 'true');
    fixture('SCAN_UNAVAILABLE');
    const response = await GET(new Request(endpoint + '?view=scan-status'), ctx);
    expect(response.status).toBe(200);
    expect((await response.json()).documents[0].scanStatus).toBe('failed');
  });

  it('returns only state and terminal guidance in a lightweight status response', async () => {
    vi.stubEnv('PLAN_SCAN_QUEUE_ENABLED', 'true');
    const { invoke, get } = fixture();
    const response = await GET(new Request(endpoint + '?view=scan-status'), ctx);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ documents: [
      { id: versionId, validationStatus: 'quarantined', rejectionReason: null, scanStatus: 'expired' },
      { id: availableId, validationStatus: 'validated', rejectionReason: null },
    ] });
    expect(get).toHaveBeenCalledWith('plan_document_versions', new URLSearchParams({
      select: 'id,validation_status,rejection_reason',
      project_id: `eq.${projectId}`,
      deleted_at: 'is.null',
    }));
    expect(invoke).not.toHaveBeenCalled();
  });

  it('keeps the previous synchronous response when the queue is disabled', async () => {
    vi.stubEnv('PLAN_SCAN_QUEUE_ENABLED', 'false');
    const { rpc, invoke } = fixture();
    const response = await POST(finalizeRequest(), ctx);
    expect(response.status).toBe(200);
    expect(invoke).toHaveBeenCalledWith('validate-plan-upload', { body: { projectId, versionId } });
    expect(rpc).not.toHaveBeenCalledWith('enqueue_plan_scan', expect.anything());
  });
});
