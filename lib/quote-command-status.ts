import { isQuoteCommandReady, QUOTE_COMMAND_FUNCTION } from '@/supabase/functions/_shared/quote-command-status';

const PROBE_TIMEOUT_MS = 4_000;

interface ProbeOptions {
  url: string;
  token: string;
  fetcher?: typeof fetch;
}

/**
 * True only when the server function is published, answers the expected contract and is open.
 * Any doubt (absent function, older version, network, timeout) hides the AI command.
 */
export async function fetchQuoteCommandReady({ url, token, fetcher = fetch }: ProbeOptions): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetcher(`${url}/functions/v1/${QUOTE_COMMAND_FUNCTION}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: controller.signal,
    });
    return response.status === 200 && isQuoteCommandReady(await response.json());
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
