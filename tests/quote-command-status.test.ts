import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isQuoteCommandReady, quoteCommandStatus } from '../supabase/functions/_shared/quote-command-status';
import { fetchQuoteCommandReady } from '../lib/quote-command-status';

const READY = { function: 'edit-estimate-command', contract: 'quote-command-v1', ready: true };

describe('quoteCommandStatus', () => {
  it('is ready only with a provider key and no emergency stop', async () => {
    const status = (configured: boolean, stop: boolean | null) =>
      quoteCommandStatus({ providerConfigured: () => configured, emergencyStop: async () => stop });
    expect(await status(true, false)).toEqual(READY);
    expect((await status(false, false)).ready).toBe(false);
    expect((await status(true, true)).ready).toBe(false);
    expect((await status(true, null)).ready).toBe(false);
  });

  it('stays closed when the control setting cannot be read', async () => {
    const status = await quoteCommandStatus({ providerConfigured: () => true, emergencyStop: async () => { throw new Error('db'); } });
    expect(status).toEqual({ ...READY, ready: false });
  });

  it.each([null, {}, 'ok', { ...READY, ready: 'true' }, { ...READY, contract: 'quote-command-v0' }, { ready: true }])(
    'does not recognise %j', (body) => expect(isQuoteCommandReady(body)).toBe(false));
});

describe('fetchQuoteCommandReady', () => {
  const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
  const probe = (fetcher: typeof fetch) => fetchQuoteCommandReady({ url: 'https://projet.example.test', token: 'jeton', fetcher });

  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('accepts the published contract and sends no quote', async () => {
    const fetcher = answer(200, READY);
    expect(await probe(fetcher)).toBe(true);
    const [url, init] = vi.mocked(fetcher).mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://projet.example.test/functions/v1/edit-estimate-command');
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
  });

  it.each([[404, { code: 'NOT_FOUND' }], [405, {}], [401, {}], [500, READY], [200, { ...READY, ready: false }], [200, {}]])(
    'hides the command on %i %j', async (status, body) => expect(await probe(answer(status, body))).toBe(false));

  it('hides the command on a network failure or a page that is not JSON', async () => {
    expect(await probe(vi.fn(async () => { throw new TypeError('network'); }))).toBe(false);
    expect(await probe(vi.fn(async () => new Response('<html>', { status: 200 })))).toBe(false);
  });

  it('gives up after four seconds', async () => {
    const fetcher = vi.fn((_url: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    const pending = probe(fetcher as unknown as typeof fetch);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(await pending).toBe(false);
  });
});
