import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { analyzePlanPage } from './handler.ts';

Deno.serve(analyzePlanPage);
