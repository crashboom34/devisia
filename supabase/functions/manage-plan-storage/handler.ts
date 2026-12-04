import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const BUCKET = "project-plans";
const PREVIEW_TTL_SECONDS = 600;
// Supabase signed-upload tokens have a fixed two-hour validity. They cannot be
// revoked after issuance; uploads remain private and rejected/stale quarantine
// objects must be purged after expiry by the controlled delete/reconciliation path.
const UPLOAD_TTL_SECONDS = 7200;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
};

export async function handlePlanStorage(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: cors });
  }
  try {
    assertIsolatedTarget();
    const token = (request.headers.get("authorization") || "").match(
      /^Bearer\s+([^\s]+)$/i,
    )?.[1];
    if (!token) return json({ error: "Authentication required" }, 401);
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !service) {
      return json({ error: "Service unavailable" }, 503);
    }

    const scoped = createClient(url, anon, {
      auth: { persistSession: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const admin = createClient(url, service, {
      auth: { persistSession: false },
    });
    const identity = await scoped.auth.getUser(token);
    if (identity.error || !identity.data.user) {
      return json({ error: "Invalid session" }, 401);
    }
    const body = await request.json().catch(() => null) as
      | Record<string, unknown>
      | null;
    if (!body || !isUuid(body.projectId) || typeof body.action !== "string") {
      return json({ error: "Invalid request" }, 400);
    }
    const capability = await scoped.rpc("get_plan_measurement_capability", {
      p_project_id: body.projectId,
    });
    if (capability.error || !capability.data?.enabled) {
      return json({ error: "Feature disabled" }, 403);
    }

    if (body.action === "createUploadUrl") {
      if (!isUuid(body.versionId)) {
        return json({ error: "Invalid request" }, 400);
      }
      const version = await scoped.from("plan_document_versions")
        .select("id,storage_path,created_by,validation_status,deleted_at")
        .eq("id", body.versionId).eq("project_id", body.projectId)
        .eq("created_by", identity.data.user.id).eq(
          "validation_status",
          "quarantined",
        )
        .is("deleted_at", null).maybeSingle();
      if (version.error || !version.data) {
        return json({ error: "Upload refused" }, 403);
      }
      const signed = await admin.storage.from(BUCKET).createSignedUploadUrl(
        version.data.storage_path,
        { upsert: false },
      );
      if (signed.error || !signed.data) {
        return json({ error: "Upload unavailable" }, 503);
      }
      return json({
        upload: {
          bucket: BUCKET,
          path: version.data.storage_path,
          token: signed.data.token,
          signedUrl: signed.data.signedUrl,
          expiresIn: UPLOAD_TTL_SECONDS,
          upsert: false,
        },
      });
    }

    if (body.action === "createPreviewUrls") {
      if (
        !Array.isArray(body.versionIds) || body.versionIds.length < 1 ||
        body.versionIds.length > 50 || !body.versionIds.every(isUuid) ||
        new Set(body.versionIds).size !== body.versionIds.length
      ) {
        return json({ error: "Invalid request" }, 400);
      }
      const versions = await scoped.from("plan_document_versions")
        .select("id,storage_path").eq("project_id", body.projectId)
        .in("id", body.versionIds).eq("validation_status", "validated")
        .is("deleted_at", null);
      if (versions.error || versions.data.length !== body.versionIds.length) {
        return json({ error: "Preview refused" }, 403);
      }
      const signed = await admin.storage.from(BUCKET).createSignedUrls(
        versions.data.map((version) => version.storage_path),
        PREVIEW_TTL_SECONDS,
      );
      if (signed.error || !signed.data) {
        return json({ error: "Preview unavailable" }, 503);
      }
      const byPath = new Map(
        versions.data.map((version) => [version.storage_path, version.id]),
      );
      return json({
        expiresIn: PREVIEW_TTL_SECONDS,
        previews: signed.data.flatMap((item) => {
          const versionId = item.path ? byPath.get(item.path) : undefined;
          return versionId && item.signedUrl
            ? [{ versionId, signedUrl: item.signedUrl }]
            : [];
        }),
      });
    }

    if (body.action === "deleteDocument") {
      if (!isUuid(body.documentId)) {
        return json({ error: "Invalid request" }, 400);
      }
      const versions = await scoped.from("plan_document_versions")
        .select("id,storage_path").eq("project_id", body.projectId)
        .eq("document_id", body.documentId);
      if (versions.error || versions.data.length < 1) {
        return json({ error: "Delete refused" }, 403);
      }
      const removedDocument = await scoped.rpc("delete_plan_document", {
        p_project_id: body.projectId,
        p_document_id: body.documentId,
      });
      if (removedDocument.error || !removedDocument.data) {
        return json({ error: "Delete refused" }, 403);
      }
      const removedFiles = await admin.storage.from(BUCKET).remove(
        versions.data.map((version) => version.storage_path),
      );
      const receiptUpdates = await Promise.all(versions.data.map((version) =>
        admin.rpc("finish_plan_storage_purge_for_version", {
          p_version_id: version.id,
          p_purged: !removedFiles.error,
          p_error_code: removedFiles.error ? "STORAGE_DELETE_FAILED" : null,
        })
      ));
      if (removedFiles.error) {
        return json({ error: "Purge incomplete", retryable: true }, 503);
      }
      if (receiptUpdates.some((receipt) => receipt.error || receipt.data !== true)) {
        return json({ error: "Purge receipt incomplete", retryable: true }, 503);
      }
      return json({ document: removedDocument.data, purged: true });
    }

    return json({ error: "Invalid request" }, 400);
  } catch (error) {
    console.error(
      "manage-plan-storage",
      error instanceof Error ? error.name : "unknown",
    );
    return json({ error: "Storage service failed" }, 500);
  }
}

function assertIsolatedTarget(): void {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const host = url ? new URL(url).hostname : "";
  const ref = host.endsWith(".supabase.co")
    ? host.slice(0, -".supabase.co".length)
    : host;
  const allowed = Deno.env.get("PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF");
  if (
    Deno.env.get("PLAN_MEASUREMENTS_BACKEND_ENABLED") !== "true" || !allowed ||
    ref !== allowed || ref === "fwuwzoxanrmsobwfnbxe"
  ) {
    throw new Error("Qualification target refused");
  }
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      .test(value);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}
