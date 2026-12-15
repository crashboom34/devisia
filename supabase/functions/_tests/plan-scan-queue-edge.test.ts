import { deepStrictEqual as assertEquals } from "node:assert";
import {
  createScanBrokerHandler,
  type ScanJob,
  type ScanLease,
  ScanLeaseConflict,
  type ScanReceipt,
} from "../process-plan-scan-job/handler.ts";

const credential = "a".repeat(43);
const qualifiedDigest = "0".repeat(64);
const job: ScanJob = {
  job_id: "00000000-0000-4000-8000-000000000001",
  lease_token: "00000000-0000-4000-8000-000000000002",
  version_id: "00000000-0000-4000-8000-000000000003",
  storage_path: "qualified/object",
  file_size_bytes: 4096,
  media_type: "application/pdf",
};
const finish = {
  action: "finish",
  jobId: job.job_id,
  leaseToken: job.lease_token,
};
const downloadUrl =
  "https://isolated.supabase.co/storage/v1/object/sign/project-plans/qualified/object?token=synthetic";
function fixture() {
  const calls: string[] = [];
  const receipts: ScanReceipt[] = [];
  const activeLease: ScanLease = {
    ...job,
    status: "scanning",
    max_pages: 50,
    receipt_verdict: null,
    receipt_sha256_hex: null,
    receipt_reason: null,
  };
  let lease: ScanLease | null = activeLease;
  let pageCount: number | null = 2;
  let concurrentConflict = false;
  const handler = createScanBrokerHandler(credential, () => ({
    claim: () => {
      calls.push("claim");
      return Promise.resolve(job);
    },
    lease: () => {
      calls.push("lease");
      return Promise.resolve(lease);
    },
    sign: (selected) => {
      assertEquals(selected, job);
      calls.push("sign");
      return Promise.resolve(downloadUrl);
    },
    verify: (selected, sha, inspect) => {
      assertEquals(selected.storage_path, job.storage_path);
      calls.push(inspect ? "inspect" : "digest");
      return Promise.resolve({ matches: sha === qualifiedDigest, pageCount });
    },
    finish: (_job, receipt) => {
      if (concurrentConflict) throw new ScanLeaseConflict();
      receipts.push(receipt);
      return Promise.resolve(receipt.verdict);
    },
    purge: () => {
      calls.push("purge");
      return Promise.resolve(false);
    },
  }));
  const request = (body: Record<string, unknown>, token = credential) =>
    handler(
      new Request("http://127.0.0.1/", {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      }),
    );
  return {
    calls,
    receipts,
    request,
    activeLease,
    setLease: (next: ScanLease | null) => {
      lease = next;
    },
    setInvalid: () => {
      pageCount = null;
    },
    setConcurrentConflict: () => {
      concurrentConflict = true;
    },
  };
}

Deno.test("broker only admits dedicated credentials and narrow bounded commands", async () => {
  const { calls, request } = fixture();
  assertEquals(
    (await request({ action: "claim" }, "b".repeat(43))).status,
    401,
  );
  assertEquals(
    (await request({ action: "claim", organizationId: job.job_id })).status,
    400,
  );
  assertEquals(
    (await request({ action: "claim", padding: "z".repeat(1024) })).status,
    400,
  );
  assertEquals(calls, []);
  const selected = await request({ action: "claim" });
  assertEquals(selected.headers.get("cache-control"), "private, no-store");
  assertEquals(await selected.json(), {
    job: {
      jobId: job.job_id,
      leaseToken: job.lease_token,
      fileSizeBytes: job.file_size_bytes,
      downloadUrl,
    },
  });
  assertEquals(calls, ["claim", "sign", "lease"]);
});

Deno.test("broker withholds a signed download when the lease is revoked during signing", async () => {
  const { request, setLease } = fixture();
  setLease(null);
  assertEquals(await (await request({ action: "claim" })).json(), {
    job: null,
  });
});

Deno.test("broker keeps quarantine for a different object or invalid lease", async () => {
  const { calls, receipts, request, setLease } = fixture();
  assertEquals(
    (await request({ ...finish, verdict: "clean", sha256: "1".repeat(64) }))
      .status,
    409,
  );
  assertEquals(
    (await request({
      ...finish,
      verdict: "clean",
      sha256: qualifiedDigest,
      storagePath: "elsewhere",
    })).status,
    400,
  );
  setLease(null);
  assertEquals(
    (await request({ ...finish, verdict: "clean", sha256: qualifiedDigest }))
      .status,
    409,
  );
  assertEquals(receipts, []);
  assertEquals(calls, ["lease", "inspect", "lease"]);
});

Deno.test("broker settles clean only after exact digest and structure, with replay read-only", async () => {
  const { calls, receipts, request, setLease, activeLease } = fixture();
  assertEquals(
    await (await request({
      ...finish,
      verdict: "clean",
      sha256: qualifiedDigest,
    })).json(),
    { status: "clean" },
  );
  assertEquals(receipts, [{
    verdict: "clean",
    sha256: qualifiedDigest,
    pageCount: 2,
    reason: null,
  }]);
  setLease({
    ...activeLease,
    status: "clean",
    receipt_verdict: "clean",
    receipt_sha256_hex: qualifiedDigest,
  });
  assertEquals(
    await (await request({
      ...finish,
      verdict: "clean",
      sha256: qualifiedDigest,
    })).json(),
    { status: "clean" },
  );
  assertEquals(
    (await request({ ...finish, verdict: "clean", sha256: "1".repeat(64) }))
      .status,
    409,
  );
  assertEquals(receipts.length, 1);
  assertEquals(calls, ["lease", "inspect", "lease", "lease"]);
});

Deno.test("broker retains negative outcomes and reconciles failed purge separately", async () => {
  const { calls, receipts, request, setInvalid } = fixture();
  assertEquals(
    await (await request({
      ...finish,
      verdict: "infected",
      sha256: qualifiedDigest,
    })).json(),
    { status: "infected", purgePending: true },
  );
  setInvalid();
  assertEquals(
    await (await request({
      ...finish,
      verdict: "clean",
      sha256: qualifiedDigest,
    })).json(),
    { status: "rejected", purgePending: true },
  );
  assertEquals(
    await (await request({
      ...finish,
      verdict: "retry",
      reason: "SCAN_TIMEOUT",
    })).json(),
    { status: "retry" },
  );
  assertEquals(receipts.map((receipt) => receipt.reason), [
    "SCAN_INFECTED",
    "INVALID_STRUCTURE",
    "SCAN_TIMEOUT",
  ]);
  assertEquals(calls, [
    "lease",
    "digest",
    "purge",
    "lease",
    "inspect",
    "purge",
    "lease",
  ]);
});

Deno.test("broker declines a report after concurrent lease loss without touching storage", async () => {
  const { calls, request, setConcurrentConflict } = fixture();
  setConcurrentConflict();
  assertEquals(
    (await request({ ...finish, verdict: "infected", sha256: qualifiedDigest }))
      .status,
    409,
  );
  assertEquals(calls, ["lease", "digest"]);
});
