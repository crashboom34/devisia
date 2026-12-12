// The Plans API uses PostgREST, Edge Functions and Auth only. It loads their small clients instead of
// supabase-js (about 260 KB with Auth, Realtime and Storage), whose evaluation on each new Workers
// isolate exceeded the Workers Free CPU budget (docs/operations/DEVIZIA_CLOUDFLARE_FREE.md § 5).
import { PostgrestClient } from '@supabase/postgrest-js';
import { FunctionsClient } from '@supabase/functions-js';
import { plansTargetAllowed } from '@/supabase/functions/_shared/plans-target';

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

export async function createPlansRequestClient(request: Request): Promise<{ client: PlansRequestClient; user: PlansRequestUser }> {
  const authorization = request.headers.get('authorization') || '';
  const token = authorization.match(/^Bearer\s+([^\s]+)$/i)?.[1];
  if (!token) throw new PlansApiError(401, 'Authentification requise.');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new PlansApiError(503, 'Service documentaire indisponible.');
  assertPlansBackendTarget(url);
  const base = url.replace(/\/+$/, '');
  const headers = { apikey: anonKey, Authorization: `Bearer ${token}` };
  const user = await getAuthenticatedUser(base, headers);
  const postgrest = new PostgrestClient(`${base}/rest/v1`, { headers });
  const functions = new FunctionsClient(`${base}/functions/v1`, { headers });
  return {
    client: { from: postgrest.from.bind(postgrest), rpc: postgrest.rpc.bind(postgrest), functions },
    user,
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

export function assertPlansBackendTarget(url: string): void {
  if (process.env.PLAN_MEASUREMENTS_BACKEND_ENABLED !== 'true') throw new PlansApiError(503, 'Module de qualification désactivé.');
  const host = new URL(url).hostname;
  const projectRef = host.endsWith('.supabase.co') ? host.slice(0, -'.supabase.co'.length) : host;
  if (!plansTargetAllowed(projectRef, (key) => process.env[key])) {
    throw new PlansApiError(503, 'Cible de qualification refusée.');
  }
}

export function plansApiError(error: unknown): Response {
  if (error instanceof PlansApiError) return Response.json({ error: error.message }, { status: error.status });
  console.error('Plans API failure', error instanceof Error ? error.name : 'unknown');
  return Response.json({ error: 'Opération impossible.' }, { status: 500 });
}
