import { describe, expect, it, vi } from 'vitest';
import { proposeQuoteCommand, QuoteCommandHttpError, type QuoteCommandDependencies } from '../supabase/functions/_shared/quote-command-handler';
import { QUOTE_COMMAND_INSTRUCTIONS, QUOTE_COMMAND_PROMPT_VERSION } from '../supabase/functions/_shared/quote-command';

const ESTIMATE_ID = '11111111-1111-4111-8111-111111111111';
const REQUEST_ID = '22222222-2222-4222-8222-222222222222';
const ORG_ID = '33333333-3333-4333-8333-333333333333';

const estimate = {
  id: ESTIMATE_ID, organization_id: ORG_ID, estimate_kind: 'quote', quote_status: 'draft', revision: 4, discount_percent: 0,
  categories: [{
    name: 'Carrelage', description: '', subtotal_ht: 900, subtotal_tva: 90, subtotal_ttc: 990,
    items: [{ cost_line_key: '1-1', poste: 'Pose carrelage', description: '', quantity: 20, unit: 'm²', unit_price_ht: 45, tva_percent: 10, amount_ht: 900, tva_amount: 90, amount_ttc: 990, labor_cost: 600 }],
  }],
};

const aiContent = JSON.stringify({
  summary: 'Hausse de la pose',
  clarifications: [],
  operations: [{
    type: 'adjust_price', line: null, lines: ['L1.1'], category_ref: null, new_category: null, poste: null, description: null,
    quantity: null, unit: null, unit_price_ht: null, tva_percent: null, percent: 8, reason: 'pose +8 %',
  }],
});

function dependencies(overrides: Partial<QuoteCommandDependencies> = {}): QuoteCommandDependencies {
  return {
    loadEstimate: vi.fn(async () => structuredClone(estimate)),
    memberRole: vi.fn(async () => 'admin'),
    selectRoute: vi.fn(async () => ({ model: 'economique' }) as never),
    executeRequest: vi.fn(async (_context, _request, validate) => {
      validate?.(aiContent);
      return { content: aiContent, model: { id: 'm' }, costUsdMicros: 120, tokensInput: 300, tokensOutput: 80 } as never;
    }),
    ...overrides,
  };
}

const body = { estimateId: ESTIMATE_ID, revision: 4, command: 'Augmente la pose de 8 %', requestId: REQUEST_ID };

async function expectHttpError(promise: Promise<unknown>, status: number, code: string) {
  await expect(promise).rejects.toBeInstanceOf(QuoteCommandHttpError);
  await promise.catch((error: QuoteCommandHttpError) => {
    expect(error.status).toBe(status);
    expect(error.code).toBe(code);
  });
}

describe('proposeQuoteCommand', () => {
  it('returns validated operations for an admin on the current draft revision', async () => {
    const deps = dependencies();
    const result = await proposeQuoteCommand(deps, 'user-1', body);
    expect(result).toMatchObject({ revision: 4, operations: [{ type: 'adjust_price', lines: ['L1.1'], percent: 8 }], rejected: [] });
    const [context, request] = vi.mocked(deps.executeRequest).mock.calls[0];
    expect(context).toMatchObject({ organizationId: ORG_ID, userId: 'user-1', featureKey: 'quote_review', requestId: `${REQUEST_ID}:quote-command` });
    expect(request.maxOutputTokens).toBeLessThanOrEqual(1_500);
    // Own versioned instructions: the stored quote-review prompt forbids changing amounts.
    expect(request.instructions).toBe(QUOTE_COMMAND_INSTRUCTIONS);
    expect(result.promptVersion).toBe(QUOTE_COMMAND_PROMPT_VERSION);
    expect(request.input).not.toContain('labor_cost');
    expect(request.input).not.toContain('600');
    expect(JSON.parse(request.input)).toMatchObject({ command: 'Augmente la pose de 8 %' });
  });

  it('refuses invalid requests before any AI call', async () => {
    const deps = dependencies();
    await expectHttpError(proposeQuoteCommand(deps, 'user-1', { ...body, command: ' ' }), 400, 'invalid_command');
    await expectHttpError(proposeQuoteCommand(deps, 'user-1', { ...body, command: 'x'.repeat(1_001) }), 400, 'invalid_command');
    await expectHttpError(proposeQuoteCommand(deps, 'user-1', { ...body, estimateId: 'abc' }), 400, 'invalid_request');
    await expectHttpError(proposeQuoteCommand(deps, 'user-1', { ...body, revision: 1.5 }), 400, 'invalid_request');
    expect(deps.executeRequest).not.toHaveBeenCalled();
  });

  it('hides quotes of other companies and refuses non-admin members', async () => {
    await expectHttpError(proposeQuoteCommand(dependencies({ memberRole: vi.fn(async () => null) }), 'user-2', body), 404, 'not_found');
    await expectHttpError(proposeQuoteCommand(dependencies({ loadEstimate: vi.fn(async () => null) }), 'user-2', body), 404, 'not_found');
    const member = dependencies({ memberRole: vi.fn(async () => 'member') });
    await expectHttpError(proposeQuoteCommand(member, 'user-3', body), 403, 'forbidden');
    expect(member.executeRequest).not.toHaveBeenCalled();
  });

  it('refuses a quote that is not a draft or has changed since it was displayed', async () => {
    const sent = dependencies({ loadEstimate: vi.fn(async () => ({ ...structuredClone(estimate), quote_status: 'sent' })) });
    await expectHttpError(proposeQuoteCommand(sent, 'user-1', body), 409, 'not_draft');
    const preliminary = dependencies({ loadEstimate: vi.fn(async () => ({ ...structuredClone(estimate), estimate_kind: 'preliminary' })) });
    await expectHttpError(proposeQuoteCommand(preliminary, 'user-1', body), 409, 'not_draft');
    await expectHttpError(proposeQuoteCommand(dependencies(), 'user-1', { ...body, revision: 3 }), 409, 'stale_revision');
  });

  it('maps an unusable AI response to a 502 without exposing it', async () => {
    const deps = dependencies({
      executeRequest: vi.fn(async (_context, _request, validate) => {
        validate?.('{"operations":"tout supprimer"}');
        return {} as never;
      }),
    });
    await expectHttpError(proposeQuoteCommand(deps, 'user-1', body), 502, 'invalid_ai_response');
  });
});
