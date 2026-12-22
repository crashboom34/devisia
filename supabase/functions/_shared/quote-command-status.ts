// Availability of "Modifier avec l'IA", asked by the interface before it shows the button.
// No quote is read, no model is called and nothing is counted: an answer costs nothing.

export const QUOTE_COMMAND_FUNCTION = 'edit-estimate-command';
export const QUOTE_COMMAND_CONTRACT = 'quote-command-v1';

export interface QuoteCommandStatus {
  function: typeof QUOTE_COMMAND_FUNCTION;
  contract: typeof QUOTE_COMMAND_CONTRACT;
  ready: boolean;
}

export interface QuoteCommandStatusDependencies {
  /** null when the setting cannot be read. */
  emergencyStop: () => Promise<boolean | null>;
  providerConfigured: () => boolean;
}

/** Closed unless every condition is known to hold. The reason is never told to the caller. */
export async function quoteCommandStatus(deps: QuoteCommandStatusDependencies): Promise<QuoteCommandStatus> {
  let ready = false;
  try {
    ready = deps.providerConfigured() && await deps.emergencyStop() === false;
  } catch {
    ready = false;
  }
  return { function: QUOTE_COMMAND_FUNCTION, contract: QUOTE_COMMAND_CONTRACT, ready };
}

/** The published function answers this exact contract; a missing or older one does not. */
export function isQuoteCommandReady(body: unknown): boolean {
  const status = body as Partial<QuoteCommandStatus> | null;
  return typeof status === 'object' && status !== null && status.function === QUOTE_COMMAND_FUNCTION
    && status.contract === QUOTE_COMMAND_CONTRACT && status.ready === true;
}
