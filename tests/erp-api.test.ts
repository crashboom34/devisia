import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { erpServiceFor } from '@/lib/erp/api';
import { parseErp, prepareEvent, type ErpSite, type ErpRequest } from '@/lib/erp/workspace';
import { day, project, requestId, tenant, workspace } from './erp-fixture';

const { backend, getSession, rpc, reply } = vi.hoisted(() => {
  const reply = vi.fn();
  const rpc = vi.fn(() => ({ abortSignal: reply }));
  return { backend: { valid: true, url: 'http://127.0.0.1:54331' }, rpc, reply, getSession: vi.fn() };
});
vi.mock('@/lib/supabase', () => ({
  getSupabaseClient: () => ({ auth: { getSession }, rpc }), supabaseConfiguration: backend,
}));

const session = (id: string) => ({ data: { session: { user: { id } } }, error: null });
const service = erpServiceFor(tenant);
const signal = new AbortController().signal;
const read = () => service.read(project, tenant, signal);
let scope: ErpSite;
let op: ErpRequest;
const send = () => service.write(scope, op, signal);
const receipt = { data: { action: 'schedule', requestId: requestId(1), revision: 1 }, error: null };
beforeEach(async () => {
  vi.stubGlobal('window', { location: { origin: 'http://127.0.0.1:3160' } });
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubEnv('NEXT_PUBLIC_ERP_STUDY_ENABLED', 'true');
  vi.stubEnv('NEXT_PUBLIC_PLAN_VISION_ENABLED', 'false');
  backend.url = 'http://127.0.0.1:54331';
  backend.valid = true;
  getSession.mockResolvedValue(session(tenant));
  scope = (await parseErp(workspace(0), project, tenant))!;
  op = prepareEvent(scope, 'schedule', { day, start: 480 }, requestId(1));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  getSession.mockReset();
  reply.mockReset();
});

describe('RPC de l’étude de chantier', () => {
  it.each(['production','inactive','origin','service','configuration','provider','offline','account','signed out'])(
    'aucune lecture ou écriture métier en cas de refus %s', async why => {
      if (why === 'production') vi.stubEnv('NODE_ENV', 'production');
      if (why === 'inactive') vi.stubEnv('NEXT_PUBLIC_ERP_STUDY_ENABLED', 'false');
      if (why === 'origin') vi.stubGlobal('window', { location: { origin: 'https://app.example.test' } });
      if (why === 'service') backend.url = 'https://db.example.test';
      if (why === 'configuration') backend.valid = false;
      if (why === 'provider') vi.stubEnv('NEXT_PUBLIC_PLAN_VISION_ENABLED', 'true');
      if (why === 'offline') vi.stubGlobal('navigator', { onLine: false });
      if (why === 'account') getSession.mockResolvedValue(session(requestId(4)));
      if (why === 'signed out') getSession.mockResolvedValue({ data: { session: null }, error: null });
      expect(await read()).toBeNull();
      await expect(send()).rejects.toMatchObject({ kind: 'access' });
      expect(rpc).not.toHaveBeenCalled();
    });

  it('ne transmet pas une action non autorisée, modifiée ou retirée', async () => {
    for (const other of [{ ...scope, canSave: false }, { ...scope, projectId: requestId(1) },
      { ...scope, controls: { ...scope.controls, plan: false } }]) {
      await expect(service.write(other, op, signal)).rejects.toMatchObject({ kind: 'access' });
    }
    for (const changed of [{ ...op, p_payload: { day, start: 480, privateRate: 42 } }, { ...op, p_expected_revision: 10 },
      { ...op, p_fingerprint: 'd'.repeat(64) }, { ...op, p_request_id: '' }]) {
      await expect(service.write(scope, changed, signal)).rejects.toThrow();
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it('une annulation pendant la relecture de session empêche l’appel', async () => {
    const controller = new AbortController();
    getSession.mockImplementationOnce(async () => { controller.abort(); return session(tenant); });
    await expect(service.write(scope, op, controller.signal)).rejects.toMatchObject({ kind: 'access' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('vérifie la même décision dans le journal avant de confirmer et conserve sa clé en cas de reprise', async () => {
    for (const current of [scope, (await parseErp(workspace(2), project, tenant))!]) {
      reply.mockResolvedValueOnce(receipt).mockResolvedValueOnce({ data: workspace(2), error: null });
      expect((await service.write(current, op, signal)).revision).toBe(2);
      expect(rpc).toHaveBeenNthCalledWith(1, 'record_erp_event', op);
      expect(rpc).toHaveBeenLastCalledWith('get_erp_workspace', { p_project_id: project });
    }
  });

  it('un reçu seul ne suffit pas, et le retrait des droits masque le dossier', async () => {
    reply.mockResolvedValueOnce(receipt).mockResolvedValueOnce({ data: workspace(0), error: null });
    await expect(send()).rejects.toMatchObject({ kind: 'unknown' });
    reply.mockResolvedValueOnce(receipt).mockResolvedValueOnce({ data: null, error: { code: '42501' } });
    await expect(send()).rejects.toMatchObject({ kind: 'access' });
  });

  it.each([['42501','access'], ['P2002','access'], ['P2003','access'], ['PGRST301','access'],
    ['P2001','stale'], ['P2004','stale'], ['P2005','stale'], ['22023','refused'], ['P2007','refused'],
    ['23505','refused'], ['confirmation_unknown','unknown']])(
    'classe %s sans publier les détails du serveur', async (code, kind) => {
      reply.mockResolvedValueOnce({ data: null, error: { code, message: 'information privée' } });
      await expect(send()).rejects.toMatchObject({ kind, message: kind });
      expect(rpc).toHaveBeenCalledExactlyOnceWith('record_erp_event', op);
    });
});
