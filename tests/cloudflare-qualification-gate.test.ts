import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { checkQualificationGate, GATE_COOKIE, GATE_TTL_SECONDS } from '@/cloudflare/qualification-gate';

const password = 'synthetic-gate-password-for-tests-only';
const env = {
  QUALIFICATION_GATE_PASSWORD_SHA256: createHash('sha256').update(password).digest('hex'),
  QUALIFICATION_GATE_COOKIE_KEY: 'synthetic-cookie-key-0123456789abcdef',
};
const now = 1_800_000_000;
const basic = (user: string, secret: string) => `Basic ${Buffer.from(`${user}:${secret}`).toString('base64')}`;
const request = (headers: Record<string, string> = {}) => new Request('https://devisia-qualification.example.workers.dev/dashboard', { headers });

describe('garde de la qualification Cloudflare', () => {
  it('refuse sans identifiants et demande une authentification Basic', async () => {
    const decision = await checkQualificationGate(request(), env, now);
    expect(decision.allow).toBe(false);
    if (decision.allow) return;
    expect(decision.response.status).toBe(401);
    expect(decision.response.headers.get('www-authenticate')).toContain('Basic');
    expect(decision.response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
  });

  it('reste fermé si les secrets sont absents ou faibles', async () => {
    for (const broken of [{}, { ...env, QUALIFICATION_GATE_COOKIE_KEY: 'court' }, { ...env, QUALIFICATION_GATE_PASSWORD_SHA256: 'abc' }]) {
      const decision = await checkQualificationGate(request({ authorization: basic('qualification', password) }), broken, now);
      expect(decision.allow ? 200 : decision.response.status).toBe(503);
    }
  });

  it('refuse un mauvais mot de passe, un autre utilisateur et un jeton Bearer seul', async () => {
    for (const authorization of [basic('qualification', 'faux'), basic('admin', password), 'Bearer synthetic.jwt.token', 'Basic !!!']) {
      const decision = await checkQualificationGate(request({ authorization }), env, now);
      expect(decision.allow ? 200 : decision.response.status).toBe(401);
    }
  });

  it('ouvre avec Basic puis avec le cookie signé, y compris pour un appel Bearer de l’application', async () => {
    const first = await checkQualificationGate(request({ authorization: basic('qualification', password) }), env, now);
    expect(first.allow).toBe(true);
    if (!first.allow || !first.setCookie) throw new Error('cookie attendu');
    expect(first.setCookie).toMatch(new RegExp(`^${GATE_COOKIE}=\\d+\\.[A-Za-z0-9_-]+; Max-Age=${GATE_TTL_SECONDS}; Path=/; Secure; HttpOnly; SameSite=Lax$`));
    const cookie = first.setCookie.split(';')[0];
    const next = await checkQualificationGate(request({ cookie, authorization: 'Bearer synthetic.jwt.token' }), env, now + 60);
    expect(next).toEqual({ allow: true });
  });

  it('refuse un cookie expiré ou falsifié', async () => {
    const first = await checkQualificationGate(request({ authorization: basic('qualification', password) }), env, now);
    if (!first.allow || !first.setCookie) throw new Error('cookie attendu');
    const cookie = first.setCookie.split(';')[0];
    const [name, value] = cookie.split('=');
    const [expiry, signature] = value.split('.');
    const forged = `${name}=${Number(expiry) + 999_999}.${signature}`;
    for (const [candidate, at] of [[cookie, now + GATE_TTL_SECONDS + 1], [forged, now + 60]] as const) {
      const decision = await checkQualificationGate(request({ cookie: candidate }), env, at);
      expect(decision.allow ? 200 : decision.response.status).toBe(401);
    }
  });
});
