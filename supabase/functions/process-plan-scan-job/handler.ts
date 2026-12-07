export const MAX_SCAN_BYTES = 20 * 1024 * 1024;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digest = /^[0-9a-f]{64}$/;
const credential = /^[A-Za-z0-9_-]{43,128}$/;

export type ScanJob = {
  job_id: string;
  lease_token: string;
  version_id: string;
  storage_path: string;
  file_size_bytes: number;
  media_type: string;
};
export type ScanLease = ScanJob & {
  status: string;
  max_pages: number;
  receipt_verdict: ScanReceipt["verdict"] | null;
  receipt_sha256_hex: string | null;
  receipt_reason: ScanReceipt["reason"];
};
export type ScanReceipt = {
  verdict: "clean" | "infected" | "rejected" | "retry";
  sha256: string | null;
  pageCount: number | null;
  reason:
    | "SCAN_INFECTED"
    | "INVALID_STRUCTURE"
    | "SCAN_UNAVAILABLE"
    | "SCAN_TIMEOUT"
    | null;
};

interface Broker {
  claim(): Promise<ScanJob | null>;
  lease(jobId: string, token: string): Promise<ScanLease | null>;
  sign(job: ScanJob): Promise<string>;
  verify(
    job: ScanLease,
    sha256: string,
    inspect: boolean,
  ): Promise<{ matches: boolean; pageCount: number | null }>;
  finish(job: ScanJob, receipt: ScanReceipt): Promise<string>;
  purge(job: ScanJob): Promise<boolean>;
}

export function createScanBrokerHandler(token: string, broker: () => Broker) {
  const expected = hashed(token);
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") {
      return json({ error: "Method not allowed" }, 405);
    }
    if (!credential.test(token)) {
      return json({ error: "Service unavailable" }, 503);
    }
    const bearer = request.headers.get("authorization")?.match(
      /^Bearer ([A-Za-z0-9_-]{43,128})$/,
    )?.[1];
    if (!bearer || !equal(await hashed(bearer), await expected)) {
      return json({ error: "Authentication required" }, 401);
    }

    const body = await readCommand(request);
    if (!body) return json({ error: "Invalid request" }, 400);
    try {
      const service = broker();
      if (body.action === "claim" && Object.keys(body).length === 1) {
        const job = await service.claim();
        if (!job) return json({ job: null });
        if (
          !Number.isSafeInteger(job.file_size_bytes) ||
          job.file_size_bytes < 1 || job.file_size_bytes > MAX_SCAN_BYTES
        ) {
          throw new Error("Invalid stored size");
        }
        const downloadUrl = await service.sign(job);
        const pick = await service.lease(job.job_id, job.lease_token);
        if (pick?.status !== "scanning") return json({ job: null });
        return json({
          job: {
            jobId: job.job_id,
            leaseToken: job.lease_token,
            fileSizeBytes: job.file_size_bytes,
            downloadUrl,
          },
        });
      }

      const { action, jobId, leaseToken, verdict, sha256, reason } = body;
      if (
        action !== "finish" || typeof jobId !== "string" || !uuid.test(jobId) ||
        typeof leaseToken !== "string" || !uuid.test(leaseToken)
      ) {
        return json({ error: "Invalid request" }, 400);
      }
      const retry = verdict === "retry" && sha256 === undefined &&
        (reason === "SCAN_TIMEOUT" || reason === "SCAN_UNAVAILABLE");
      const scanned = (verdict === "clean" || verdict === "infected") &&
        typeof sha256 === "string" && digest.test(sha256) &&
        reason === undefined;
      if ((!retry && !scanned) || Object.keys(body).length !== 5) {
        return json({ error: "Invalid receipt" }, 400);
      }
      const job = await service.lease(jobId, leaseToken);
      if (!job) return json({ error: "Lease unavailable" }, 409);
      if (job.status !== "scanning") {
        const sameReceipt = retry
          ? job.receipt_verdict === "retry" && job.receipt_reason === reason
          : (job.receipt_verdict === verdict ||
            (verdict === "clean" && job.receipt_verdict === "rejected")) &&
            job.receipt_sha256_hex === sha256;
        return sameReceipt
          ? json({ status: job.status })
          : json({ error: "Receipt conflicts with prior settlement" }, 409);
      }

      let receipt: ScanReceipt;
      if (retry) {
        receipt = { verdict: "retry", sha256: null, pageCount: null, reason };
      } else {
        const verified = await service.verify(
          job,
          sha256 as string,
          verdict === "clean",
        );
        if (!verified.matches) {
          return json({ error: "Version does not match" }, 409);
        }
        if (verdict === "infected") {
          receipt = {
            verdict,
            sha256: sha256 as string,
            pageCount: null,
            reason: "SCAN_INFECTED",
          };
        } else if (verified.pageCount === null) {
          receipt = {
            verdict: "rejected",
            sha256: sha256 as string,
            pageCount: null,
            reason: "INVALID_STRUCTURE",
          };
        } else {
          receipt = {
            verdict: "clean",
            sha256: sha256 as string,
            pageCount: verified.pageCount,
            reason: null,
          };
        }
      }
      const status = await service.finish(job, receipt);
      const purgePending = status === "infected" || status === "rejected"
        ? !await service.purge(job).catch(() => false)
        : undefined;
      return json({ status, purgePending });
    } catch (error) {
      if (error instanceof ScanLeaseConflict) {
        return json({ error: "Lease unavailable" }, 409);
      }
      return json({ error: "Service unavailable" }, 503);
    }
  };
}

export class ScanLeaseConflict extends Error {}

async function hashed(value: string) {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
}

function equal(candidate: Uint8Array, expected: Uint8Array) {
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= candidate[index] ^ expected[index];
  }
  return difference === 0;
}

async function readCommand(
  request: Request,
): Promise<Record<string, unknown> | null> {
  if (
    !request.body ||
    !request.headers.get("content-type")?.startsWith("application/json")
  ) return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(1024);
  let count = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      if (count + part.value.length > bytes.length) {
        void reader.cancel().catch(() => {});
        return null;
      }
      bytes.set(part.value, count);
      count += part.value.length;
    }
    const data = JSON.parse(new TextDecoder().decode(bytes.subarray(0, count)));
    return data && typeof data === "object" && !Array.isArray(data)
      ? data
      : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
