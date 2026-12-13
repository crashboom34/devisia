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
const endpoint = `http://127.0.0.1/api/projects/${projectId}/plans`;
const ctx = { params: Promise.resolve({ projectId }) };

function fixture() {
  const statuses = [
    { version_id: versionId, status: 'failed' },
    { version_id: availableId, status: 'clean' },
  ];
  const rows = [
    { id: versionId, validation_status: 'quarantined', rejection_reason: null },
    { id: availableId, validation_status: 'validated', rejection_reason: null },
  ];
  const get = vi.fn().mockResolvedValue({ data: rows, error: null });
  const invoke = vi.fn().mockResolvedValue({ data: { version: { id: versionId } }, error: null });
  const rpc = vi.fn(async (action: string) => {
    if (action === 'get_plan_measurement_capability') return { data: { enabled: true, maxFileBytes: 20 * 1024 * 1024 }, error: null };
    if (action === 'get_plan_scan_status') return { data: statuses, error: null };
    if (action === 'enqueue_plan_scan') return { data: [statuses[0]], error: null };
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
