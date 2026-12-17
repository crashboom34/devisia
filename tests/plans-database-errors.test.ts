import { describe, expect, it } from 'vitest';
import { classifyPlansDatabaseError } from '@/lib/plans-metres/database-errors';

// Messages raised by the candidate SQL (20261206100000, 20261206110000, 20261207100000).
describe('classifyPlansDatabaseError', () => {
  it('explains a full quarantine without implying the file has been admitted', () => {
    const message = 'PLAN_STORAGE_QUARANTINE_LIMIT';
    expect(classifyPlansDatabaseError({ code: '23514', message })).toMatchObject({
      status: 409, cause: 'capacity_reached', message: expect.stringContaining('quarantaine'),
    });
    expect(classifyPlansDatabaseError({ code: '23514', message: message + '_OTHER' }).status).toBe(422);
  });

  it.each([
    'Plans and measurements are disabled',
    'Plans purchasing is disabled',
    'Project knowledge disabled',
  ])('treats the closed or revoked organization gate "%s" as a refusal, not a server failure', (message) => {
    expect(classifyPlansDatabaseError({ code: '55000', message })).toMatchObject({ status: 403, cause: 'feature_closed' });
  });

  it.each([
    'Proposal is not applicable',
    'Proposal measurements changed and must be regenerated',
    'Obsolete measurement for this proposal',
  ])('reports the stale proposal state "%s" as a conflict', (message) => {
    expect(classifyPlansDatabaseError({ code: '55000', message })).toMatchObject({ status: 409, cause: 'stale_state' });
  });

  it('reports the knowledge capacity limit as a conflict with its own cause', () => {
    expect(classifyPlansDatabaseError({ code: '55000', message: 'Project knowledge capacity reached' }))
      .toMatchObject({ status: 409, cause: 'capacity_reached' });
  });

  it('keeps other prerequisite failures as validation refusals', () => {
    expect(classifyPlansDatabaseError({ code: '55000', message: 'Document validation is terminal' }))
      .toMatchObject({ status: 422, cause: 'validation' });
    expect(classifyPlansDatabaseError({ code: '55000' })).toMatchObject({ status: 422, cause: 'validation' });
  });

  it('keeps the existing mapping of other SQLSTATE codes and refuses unknown errors safely', () => {
    expect(classifyPlansDatabaseError({ code: '42501', message: 'Project access denied' })).toMatchObject({ status: 403, cause: 'forbidden' });
    expect(classifyPlansDatabaseError({ code: '28000' })).toMatchObject({ status: 403, cause: 'forbidden' });
    expect(classifyPlansDatabaseError({ code: '23505' })).toMatchObject({ status: 409, cause: 'duplicate' });
    expect(classifyPlansDatabaseError({ code: '23514' })).toMatchObject({ status: 422, cause: 'validation' });
    expect(classifyPlansDatabaseError({ code: '22023' })).toMatchObject({ status: 422, cause: 'validation' });
    expect(classifyPlansDatabaseError({ code: 'XX000', message: 'Plans and measurements are disabled' }))
      .toMatchObject({ status: 500, cause: 'unexpected' });
    expect(classifyPlansDatabaseError(null)).toMatchObject({ status: 500, cause: 'unexpected' });
  });

  it('never exposes the raw database message to the user', () => {
    const result = classifyPlansDatabaseError({ code: '55000', message: 'Plans and measurements are disabled' });
    expect(result.message).not.toMatch(/disabled/i);
  });
});
