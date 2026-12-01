export interface MonthlyEstimateUsage {
  tierName: string;
  maxPerMonth: number;
  fairUse: number;
  used: number;
  reservationId: string;
  leaseToken: string;
}

export class MonthlyEstimateLimitUnavailableError extends Error {
  readonly code = "monthly_limit_unavailable";

  constructor() {
    super("Monthly estimate limit unavailable");
    this.name = "MonthlyEstimateLimitUnavailableError";
  }
}

class MonthlyEstimateSlotDuplicateError extends Error {
  readonly code = "duplicate_request";

  constructor() {
    super("Monthly estimate slot already reserved");
    this.name = "MonthlyEstimateSlotDuplicateError";
  }
}

interface SubscriptionTierLimits {
  name?: string | null;
  max_projects_per_month?: number | null;
  fair_use_limit?: number | null;
}

interface ActiveSubscription {
  subscription_tiers?: SubscriptionTierLimits | null;
}

interface SubscriptionQueryResult {
  data: ActiveSubscription | null;
  error: unknown;
}

interface MonthlyLimitQuery {
  select(columns: string): MonthlyLimitQuery;
  eq(column: string, value: string): MonthlyLimitQuery;
  maybeSingle(): Promise<SubscriptionQueryResult>;
}

interface RpcResult {
  data: unknown;
  error: unknown;
}

export interface MonthlyLimitClient {
  from(table: string): MonthlyLimitQuery;
  rpc(name: string, args: Record<string, unknown>): Promise<RpcResult>;
}

interface SlotReservation {
  allowed: boolean;
  code?: string;
  reservation_id?: string;
  lease_token?: string;
  used?: number;
  limit?: number;
}

function unavailable(): never {
  throw new MonthlyEstimateLimitUnavailableError();
}

function parseReservation(value: unknown): SlotReservation {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    unavailable();
  }
  const row = value as Record<string, unknown>;
  return {
    allowed: row.allowed === true,
    code: typeof row.code === "string" ? row.code : undefined,
    reservation_id: typeof row.reservation_id === "string"
      ? row.reservation_id
      : undefined,
    lease_token: typeof row.lease_token === "string"
      ? row.lease_token
      : undefined,
    used: typeof row.used === "number" ? row.used : undefined,
    limit: typeof row.limit === "number" ? row.limit : undefined,
  };
}

export async function enforceMonthlyEstimateLimit(
  supabase: MonthlyLimitClient,
  userId: string,
  requestId: string,
): Promise<MonthlyEstimateUsage> {
  let subscriptionResult: SubscriptionQueryResult;
  try {
    subscriptionResult = await supabase
      .from("user_subscriptions")
      .select(
        "tier_id, subscription_tiers(name, max_projects_per_month, fair_use_limit)",
      )
      .eq("user_id", userId)
      .eq("status", "active")
      .maybeSingle();
  } catch {
    unavailable();
  }

  if (!subscriptionResult || subscriptionResult.error) unavailable();
  const subscription = subscriptionResult.data ?? null;
  if (subscription && !subscription.subscription_tiers) unavailable();

  const tierName: string = subscription?.subscription_tiers?.name ?? "starter";
  const maxPerMonth: number =
    subscription?.subscription_tiers?.max_projects_per_month ?? 10;
  const fairUse: number = subscription?.subscription_tiers?.fair_use_limit ??
    50;
  const limit = maxPerMonth >= 999999 ? fairUse : maxPerMonth;

  let rpcResult: RpcResult;
  try {
    rpcResult = await supabase.rpc("reserve_monthly_estimate_slot", {
      p_request_id: requestId,
      p_user_id: userId,
      p_limit: limit,
      p_ttl_seconds: 900,
    });
  } catch {
    unavailable();
  }
  if (!rpcResult || rpcResult.error) unavailable();

  const reservation = parseReservation(rpcResult.data);
  if (!reservation.allowed) {
    if (reservation.code === "DUPLICATE_REQUEST") {
      throw new MonthlyEstimateSlotDuplicateError();
    }
    if (
      reservation.code !== "MONTHLY_ESTIMATE_LIMIT" ||
      typeof reservation.used !== "number" ||
      typeof reservation.limit !== "number"
    ) unavailable();
    if (maxPerMonth >= 999999) {
      console.warn(
        `[generate-estimate] Fair-use cap reached for plan ${tierName}: ${reservation.used}/${fairUse}`,
      );
      throw new Error(
        `Limite d'utilisation équitable atteinte (${reservation.used}/${fairUse} devis ce mois). Contactez-nous pour un plan Entreprise sur mesure.`,
      );
    }
    console.log(
      `[generate-estimate] Monthly usage: ${reservation.used}/${maxPerMonth} (plan: ${tierName})`,
    );
    throw new Error(
      `Limite mensuelle atteinte (${reservation.used}/${maxPerMonth} devis). Passez au plan supérieur pour continuer.`,
    );
  }
  if (
    !reservation.reservation_id || !reservation.lease_token ||
    typeof reservation.used !== "number"
  ) unavailable();

  console.log(
    `[generate-estimate] Monthly usage reserved: ${
      reservation.used + 1
    }/${limit} (plan: ${tierName})`,
  );
  return {
    tierName,
    maxPerMonth,
    fairUse,
    used: reservation.used,
    reservationId: reservation.reservation_id,
    leaseToken: reservation.lease_token,
  };
}

export async function releaseMonthlyEstimateSlot(
  supabase: Pick<MonthlyLimitClient, "rpc">,
  userId: string,
  requestId: string,
  leaseToken: string,
): Promise<void> {
  const result = await supabase.rpc("release_monthly_estimate_slot", {
    p_request_id: requestId,
    p_user_id: userId,
    p_lease_token: leaseToken,
  });
  if (!result || result.error || typeof result.data !== "boolean") {
    throw new Error("Monthly estimate slot release failed");
  }
}
