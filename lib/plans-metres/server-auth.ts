// The Plans API uses PostgREST, Edge Functions and Auth only. It loads their small clients instead of
// supabase-js (about 260 KB with Auth, Realtime and Storage), whose evaluation on each new Workers
// isolate exceeded the Workers Free CPU budget (docs/operations/DEVIZIA_CLOUDFLARE_FREE.md § 5).
import type { PostgrestClient } from '@supabase/postgrest-js';
import type { FunctionsClient } from '@supabase/functions-js';
import { plansTargetAllowed } from '../../supabase/functions/_shared/plans-target';

export interface PlansBackendEnv {
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_ANON_KEY?: string;
  PLAN_MEASUREMENTS_BACKEND_ENABLED?: string;
  PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF?: string;
  PLAN_MEASUREMENTS_PRODUCTION_RELEASE?: string;
  PLAN_SCAN_QUEUE_ENABLED?: string;
}

// Access properties explicitly so Next.js can inline the public build variables.
export function plansProcessEnv(): PlansBackendEnv {
  return {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    PLAN_MEASUREMENTS_BACKEND_ENABLED: process.env.PLAN_MEASUREMENTS_BACKEND_ENABLED,
    PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: process.env.PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF,
    PLAN_MEASUREMENTS_PRODUCTION_RELEASE: process.env.PLAN_MEASUREMENTS_PRODUCTION_RELEASE,
    PLAN_SCAN_QUEUE_ENABLED: process.env.PLAN_SCAN_QUEUE_ENABLED,
  };
}

export const plansPrivateHeaders = { 'Cache-Control': 'private, no-store' };

export interface PlansRequestClient {
  from: PostgrestClient['from'];
  rpc: PostgrestClient['rpc'];
  functions: Pick<FunctionsClient, 'invoke'>;
}

export interface PlansRequestUser {
  id: string;
  email?: string;
}

export class PlansApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'PlansApiError';
  }
}

async function authenticatePlansRequest(request: Request, env: PlansBackendEnv) {
  const authorization = request.headers.get('authorization') || '';
  const token = authorization.match(/^Bearer\s+([^\s]+)$/i)?.[1];
  if (!token) throw new PlansApiError(401, 'Authentification requise.');
  const { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey } = env;
  if (!url || !anonKey) throw new PlansApiError(503, 'Service documentaire indisponible.');
  assertPlansBackendTarget(url, env);
  const base = url.replace(/\/+$/, '');
  const headers = { apikey: anonKey, Authorization: `Bearer ${token}` };
  const user = await getAuthenticatedUser(base, headers);
  return { base, headers, user };
}

export async function createPlansRequestClient(request: Request, env = plansProcessEnv()): Promise<{ client: PlansRequestClient; user: PlansRequestUser }> {
  const { base, headers, user } = await authenticatePlansRequest(request, env);
  const { PostgrestClient } = await import('@supabase/postgrest-js');
  const postgrest = new PostgrestClient(`${base}/rest/v1`, { headers });
  let edgeClient: FunctionsClient | undefined;
  const invoke: FunctionsClient['invoke'] = async (functionName, options) => {
    if (!edgeClient) {
      const { FunctionsClient } = await import('@supabase/functions-js');
      edgeClient ??= new FunctionsClient(`${base}/functions/v1`, { headers });
    }
    return edgeClient.invoke(functionName, options);
  };
  return {
    client: { from: postgrest.from.bind(postgrest), rpc: postgrest.rpc.bind(postgrest), functions: { invoke } },
    user,
  };
}

export interface PlansReadResult<T> {
  data: T | null;
  error: { code?: string } | null;
}

type PlansReadRpc = 'get_plan_measurement_capability' | 'get_plan_scan_status';

export async function createPlansReadClient(request: Request, env: PlansBackendEnv) {
  const { base, headers } = await authenticatePlansRequest(request, env);

  async function send<T>(path: string, body?: Record<string, unknown>): Promise<PlansReadResult<T>> {
    try {
      const response = await fetch(base + path, {
        method: body ? 'POST' : 'GET',
        headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
        body: body && JSON.stringify(body),
        redirect: 'error',
        cache: 'no-store',
      });
      const data = await response.json();
      if (!response.ok || response.headers.get('x-relay-error') === 'true') {
        return { data: null, error: { code: typeof data?.code === 'string' ? data.code : undefined } };
      }
      return { data: data as T, error: null };
    } catch {
      return { data: null, error: {} };
    }
  }

  return {
    get: <T>(resource: 'projects' | 'plan_document_versions', params: URLSearchParams) => send<T>(`/rest/v1/${resource}?${params}`),
    rpc: <T>(name: PlansReadRpc, args: Record<string, unknown>) =>
      send<T>(`/rest/v1/rpc/${name}`, args),
    signPreviews: (projectId: string, versionIds: string[]) =>
      send<{ previews?: { versionId: string; signedUrl: string }[] }>('/functions/v1/manage-plan-storage', {
        action: 'createPreviewUrls', projectId, versionIds,
      }),
  };
}

// Same check as supabase-js auth.getUser(jwt): GoTrue validates the token server-side.
async function getAuthenticatedUser(base: string, headers: Record<string, string>): Promise<PlansRequestUser> {
  let response: Response;
  try {
    response = await fetch(`${base}/auth/v1/user`, { headers });
  } catch {
    throw new PlansApiError(401, 'Session invalide.');
  }
  const user = response.ok ? await response.json().catch(() => null) as PlansRequestUser | null : null;
  if (!user || typeof user.id !== 'string' || !user.id) throw new PlansApiError(401, 'Session invalide.');
  return user;
}

export function assertPlansBackendTarget(url: string, env: PlansBackendEnv = plansProcessEnv()): void {
  if (env.PLAN_MEASUREMENTS_BACKEND_ENABLED !== 'true') throw new PlansApiError(503, 'Module de qualification désactivé.');
  const host = new URL(url).hostname;
  const projectRef = host.endsWith('.supabase.co') ? host.slice(0, -'.supabase.co'.length) : host;
  const targetSettings: Record<string, string | undefined> = {
    PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: env.PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF,
    PLAN_MEASUREMENTS_PRODUCTION_RELEASE: env.PLAN_MEASUREMENTS_PRODUCTION_RELEASE,
  };
  if (!plansTargetAllowed(projectRef, (key) => targetSettings[key])) {
    throw new PlansApiError(503, 'Cible de qualification refusée.');
  }
}

export function plansApiError(error: unknown): Response {
  if (error instanceof PlansApiError) return Response.json({ error: error.message }, { status: error.status, headers: plansPrivateHeaders });
  console.error('Plans API failure', error instanceof Error ? error.name : 'unknown');
  return Response.json({ error: 'Opération impossible.' }, { status: 500, headers: plansPrivateHeaders });
}
