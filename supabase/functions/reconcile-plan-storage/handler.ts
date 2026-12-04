import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const BUCKET = "project-plans";
const SAFETY_WINDOW_MS = 135 * 60 * 1000;
const MAX_BATCH = 100;

export async function reconcilePlanStorage(request: Request): Promise<Response> {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    assertIsolatedTarget();
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!serviceKey || !await authorizedService(request, serviceKey)) {
      return json({ error: "Service authorization required" }, 401);
    }
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const limit = body.limit === undefined ? 50 : Number(body.limit);
    const dryRun = body.dryRun !== false;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_BATCH) {
      return json({ error: "Invalid reconciliation limit" }, 400);
    }

    const url = Deno.env.get("SUPABASE_URL") || "";
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const cutoff = new Date(Date.now() - SAFETY_WINDOW_MS).toISOString();
    if (dryRun) {
      const candidates = await admin.rpc("count_stale_plan_storage", { p_cutoff: cutoff });
      if (candidates.error) return json({ error: "Reconciliation preview unavailable" }, 503);
      return json({ dryRun: true, cutoff, eligible: Number(candidates.data ?? 0), claimed: 0, purged: 0, retry: 0 });
    }

    const claim = await admin.rpc("claim_stale_plan_storage", { p_cutoff: cutoff, p_limit: limit });
    if (claim.error) return json({ error: "Reconciliation claim refused" }, 503);
    const rows = Array.isArray(claim.data) ? claim.data : [];
    let purged = 0;
    let retry = 0;
    for (const row of rows) {
      const removed = await admin.storage.from(BUCKET).remove([row.storage_path]);
      const errorCode = removed.error ? "STORAGE_DELETE_FAILED" : null;
      const finished = await admin.rpc("finish_plan_storage_purge", {
        p_receipt_id: row.receipt_id,
        p_purged: !removed.error,
        p_error_code: errorCode,
      });
      if (finished.error || finished.data !== true) {
        retry += 1;
        continue;
      }
      if (removed.error) retry += 1;
      else purged += 1;
    }
    return json({ dryRun: false, cutoff, eligible: rows.length, claimed: rows.length, purged, retry });
  } catch (error) {
    console.error("reconcile-plan-storage", error instanceof Error ? error.name : "unknown");
    return json({ error: "Storage reconciliation failed" }, 500);
  }
}

async function authorizedService(request: Request, serviceKey: string): Promise<boolean> {
  const token = (request.headers.get("authorization") || "").match(/^Bearer\s+([^\s]+)$/i)?.[1] || "";
  const encode = (value: string) => new TextEncoder().encode(value);
  const [presented, expected] = await Promise.all([
    crypto.subtle.digest("SHA-256", encode(token)),
    crypto.subtle.digest("SHA-256", encode(serviceKey)),
  ]);
  const left = new Uint8Array(presented), right = new Uint8Array(expected);
  let different = left.length ^ right.length;
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) different |= left[index] ^ right[index];
  return token.length > 0 && different === 0;
}

function assertIsolatedTarget(): void {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const host = url ? new URL(url).hostname : "";
  const ref = host.endsWith(".supabase.co") ? host.slice(0, -".supabase.co".length) : host;
  const allowed = Deno.env.get("PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF");
  if (Deno.env.get("PLAN_MEASUREMENTS_BACKEND_ENABLED") !== "true" || !allowed || ref !== allowed || ref === "fwuwzoxanrmsobwfnbxe") {
    throw new Error("Qualification target refused");
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
