import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertPlansBackendTarget } from '@/lib/plans-metres/server-auth';

const production = 'https://fwuwzoxanrmsobwfnbxe.supabase.co';
const isolat = 'https://vibvekzkhadsiabfvhkp.supabase.co';

afterEach(() => vi.unstubAllEnvs());

function stub(values: Record<string, string>) {
  vi.stubEnv('PLAN_MEASUREMENTS_BACKEND_ENABLED', 'true');
  vi.stubEnv('PLAN_MEASUREMENTS_PRODUCTION_RELEASE', '');
  for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
}

describe('Plans backend target guard', () => {
  it('allows the declared isolated project', () => {
    stub({ PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: 'vibvekzkhadsiabfvhkp' });
    expect(() => assertPlansBackendTarget(isolat)).not.toThrow();
  });

  it('keeps production refused when it is only declared as allowed', () => {
    stub({ PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: 'fwuwzoxanrmsobwfnbxe' });
    expect(() => assertPlansBackendTarget(production)).toThrow(/refusée/);
  });

  it('allows production only with the exact release confirmation', () => {
    stub({
      PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: 'fwuwzoxanrmsobwfnbxe',
      PLAN_MEASUREMENTS_PRODUCTION_RELEASE: 'fwuwzoxanrmsobwfnbxe',
    });
    expect(() => assertPlansBackendTarget(production)).not.toThrow();
    vi.stubEnv('PLAN_MEASUREMENTS_PRODUCTION_RELEASE', 'true');
    expect(() => assertPlansBackendTarget(production)).toThrow(/refusée/);
  });

  it('stays closed when the backend switch is off', () => {
    stub({
      PLAN_MEASUREMENTS_BACKEND_ENABLED: 'false',
      PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: 'vibvekzkhadsiabfvhkp',
    });
    expect(() => assertPlansBackendTarget(isolat)).toThrow(/désactivé/);
  });
});
