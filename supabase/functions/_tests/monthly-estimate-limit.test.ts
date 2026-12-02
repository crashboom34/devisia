import { toSafeGenerateEstimateError } from "../_shared/generate-estimate-error.ts";
import {
  enforceMonthlyEstimateLimit,
  MonthlyEstimateLimitUnavailableError,
  releaseMonthlyEstimateSlot,
} from "../_shared/monthly-estimate-limit.ts";

const requestId = "11111111-1111-4111-8111-111111111111";
const leaseToken = "22222222-2222-4222-8222-222222222222";

interface FakeOptions {
  subscription?: unknown;
  subscriptionError?: unknown;
  throwSubscription?: boolean;
  reserveData?: unknown;
  reserveError?: unknown;
  throwReserve?: boolean;
  releaseData?: unknown;
  releaseError?: unknown;
}

function fakeSupabase(options: FakeOptions = {}) {
  const reads: string[] = [];
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  return {
    reads,
    rpcCalls,
    from(table: string) {
      reads.push(table);
      const query = {
        select() {
          return query;
        },
        eq() {
          return query;
        },
        maybeSingle() {
          if (options.throwSubscription) {
            return Promise.reject(new Error("private subscription detail"));
          }
          return Promise.resolve({
            data: options.subscription ?? null,
            error: options.subscriptionError ?? null,
          });
        },
      };
      return query;
    },
    rpc(name: string, args: Record<string, unknown>) {
      rpcCalls.push({ name, args });
      if (name === "reserve_monthly_estimate_slot") {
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
    await enforceMonthlyEstimateLimit(db, "user-1", requestId);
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

Deno.test("monthly slot stops before admission when the subscription read fails", async () => {
  const db = await assertUnavailable({
    subscriptionError: { message: "relation private.secret does not exist" },
  });
  assert(
    db.reads.join(",") === "user_subscriptions",
    "Expected only the subscription read",
  );
  assert(
    db.rpcCalls.length === 0,
    "An unavailable subscription must not reserve a slot",
  );
  await assertUnavailable({ throwSubscription: true });
  await assertUnavailable({
    subscription: { tier_id: "missing", subscription_tiers: null },
  });
});

Deno.test("monthly slot fails closed on RPC errors and malformed responses", async () => {
  await assertUnavailable({
    subscription: null,
    reserveError: { message: "count denied" },
  });
  await assertUnavailable({ subscription: null, throwReserve: true });
  await assertUnavailable({
    subscription: null,
    reserveData: { allowed: true, used: 0 },
  });
});

Deno.test("monthly slot preserves the real no-subscription Starter fallback", async () => {
  const db = fakeSupabase({
    subscription: null,
    reserveData: {
      allowed: true,
      reservation_id: "slot-1",
      lease_token: leaseToken,
      used: 4,
      limit: 10,
    },
  });
  const result = await enforceMonthlyEstimateLimit(db, "user-1", requestId);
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
    db.rpcCalls[0].args.p_limit === 10 &&
      db.rpcCalls[0].args.p_ttl_seconds === 900,
    "Unexpected reservation bounds",
  );
});

Deno.test("monthly slot preserves an existing fair-use plan and reports quota safely", async () => {
  const subscription = {
    tier_id: "tier-pro",
    subscription_tiers: {
      name: "pro",
      max_projects_per_month: 999999,
      fair_use_limit: 400,
    },
  };
  const admitted = await enforceMonthlyEstimateLimit(
    fakeSupabase({
      subscription,
      reserveData: {
        allowed: true,
        reservation_id: "slot-pro",
        lease_token: leaseToken,
        used: 32,
        limit: 400,
      },
    }),
    "user-1",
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
        subscription,
        reserveData: {
          allowed: false,
          code: "MONTHLY_ESTIMATE_LIMIT",
          used: 400,
          limit: 400,
        },
      }),
      "user-1",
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
        subscription: null,
        reserveData: {
          allowed: false,
          code: "DUPLICATE_REQUEST",
          reservation_id: "slot-1",
        },
      }),
      "user-1",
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
