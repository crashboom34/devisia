import assert from 'node:assert/strict';
import { admitPlanDocumentPilot } from '../_shared/plan-document-pilot.ts';

const id = '00000000-0000-4000-8000-000000000001';
const values: Record<string, string> = {
  DEVIZIA_PLAN_DOCUMENT_PILOT_ENABLED: 'true',
  DEVIZIA_PLAN_DOCUMENT_PILOT_ORGANIZATION_ID: id,
  DEVIZIA_PLAN_DOCUMENT_PILOT_EXPIRES_AT: '2027-01-01T00:00:00Z',
  DEVIZIA_PLAN_DOCUMENT_PILOT_USAGES: 'plan_page_review,plan_analysis',
  DEVIZIA_PLAN_DOCUMENT_PILOT_MODELS: 'gpt-6.1-terra,gpt-6.2-sol',
  DEVIZIA_PLAN_DOCUMENT_PILOT_ROUTING_MODES: 'automatic,performance',
  DEVIZIA_PLAN_DOCUMENT_PILOT_REASONING_EFFORTS: 'low,medium',
  DEVIZIA_PLAN_DOCUMENT_PILOT_MAX_OUTPUT_TOKENS: '2400',
  DEVIZIA_PLAN_DOCUMENT_PILOT_MAX_PAGES_PER_MONTH: '12',
};
const route = (tier = 'pro', model = 'gpt-6.2-sol') => ({
  tier, tierId: id, taskType: 'plan_analysis', complexity: 1,
  reasoningEffort: 'low', maxOutputTokens: 1600,
  models: [{ model_id: model }], policyId: id,
  routingMode: 'automatic', maxCostUsdMicros: 40000,
  requiredCapabilities: ['structured_outputs'],
} as const);
const env = (changes: Record<string, string | undefined> = {}) =>
  (key: string) => ({ ...values, ...changes })[key];
const admit = (changes = {}, routeValue: any = route(), inputChanges = {}) =>
  admitPlanDocumentPilot({ organizationId: id, usage: 'plan_analysis', route: routeValue,
    pageLimit: 12, now: new Date('2026-12-17T00:00:00Z'), ...inputChanges }, env(changes));

Deno.test('pilot admits only explicit, current, bounded owner scope', () => {
  assert.deepEqual(admit(), { pageLimit: 12 });
  for (const changes of [
    { DEVIZIA_PLAN_DOCUMENT_PILOT_ENABLED: 'false' },
    { DEVIZIA_AI_EMERGENCY_STOP: 'true' },
    { DEVIZIA_PLAN_DOCUMENT_PILOT_ORGANIZATION_ID: crypto.randomUUID() },
    { DEVIZIA_PLAN_DOCUMENT_PILOT_EXPIRES_AT: '2026-12-16T23:59:59Z' },
    { DEVIZIA_PLAN_DOCUMENT_PILOT_USAGES: 'plan_page_review' },
    { DEVIZIA_PLAN_DOCUMENT_PILOT_MODELS: 'gpt-6.1-terra' },
    { DEVIZIA_PLAN_DOCUMENT_PILOT_ROUTING_MODES: 'performance' },
    { DEVIZIA_PLAN_DOCUMENT_PILOT_REASONING_EFFORTS: 'medium' },
    { DEVIZIA_PLAN_DOCUMENT_PILOT_MAX_OUTPUT_TOKENS: '1200' },
    { DEVIZIA_PLAN_DOCUMENT_PILOT_MAX_PAGES_PER_MONTH: '11' },
  ]) assert.throws(() => admit(changes));
});

Deno.test('pilot enforces commercial model boundaries and refuses malformed configuration', () => {
  assert.deepEqual(admit({}, route('business', 'gpt-6.1-terra')), { pageLimit: 12 });
  for (const candidate of [route('pro', 'gpt-6.1-terra'), route('business', 'gpt-6-luna'), route('starter', 'gpt-6.1-terra')]) {
    assert.throws(() => admit({}, candidate));
  }
  assert.throws(() => admit({ DEVIZIA_PLAN_DOCUMENT_PILOT_MAX_PAGES_PER_MONTH: '12.5' }));
  assert.throws(() => admit({}, route(), { pageLimit: 0 }));
});
