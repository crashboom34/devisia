import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { supplierService } from '../lib/suppliers/api';
import type { SupplierWorkspace, SupplierRequest } from '../lib/suppliers/workspace';

const { backend, rpc, reply } = vi.hoisted(() => {
  const reply = vi.fn();
  const rpc = vi.fn(() => ({ abortSignal: reply }));
  return { backend: { valid: true, url: 'http://127.0.0.1:54331' }, rpc, reply };
});
vi.mock('@/lib/supabase', () => ({ getSupabaseClient: () => ({ rpc }), supabaseConfiguration: backend }));

const testId = '17000000-0000-4000-8000-000000000001';
const scope = { projectId: testId, canSave: true } as SupplierWorkspace;
const draft = { p_project_id: testId } as SupplierRequest;
const signal = new AbortController().signal;
const read = () => supplierService.read(testId, testId, signal);
const send = () => supplierService.write(scope, draft, signal);

beforeEach(() => {
  vi.stubGlobal('window', { location: { origin: 'http://127.0.0.1:3157' } });
  vi.stubEnv('NEXT_PUBLIC_SUPPLIER_STUDY_ENABLED', 'true');
  vi.stubEnv('NEXT_PUBLIC_PLAN_VISION_ENABLED', 'false');
  backend.url = 'http://127.0.0.1:54331';
  backend.valid = true;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('Barrières de liaison fournisseur', () => {
  it.each(['production', 'disarmed', 'external page', 'external target', 'unchecked config', 'live vision'])(
    'ne contacte aucun service quand la protection %s intervient', async reason => {
      if (reason === 'production') vi.stubEnv('NODE_ENV', 'production');
      if (reason === 'disarmed') vi.stubEnv('NEXT_PUBLIC_SUPPLIER_STUDY_ENABLED', 'false');
      if (reason === 'external page') vi.stubGlobal('window', { location: { origin: 'https://app.example.test' } });
      if (reason === 'external target') backend.url = 'https://db.example.test';
      if (reason === 'unchecked config') backend.valid = false;
      if (reason === 'live vision') vi.stubEnv('NEXT_PUBLIC_PLAN_VISION_ENABLED', 'true');
      expect(await read()).toBeNull();
      await expect(send()).rejects.toMatchObject({ kind: 'access' });
      expect(rpc).not.toHaveBeenCalled();
    });

  it('n’écrit jamais en consultation seule ou après un changement de chantier', async () => {
    await expect(supplierService.write({ ...scope, canSave: false }, draft, signal)).rejects.toMatchObject({ kind: 'access' });
    await expect(supplierService.write({ ...scope, projectId: 'other' }, draft, signal)).rejects.toMatchObject({ kind: 'access' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([['42501', 'access'], ['P1703', 'access'], ['P1704', 'stale'], ['P1706', 'stale'],
    ['23505', 'refused'], ['P1707', 'refused'], ['gateway', 'unknown']])(
    'gère le code %s sans divulguer le message du serveur', async (code, kind) => {
      reply.mockResolvedValueOnce({ data: null, error: { code, message: 'not for client' } });
      await expect(send()).rejects.toMatchObject({ kind, message: kind });
      expect(rpc).toHaveBeenCalledExactlyOnceWith('approve_supplier_document', draft);
    });

  it('refuse une écriture dont la relecture n’est plus autorisée', async () => {
    reply.mockResolvedValueOnce({ data: { revision: 1 }, error: null })
      .mockResolvedValueOnce({ data: null, error: { code: '42501' } });
    await expect(send()).rejects.toMatchObject({ kind: 'access' });
    expect(rpc).toHaveBeenLastCalledWith('get_supplier_workspace', { p_project_id: testId });
  });
});
