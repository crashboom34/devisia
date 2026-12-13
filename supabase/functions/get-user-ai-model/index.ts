import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import {
  createGetUserAiModelHandler,
  type ScopedSupabaseClient,
} from "./handler.ts";

const handler = createGetUserAiModelHandler((authorization) => {
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anonKey) throw new Error("Missing Supabase configuration");

  return createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  }) as unknown as ScopedSupabaseClient;
});

Deno.serve(handler);
