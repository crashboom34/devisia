import { toSafeGenerateEstimateError } from "../_shared/generate-estimate-error.ts";
import {
  enforceMonthlyEstimateLimit,
  MonthlyEstimateLimitUnavailableError,
  releaseMonthlyEstimateSlot,
} from "../_shared/monthly-estimate-limit.ts";

const requestId = "11111111-1111-4111-8111-111111111111";
const leaseToken = "22222222-2222-4222-8222-222222222222";
const organizationId = "33333333-3333-4333-8333-333333333333";
const starter = { tier_name: "starter", max_per_month: 10, fair_use: 50 };
const pro = { tier_name: "pro", max_per_month: 999999, fair_use: 400 };

interface FakeOptions {
  reserveData?: unknown;
  reserveError?: unknown;
  throwReserve?: boolean;
  releaseData?: unknown;
  releaseError?: unknown;
}

function fakeSupabase(options: FakeOptions = {}) {
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  return {
    rpcCalls,
    rpc(name: string, args: Record<string, unknown>) {
      rpcCalls.push({ name, args });
      if (name === "reserve_monthly_estimate_slot_for_organization") {
        if (options.throwReserve) {
          return Promise.reject(new Error("private reservation detail"));
        }
        return Promise.resolve({
          data: options.reserveData,
          error: options.reserveError ?? null,
        });
      }
      return Promise.resolve({
        data: options.releaseData ?? true,
        error: options.releaseError ?? null,
      });
    },
  };
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function assertUnavailable(options: FakeOptions) {
  const db = fakeSupabase(options);
  try {
    await enforceMonthlyEstimateLimit(db, "user-1", organizationId, requestId);
  } catch (error) {
    assert(
      error instanceof MonthlyEstimateLimitUnavailableError,
      "Expected the stable monthly-limit error",
    );
    assert(
      error.code === "monthly_limit_unavailable",
      "Expected the stable error code",
    );
    assert(
      !error.message.includes("private"),
      "Database details must not escape",
    );
    const safe = toSafeGenerateEstimateError(error);
    assert(safe.status === 503, "Unavailable limit storage must return 503");
    assert(
      !JSON.stringify(safe).includes("private"),
      "Public mapping must not expose database details",
    );
    return db;
  }
  throw new Error("Expected monthly-limit enforcement to fail");
}

Deno.test("monthly slot fails closed on RPC errors and malformed responses", async () => {
  await assertUnavailable({
    reserveError: { message: "count denied" },
  });
  await assertUnavailable({ throwReserve: true });
  await assertUnavailable({
    reserveData: { allowed: true, used: 0 },
  });
});

Deno.test("monthly slot binds reservation to the organization and reports the server Starter baseline", async () => {
  const db = fakeSupabase({
    reserveData: {
      ...starter,
      allowed: true,
      reservation_id: "slot-1",
      lease_token: leaseToken,
      used: 4,
      limit: 10,
    },
  });
  const result = await enforceMonthlyEstimateLimit(db, "user-1", organizationId, requestId);
  assert(result.tierName === "starter", "Expected Starter fallback");
  assert(
    result.maxPerMonth === 10 && result.fairUse === 50 && result.used === 4,
    "Unexpected fallback limits",
  );
  assert(
    result.leaseToken === leaseToken,
    "Expected the reservation possession token",
  );
  assert(
    db.rpcCalls[0].args.p_organization_id === organizationId &&
      !("p_limit" in db.rpcCalls[0].args) &&
      db.rpcCalls[0].args.p_ttl_seconds === 900,
    "Unexpected reservation bounds",
  );
});

Deno.test("monthly slot lets an organization bonus admit a generation above the Starter baseline", async () => {
  const db = fakeSupabase({
    reserveData: {
      ...starter,
      allowed: true,
      reservation_id: "slot-bonus",
      lease_token: leaseToken,
      used: 10,
      limit: 11,
    },
  });
  const result = await enforceMonthlyEstimateLimit(db, "user-1", organizationId, requestId);
  assert(result.used === 10 && result.maxPerMonth === 10, "The user baseline must survive an organization bonus");
  assert(result.reservationId === "slot-bonus" && result.leaseToken === leaseToken, "Use the granted slot");
  assert(db.rpcCalls.length === 1, "Do not repeat or locally veto the server admission");
});

Deno.test("monthly slot preserves an existing fair-use plan and reports quota safely", async () => {
  const admitted = await enforceMonthlyEstimateLimit(
    fakeSupabase({
      reserveData: {
        ...pro,
        allowed: true,
        reservation_id: "slot-pro",
        lease_token: leaseToken,
        used: 32,
        limit: 400,
      },
    }),
    "user-1",
    organizationId,
    requestId,
  );
  assert(
    admitted.tierName === "pro" && admitted.fairUse === 400 &&
      admitted.used === 32,
    "Expected Pro fair use",
  );

  try {
    await enforceMonthlyEstimateLimit(
      fakeSupabase({
        reserveData: {
          ...pro,
          allowed: false,
          code: "MONTHLY_ESTIMATE_LIMIT",
          used: 400,
          limit: 400,
        },
      }),
      "user-1",
      organizationId,
      requestId,
    );
  } catch (error) {
    assert(
      error instanceof Error &&
        error.message.startsWith("Limite d'utilisation équitable atteinte"),
      "Expected historical fair-use error",
    );
    return;
  }
  throw new Error("Expected the fair-use limit to block");
});

Deno.test("monthly slot rejects duplicate admission and releases idempotently", async () => {
  try {
    await enforceMonthlyEstimateLimit(
      fakeSupabase({
        reserveData: {
          allowed: false,
          code: "DUPLICATE_REQUEST",
          reservation_id: "slot-1",
        },
      }),
      "user-1",
      organizationId,
      requestId,
    );
  } catch (error) {
    const safe = toSafeGenerateEstimateError(error);
    assert(
      safe.status === 409 && safe.publicMessage.includes("déjà"),
      "Expected safe duplicate mapping",
    );
  }

  const db = fakeSupabase({ releaseData: false });
  await releaseMonthlyEstimateSlot(db, "user-1", requestId, leaseToken);
  assert(
    db.rpcCalls[0].name === "release_monthly_estimate_slot",
    "Expected release RPC",
  );
  assert(
    db.rpcCalls[0].args.p_request_id === requestId,
    "Expected the same idempotency key",
  );
  assert(
    db.rpcCalls[0].args.p_lease_token === leaseToken,
    "Expected the same possession token",
  );

  try {
    await releaseMonthlyEstimateSlot(
      fakeSupabase({
        releaseError: { message: "private slot table missing" },
      }),
      "user-1",
      requestId,
      leaseToken,
    );
  } catch (error) {
    assert(
      error instanceof Error &&
        error.message === "Monthly estimate slot release failed",
      "Expected stable release error",
    );
    return;
  }
  throw new Error("Expected release storage failure");
});

Deno.test("monthly slot reports expired or revoked commercial access as a forbidden operation", async () => {
  const db = fakeSupabase({
    reserveData: { allowed: false, code: "AI_FEATURE_NOT_ENTITLED" },
  });
  try {
    await enforceMonthlyEstimateLimit(db, "user-1", organizationId, requestId);
  } catch (error) {
    const safe = toSafeGenerateEstimateError(error);
    assert(safe.status === 403 && safe.publicCode === "ai_not_entitled", "Expected feature denial");
    return;
  }
  throw new Error("Expected expired or revoked access to block admission");
});
