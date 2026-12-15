import { AiBudgetError } from "./ai-budget.ts";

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

interface RpcResult {
  data: unknown;
  error: unknown;
}

export interface MonthlyLimitClient {
  rpc(name: string, args: Record<string, unknown>): Promise<RpcResult>;
}

interface SlotReservation {
  allowed: boolean;
  code?: string;
  reservation_id?: string;
  lease_token?: string;
  used?: number;
  limit?: number;
  tierName?: string;
  maxPerMonth?: number;
  fairUse?: number;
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
    tierName: typeof row.tier_name === "string" ? row.tier_name : undefined,
    maxPerMonth: typeof row.max_per_month === "number" ? row.max_per_month : undefined,
    fairUse: typeof row.fair_use === "number" ? row.fair_use : undefined,
  };
}

export async function enforceMonthlyEstimateLimit(
  supabase: MonthlyLimitClient,
  userId: string,
  organizationId: string,
  requestId: string,
): Promise<MonthlyEstimateUsage> {
  let rpcResult: RpcResult;
  try {
    rpcResult = await supabase.rpc("reserve_monthly_estimate_slot_for_organization", {
      p_request_id: requestId,
      p_user_id: userId,
      p_organization_id: organizationId,
      p_ttl_seconds: 900,
    });
  } catch {
    unavailable();
  }
  if (!rpcResult || rpcResult.error) unavailable();

  const reservation = parseReservation(rpcResult.data);
  if (reservation.code === "AI_FEATURE_NOT_ENTITLED") {
    throw new AiBudgetError(reservation.code);
  }
  if (reservation.code === "DUPLICATE_REQUEST") {
    throw new MonthlyEstimateSlotDuplicateError();
  }
  const { tierName, maxPerMonth, fairUse, used, limit } = reservation;
  if (!tierName || typeof maxPerMonth !== "number" || typeof fairUse !== "number" ||
      typeof used !== "number" || typeof limit !== "number") unavailable();
  if (!reservation.allowed) {
    if (reservation.code !== "MONTHLY_ESTIMATE_LIMIT") unavailable();
    if (maxPerMonth >= 999999) {
      console.warn(
        `[generate-estimate] Fair-use cap reached for plan ${tierName}: ${used}/${fairUse}`,
      );
      throw new Error(
        `Limite d'utilisation équitable atteinte (${used}/${fairUse} devis ce mois). Contactez-nous pour un plan Entreprise sur mesure.`,
      );
    }
    console.log(
      `[generate-estimate] Monthly usage: ${used}/${maxPerMonth} (plan: ${tierName})`,
    );
    throw new Error(
      `Limite mensuelle atteinte (${used}/${maxPerMonth} devis). Passez au plan supérieur pour continuer.`,
    );
  }
  if (!reservation.reservation_id || !reservation.lease_token) unavailable();

  console.log(
    `[generate-estimate] Monthly usage reserved: ${
      used + 1
    }/${limit} (plan: ${tierName})`,
  );
  return {
    tierName,
    maxPerMonth,
    fairUse,
    used,
    reservationId: reservation.reservation_id,
    leaseToken: reservation.lease_token,
  };
}

export async function releaseMonthlyEstimateSlot(
  supabase: MonthlyLimitClient,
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
