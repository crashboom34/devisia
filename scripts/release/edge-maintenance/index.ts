// Publish under an existing AI function slug only during an authorized cutover.
// The response is intentionally unconditional: no token, provider secret or
// database connection is required to keep every invocation path closed.
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, idempotency-key, x-client-info",
  "Cache-Control": "no-store",
  "Retry-After": "300",
};

Deno.serve(() =>
  Response.json(
    {
      code: "ai_maintenance",
      error: "Le service IA est temporairement suspendu.",
    },
    { status: 503, headers },
  )
);
