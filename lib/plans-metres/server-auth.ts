import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

export class PlansApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'PlansApiError';
  }
}

export async function createPlansRequestClient(request: Request): Promise<{ client: SupabaseClient; user: User }> {
  const authorization = request.headers.get('authorization') || '';
  const token = authorization.match(/^Bearer\s+([^\s]+)$/i)?.[1];
  if (!token) throw new PlansApiError(401, 'Authentification requise.');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new PlansApiError(503, 'Service documentaire indisponible.');
  assertPlansBackendTarget(url);
  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new PlansApiError(401, 'Session invalide.');
  return { client, user: data.user };
}

function assertPlansBackendTarget(url: string): void {
  if (process.env.PLAN_MEASUREMENTS_BACKEND_ENABLED !== 'true') throw new PlansApiError(503, 'Module de qualification désactivé.');
  const host = new URL(url).hostname;
  const projectRef = host.endsWith('.supabase.co') ? host.slice(0, -'.supabase.co'.length) : host;
  const allowedRef = process.env.PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF;
  if (!allowedRef || projectRef !== allowedRef || projectRef === 'fwuwzoxanrmsobwfnbxe') {
    throw new PlansApiError(503, 'Cible de qualification refusée.');
  }
}

export function plansApiError(error: unknown): Response {
  if (error instanceof PlansApiError) return Response.json({ error: error.message }, { status: error.status });
  if (error instanceof Error && ['Commande invalide.', 'Commande inconnue.'].includes(error.message)) return Response.json({ error: error.message }, { status: 400 });
  if (error instanceof Error && /invalide|refus|requis|dupliqu/i.test(error.message)) return Response.json({ error: error.message }, { status: 422 });
  console.error('Plans API failure', error instanceof Error ? error.message : 'unknown');
  return Response.json({ error: 'Opération impossible.' }, { status: 500 });
}
