import type { PlansBackendEnv } from '../lib/plans-metres/server-auth';

const plansPath = /^\/api\/projects\/([^/]+)\/plans$/;

// Run after the qualification gate. Other paths and methods keep Next.js routing.
export async function routePlans(request: Request, env: PlansBackendEnv): Promise<Response | null> {
  if (request.method !== 'GET' && request.method !== 'POST') return null;
  const match = plansPath.exec(new URL(request.url).pathname);
  if (!match) return null;
  let projectId: string;
  try {
    projectId = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  const { readProjectPlans, writeProjectPlans } = await import('../lib/plans-metres/server-handler');
  return request.method === 'GET'
    ? readProjectPlans(request, projectId, env)
    : writeProjectPlans(request, projectId, env);
}
