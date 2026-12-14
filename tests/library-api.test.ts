import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { libraryService } from '../lib/library/api';
import type { Library, LibraryRequest } from '../lib/library/workspace';

const { backend, rpc, reply } = vi.hoisted(() => {
  const reply = vi.fn();
  const rpc = vi.fn(() => ({ abortSignal: reply }));
  return { backend: { valid: true, url: 'http://127.0.0.1:54331' }, rpc, reply };
});
vi.mock('@/lib/supabase', () => ({ getSupabaseClient: () => ({ rpc }), supabaseConfiguration: backend }));

const testId = '18000000-0000-4000-8000-000000000001';
const scope = { projectId: testId, canSave: true } as Library;
const draft = { p_project_id: testId } as LibraryRequest;
const signal = new AbortController().signal;
const read = () => libraryService.read(testId, testId, signal);
const send = () => libraryService.write(scope, draft, signal);

beforeEach(() => {
  vi.stubGlobal('window', { location: { origin: 'http://127.0.0.1:3158' } });
  vi.stubEnv('NEXT_PUBLIC_LIBRARY_STUDY_ENABLED', 'true');
  vi.stubEnv('NEXT_PUBLIC_PLAN_VISION_ENABLED', 'false');
  backend.url = 'http://127.0.0.1:54331';
  backend.valid = true;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  reply.mockReset();
});

describe('Protection de la bibliothèque privée', () => {
  it.each(['production', 'disarmed', 'external page', 'external target', 'unchecked config', 'live vision'])(
    'ne contacte aucun service quand la protection %s intervient', async reason => {
      if (reason === 'production') vi.stubEnv('NODE_ENV', 'production');
      if (reason === 'disarmed') vi.stubEnv('NEXT_PUBLIC_LIBRARY_STUDY_ENABLED', 'false');
      if (reason === 'external page') vi.stubGlobal('window', { location: { origin: 'https://app.example.test' } });
      if (reason === 'external target') backend.url = 'https://db.example.test';
      if (reason === 'unchecked config') backend.valid = false;
      if (reason === 'live vision') vi.stubEnv('NEXT_PUBLIC_PLAN_VISION_ENABLED', 'true');
      expect(await read()).toBeNull();
      await expect(send()).rejects.toMatchObject({ kind: 'access' });
      expect(rpc).not.toHaveBeenCalled();
    });

  it('n’écrit jamais en consultation seule ou après un changement de chantier', async () => {
    await expect(libraryService.write({ ...scope, canSave: false }, draft, signal)).rejects.toMatchObject({ kind: 'access' });
    await expect(libraryService.write({ ...scope, projectId: 'other' }, draft, signal)).rejects.toMatchObject({ kind: 'access' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([['42501', 'access'], ['P1803', 'access'], ['P1804', 'stale'], ['P1806', 'stale'],
    ['23505', 'refused'], ['P1807', 'refused'], ['gateway', 'unknown']])(
    'gère le code %s sans divulguer le message du serveur', async (code, kind) => {
      reply.mockResolvedValueOnce({ data: null, error: { code, message: 'not for client' } });
      await expect(send()).rejects.toMatchObject({ kind, message: kind });
      expect(rpc).toHaveBeenCalledExactlyOnceWith('record_work_library', draft);
    });

  it('ne publie pas une bibliothèque privée si la demande a été annulée', async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await libraryService.read(testId, testId, controller.signal)).toBeNull();
    await expect(libraryService.write(scope, draft, controller.signal)).rejects.toMatchObject({ kind: 'access' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('refuse une écriture dont la relecture n’est plus autorisée', async () => {
    reply.mockResolvedValueOnce({ data: { revision: 1 }, error: null })
      .mockResolvedValueOnce({ data: null, error: { code: '42501' } });
    await expect(send()).rejects.toMatchObject({ kind: 'access' });
    expect(rpc).toHaveBeenLastCalledWith('get_work_library', { p_project_id: testId });
  });
});
