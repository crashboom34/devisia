import openNextWorker from '../.open-next/worker.js';
import { html, commercialHtml, navigation, client } from '../.open-next/devisia.mjs';
import { documentShell } from './project-shell.ts';
import { staticNavigation } from './static-navigation.ts';
import { routePlans } from './plans-router.ts';

export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from '../.open-next/worker.js';

const appWorker = {
  async fetch(request, env, ctx) {
    const shell = documentShell(request, html, commercialHtml);
    if (shell) return shell;
    const flight = staticNavigation(request, navigation);
    if (flight) return flight;
    const plans = await routePlans(request, {
      ...client,
      PLAN_MEASUREMENTS_BACKEND_ENABLED: env.PLAN_MEASUREMENTS_BACKEND_ENABLED,
      PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: env.PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF,
      PLAN_MEASUREMENTS_PRODUCTION_RELEASE: env.PLAN_MEASUREMENTS_PRODUCTION_RELEASE,
      PLAN_SCAN_QUEUE_ENABLED: env.PLAN_SCAN_QUEUE_ENABLED,
    });
    if (plans) {
      plans.headers.set('X-Devisia-Route', 'plans');
      return plans;
    }
    return openNextWorker.fetch(request, env, ctx);
  },
};

export default appWorker;
