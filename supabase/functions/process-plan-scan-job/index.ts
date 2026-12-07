import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import {
  createScanBrokerHandler,
  MAX_SCAN_BYTES,
  type ScanLease,
  ScanLeaseConflict,
} from "./handler.ts";

const bucket = "project-plans";
const serviceUrl = Deno.env.get("SUPABASE_URL") || "";
const publicUrl = Deno.env.get("PLAN_SCAN_QUEUE_PUBLIC_URL") || serviceUrl;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const organization = Deno.env.get("PLAN_SCAN_QUEUE_ORGANIZATION_ID") || "";
const allowedRef = Deno.env.get("PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF");

function allowedTarget() {
  if (
    Deno.env.get("PLAN_SCAN_QUEUE_ENABLED") !== "true" ||
    Deno.env.get("PLAN_MEASUREMENTS_BACKEND_ENABLED") !== "true" ||
    !serviceKey ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      organization,
    )
  ) return false;
  const runtime = new URL(serviceUrl);
  const external = new URL(publicUrl);
  const ref = runtime.hostname.replace(/\.supabase\.co$/, "");
  const production = "fwuwzoxanrmsobwfnbxe";
  if (
    !allowedRef || ref !== allowedRef || ref === production ||
    external.username || external.password ||
    external.pathname !== "/" || external.search || external.hash
  ) return false;
  if (runtime.hostname.endsWith(".supabase.co")) {
    return external.origin === runtime.origin && external.protocol === "https:";
  }
  return external.hostname === "127.0.0.1" && external.protocol === "http:";
}

const handle = createScanBrokerHandler(
  Deno.env.get("PLAN_SCAN_QUEUE_TOKEN") || "",
  () => {
    if (!allowedTarget()) throw new Error("Qualification target refused");
    const admin = createClient(serviceUrl, serviceKey, {
      auth: { persistSession: false },
      global: {
        fetch: (input, init) => {
          const deadline = AbortSignal.timeout(15_000);
          const signal = init?.signal
            ? AbortSignal.any([deadline, init.signal])
            : deadline;
          return fetch(input, { ...init, signal, redirect: "error" });
        },
      },
    });
    const storage = admin.storage.from(bucket);
    return {
      async claim() {
        const result = await admin.rpc("claim_plan_scan_job", {
          p_organization_id: organization,
        });
        if (result.error) throw result.error;
        return result.data?.[0] ?? null;
      },
      async lease(jobId, token) {
        const result = await admin.rpc("get_plan_scan_lease", {
          p_job_id: jobId,
          p_lease_token: token,
          p_organization_id: organization,
        });
        if (result.error) throw result.error;
        return result.data?.[0] ?? null;
      },
      async sign(job) {
        const result = await storage.createSignedUrl(job.storage_path, 60);
        if (result.error || !result.data) {
          throw new Error(
            "Storage signing failed",
          );
        }
        const signed = new URL(result.data.signedUrl);
        if (
          signed.origin !== new URL(serviceUrl).origin ||
          !signed.pathname.startsWith("/storage/v1/object/sign/project-plans/")
        ) {
          throw new Error("Unexpected Storage URL");
        }
        return new URL(signed.pathname + signed.search, publicUrl).href;
      },
      async verify(job: ScanLease, sha256, inspect) {
        const result = await storage.download(job.storage_path);
        const stored = result.data;
        if (result.error || !stored) {
          throw new Error(
            "Quarantined object unavailable",
          );
        }
        if (
          stored.size < 1 || stored.size > MAX_SCAN_BYTES ||
          stored.size !== job.file_size_bytes
        ) {
          return { matches: false, pageCount: null };
        }
        const buffer = await stored.arrayBuffer();
        const hash = new Uint8Array(
          await crypto.subtle.digest("SHA-256", buffer),
        );
        const canonical = [...hash].map((value) =>
          value.toString(16).padStart(2, "0")
        ).join("");
        if (canonical !== sha256) return { matches: false, pageCount: null };
        if (!inspect) return { matches: true, pageCount: null };
        const { inspectPlanFile } = await import(
          "../_shared/plan-file-validation.ts"
        );
        if (
          !Number.isInteger(job.max_pages) || job.max_pages < 1 ||
          job.max_pages > 500
        ) {
          throw new Error("Missing file inspection limit");
        }
        const inspected = await inspectPlanFile(
          new Uint8Array(buffer),
          job.media_type,
          job.max_pages,
          MAX_SCAN_BYTES,
        );
        return {
          matches: true,
          pageCount: inspected.valid ? inspected.pageCount : null,
        };
      },
      async finish(job, receipt) {
        const result = await admin.rpc("finish_plan_scan_job", {
          p_job_id: job.job_id,
          p_lease_token: job.lease_token,
          p_sha256_hex: receipt.sha256,
          p_page_count: receipt.pageCount,
          p_verdict: receipt.verdict,
          p_reason: receipt.reason,
        });
        if (
          ["42501", "55000", "23505"].includes(result.error?.code || "")
        ) throw new ScanLeaseConflict();
        if (result.error || !result.data?.[0]) {
          throw new Error("Receipt refused");
        }
        return result.data[0].status;
      },
      async purge(job) {
        const removed = await storage.remove([job.storage_path]);
        const result = await admin.rpc(
          "finish_plan_storage_purge_for_version",
          {
            p_version_id: job.version_id,
            p_purged: !removed.error,
            p_error_code: removed.error ? "STORAGE_DELETE_FAILED" : null,
          },
        );
        return !removed.error && !result.error && result.data === true;
      },
    };
  },
);

Deno.serve(handle);
