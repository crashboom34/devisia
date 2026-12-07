import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import { inspectPlanFile } from "../_shared/plan-file-validation.ts";
import { scanQuarantinedPlan } from "../_shared/plan-malware-scan.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: cors });
  }
  try {
    assertIsolatedTarget();
    if (Deno.env.get("PLAN_SCAN_QUEUE_ENABLED") === "true") {
      return json({ error: "Asynchronous validation required" }, 409);
    }
    const authorization = request.headers.get("authorization") || "";
    const token = authorization.match(/^Bearer\s+([^\s]+)$/i)?.[1];
    if (!token) return json({ error: "Authentication required" }, 401);
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) {
      return json({ error: "Service unavailable" }, 503);
    }
    const scoped = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false },
    });
    const { data: identity, error: identityError } = await scoped.auth.getUser(
      token,
    );
    if (identityError || !identity.user) {
      return json({ error: "Invalid session" }, 401);
    }
    const body = await request.json().catch(() => null) as {
      projectId?: string;
      versionId?: string;
    } | null;
    if (!isUuid(body?.projectId) || !isUuid(body.versionId)) {
      return json({ error: "Invalid request" }, 400);
    }
    const { data: capability, error: capabilityError } = await scoped.rpc(
      "get_plan_measurement_capability",
      { p_project_id: body.projectId },
    );
    if (capabilityError || !capability?.enabled) {
      return json({ error: "Feature disabled" }, 403);
    }
    const { data: version, error: versionError } = await scoped.from(
      "plan_document_versions",
    )
      .select(
        "id,project_id,storage_path,file_size_bytes,validation_status,created_by,plan_documents!inner(media_type)",
      )
      .eq("id", body.versionId).eq("project_id", body.projectId)
      .eq("created_by", identity.user.id).single();
    if (versionError || !version) {
      return json({ error: "Version access denied" }, 403);
    }
    if (version.validation_status !== "quarantined") {
      const purge = version.validation_status === "rejected"
        ? await admin.storage.from("project-plans").remove([
          version.storage_path,
        ])
        : null;
      const receipt = version.validation_status === "rejected"
        ? await admin.rpc("finish_plan_storage_purge_for_version", {
          p_version_id: version.id,
          p_purged: !purge?.error,
          p_error_code: purge?.error ? "STORAGE_DELETE_FAILED" : null,
        })
        : null;
      return json({
        version: publicVersion(version),
        purgePending: version.validation_status === "rejected" &&
          Boolean(purge?.error || receipt?.error || receipt?.data !== true),
      });
    }
    const { data: blob, error: downloadError } = await admin.storage.from(
      "project-plans",
    ).download(version.storage_path);
    if (downloadError || !blob) {
      return json({ error: "Quarantined file unavailable" }, 422);
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const sizeValid = bytes.byteLength === Number(version.file_size_bytes) &&
      bytes.byteLength > 0 && bytes.byteLength <= Number(capability.maxFileBytes);
    const verdict = sizeValid ? await scanQuarantinedPlan(bytes) : null;
    if (verdict === "error" || verdict === "timeout") {
      return json({
        reasonCode: verdict === "timeout" ? "SCAN_TIMEOUT" : "SCAN_UNAVAILABLE",
        error: "Le contrôle antivirus doit aboutir avant l’ouverture du document.",
      }, 503);
    }
    const mediaType = (Array.isArray(version.plan_documents)
      ? version.plan_documents[0]
      : version.plan_documents)?.media_type;
    const inspected = verdict === "clean" ? await inspectPlanFile(
      bytes,
      mediaType,
      Number(capability.maxPages),
      Number(capability.maxFileBytes),
    ) : {
      valid: false, pageCount: null, width: null, height: null,
      reasonCode: verdict === "infected" ? "SCAN_INFECTED" : "INVALID_STRUCTURE",
    };
    const sha = inspected.valid ? await sha256(bytes) : null;
    const { data: finalized, error: finalizeError } = await admin.rpc(
      "finalize_plan_document_version",
      {
        p_version_id: version.id,
        p_actor_user_id: identity.user.id,
        p_sha256_hex: sha,
        p_page_count: inspected.pageCount,
        p_valid: inspected.valid,
        p_reason: inspected.reasonCode,
      },
    );
    if (finalizeError || !finalized) {
      return json({ error: "Validation receipt rejected" }, 422);
    }
    const purge = inspected.valid
      ? null
      : await admin.storage.from("project-plans").remove([
        version.storage_path,
      ]);
    const receipt = inspected.valid
      ? null
      : await admin.rpc("finish_plan_storage_purge_for_version", {
        p_version_id: version.id,
        p_purged: !purge?.error,
        p_error_code: purge?.error ? "STORAGE_DELETE_FAILED" : null,
      });
    return json({
      validated: inspected.valid,
      reasonCode: inspected.reasonCode,
      width: inspected.width,
      height: inspected.height,
      version: publicVersion(
        Array.isArray(finalized) ? finalized[0] : finalized,
      ),
      purgePending: !inspected.valid &&
        Boolean(purge?.error || receipt?.error || receipt?.data !== true),
    });
  } catch (error) {
    console.error(
      "validate-plan-upload",
      error instanceof Error ? error.name : "unknown",
    );
    return json({ error: "Upload validation failed" }, 500);
  }
});

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      .test(value);
}

function assertIsolatedTarget(): void {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const host = url ? new URL(url).hostname : "";
  const ref = host.endsWith(".supabase.co")
    ? host.slice(0, -".supabase.co".length)
    : host;
  const allowedRef = Deno.env.get("PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF");
  if (
    Deno.env.get("PLAN_MEASUREMENTS_BACKEND_ENABLED") !== "true" ||
    !allowedRef || ref !== allowedRef || ref === "fwuwzoxanrmsobwfnbxe"
  ) {
    throw new Error("Qualification target refused");
  }
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const stable = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", stable));
  return [...hash].map((value) => value.toString(16).padStart(2, "0")).join("");
}

function publicVersion(version: Record<string, unknown>) {
  return {
    id: version.id,
    validationStatus: version.validation_status,
    pageCount: version.page_count ?? null,
  };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}
