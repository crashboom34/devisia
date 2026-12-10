// Access gate for the private Cloudflare qualification Worker only (never the production Worker).
// Cloudflare Access would need a payment method on the Zero Trust Free plan, so the gate lives here:
// HTTP Basic once, then a signed HttpOnly cookie, so the app's own `Authorization: Bearer` calls
// keep working. Static assets are served without the Worker and are not gated: they hold only
// build output and synthetic files, never data.

export interface QualificationGateEnv {
  QUALIFICATION_GATE_PASSWORD_SHA256?: string;
  QUALIFICATION_GATE_COOKIE_KEY?: string;
}

export const GATE_USER = 'qualification';
export const GATE_COOKIE = '__Host-devisia-qualification';
export const GATE_TTL_SECONDS = 12 * 60 * 60;

export type GateDecision = { allow: true; setCookie?: string } | { allow: false; response: Response };

const encoder = new TextEncoder();
const HEX_64 = /^[0-9a-f]{64}$/;

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
}

function base64Url(buffer: ArrayBuffer): string {
  const binary = Array.from(new Uint8Array(buffer), byte => String.fromCharCode(byte)).join('');
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function sameString(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

async function sign(key: string, payload: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return base64Url(await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(payload)));
}

function readCookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return value.join('=');
  }
  return undefined;
}

function deny(status: 401 | 503, message: string): GateDecision {
  const headers: Record<string, string> = {
    'Cache-Control': 'no-store',
    'Content-Type': 'text/plain; charset=utf-8',
    'X-Robots-Tag': 'noindex, nofollow',
  };
  if (status === 401) headers['WWW-Authenticate'] = 'Basic realm="Devisia qualification", charset="UTF-8"';
  return { allow: false, response: new Response(message, { status, headers }) };
}

export async function checkQualificationGate(request: Request, env: QualificationGateEnv, nowSeconds = Math.floor(Date.now() / 1000)): Promise<GateDecision> {
  const passwordHash = env.QUALIFICATION_GATE_PASSWORD_SHA256?.trim().toLowerCase() || '';
  const cookieKey = env.QUALIFICATION_GATE_COOKIE_KEY || '';
  // Fail closed: a missing or weak secret never opens the environment.
  if (!HEX_64.test(passwordHash) || cookieKey.length < 32) return deny(503, 'Environnement de qualification non configuré.');

  const cookie = readCookie(request, GATE_COOKIE);
  if (cookie) {
    const [expiry, signature] = cookie.split('.');
    const expiresAt = Number(expiry);
    if (Number.isSafeInteger(expiresAt) && expiresAt > nowSeconds && signature && sameString(signature, await sign(cookieKey, expiry))) {
      return { allow: true };
    }
  }

  const basic = (request.headers.get('authorization') || '').match(/^Basic\s+([A-Za-z0-9+/=]+)$/i)?.[1];
  if (basic) {
    let decoded = '';
    try { decoded = new TextDecoder().decode(Uint8Array.from(atob(basic), character => character.charCodeAt(0))); } catch { decoded = ''; }
    const separator = decoded.indexOf(':');
    const user = separator >= 0 ? decoded.slice(0, separator) : '';
    const password = separator >= 0 ? decoded.slice(separator + 1) : '';
    const digest = toHex(await crypto.subtle.digest('SHA-256', encoder.encode(password)));
    if (sameString(user, GATE_USER) && sameString(digest, passwordHash)) {
      const expiresAt = String(nowSeconds + GATE_TTL_SECONDS);
      return {
        allow: true,
        setCookie: `${GATE_COOKIE}=${expiresAt}.${await sign(cookieKey, expiresAt)}; Max-Age=${GATE_TTL_SECONDS}; Path=/; Secure; HttpOnly; SameSite=Lax`,
      };
    }
  }
  return deny(401, 'Accès réservé à la qualification Devisia.');
}

export function withGateHeaders(response: Response, setCookie?: string): Response {
  const gated = new Response(response.body, response);
  gated.headers.set('X-Robots-Tag', 'noindex, nofollow');
  if (setCookie) gated.headers.append('Set-Cookie', setCookie);
  return gated;
}
