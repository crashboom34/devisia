import { describe, expect, it } from 'vitest';
import {
  QUALIFICATION_APP_REDIRECT,
  assertQualificationTarget,
  buildOtpRequest,
  normalizeOwnerEmail,
} from '../scripts/plans/send_qualification_magic_link.mjs';

const isolat = 'vibvekzkhadsiabfvhkp';

describe('qualification magic link target guard', () => {
  it('accepts only the allowed qualification project', () => {
    expect(assertQualificationTarget(`https://${isolat}.supabase.co`, isolat)).toBe(isolat);
  });

  it('refuses the production project even when it is declared as allowed', () => {
    expect(() =>
      assertQualificationTarget('https://fwuwzoxanrmsobwfnbxe.supabase.co', 'fwuwzoxanrmsobwfnbxe')
    ).toThrow(/production/i);
  });

  it('refuses a project that differs from the allowed reference', () => {
    expect(() => assertQualificationTarget('https://other.supabase.co', isolat)).toThrow(/autoris/i);
    expect(() => assertQualificationTarget(`https://${isolat}.supabase.co`, '')).toThrow(/autoris/i);
  });

  it('refuses non HTTPS or non Supabase hosts', () => {
    expect(() => assertQualificationTarget(`http://${isolat}.supabase.co`, isolat)).toThrow();
    expect(() => assertQualificationTarget(`https://${isolat}.example.com`, isolat)).toThrow();
  });
});

describe('qualification magic link request', () => {
  it('normalizes and validates the owner address', () => {
    expect(normalizeOwnerEmail('  Owner@Example.COM ')).toBe('owner@example.com');
    expect(() => normalizeOwnerEmail('not-an-email')).toThrow();
  });

  it('redirects only to the loopback qualification frontend', () => {
    const request = buildOtpRequest('owner@example.com', { createUser: false });
    expect(QUALIFICATION_APP_REDIRECT).toBe('http://127.0.0.1:3136/dashboard');
    expect(request.options.emailRedirectTo).toBe(QUALIFICATION_APP_REDIRECT);
    expect(request.options.shouldCreateUser).toBe(false);
    expect(request).not.toHaveProperty('password');
  });

  it('creates the account only on explicit request', () => {
    expect(buildOtpRequest('owner@example.com', { createUser: true }).options.shouldCreateUser).toBe(true);
  });
});
