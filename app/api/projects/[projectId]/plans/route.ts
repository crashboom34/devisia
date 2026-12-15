import { plansProcessEnv } from '@/lib/plans-metres/server-auth';
import { readProjectPlans, writeProjectPlans } from '@/lib/plans-metres/server-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface Context { params: Promise<{ projectId: string }> }

export async function GET(request: Request, context: Context): Promise<Response> {
  const { projectId } = await context.params;
  return readProjectPlans(request, projectId, plansProcessEnv());
}

export async function POST(request: Request, context: Context): Promise<Response> {
  const { projectId } = await context.params;
  return writeProjectPlans(request, projectId, plansProcessEnv());
}
