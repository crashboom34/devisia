import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import {
  type PlanGeometrySource,
  verifyPlanGeometry,
} from "../_shared/plan-geometry-validation.ts";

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
    const token = (request.headers.get("authorization") || "").match(
      /^Bearer\s+([^\s]+)$/i,
    )?.[1];
    if (!token) return json({ error: "Authentication required" }, 401);
    const url = Deno.env.get("SUPABASE_URL"),
      anon = Deno.env.get("SUPABASE_ANON_KEY"),
      service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !service) {
      return json({ error: "Service unavailable" }, 503);
    }
    const scoped = createClient(url, anon, {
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
    if (
      !body || !isUuid(body.projectId) ||
      typeof body.action !== "string"
    ) return json({ error: "Invalid request" }, 400);
    const capability = await scoped.rpc("get_plan_measurement_capability", {
      p_project_id: body.projectId,
    });
    if (capability.error || !capability.data?.enabled) {
      return json({ error: "Feature disabled" }, 403);
    }
    if (body.action === "validateMeasurement") {
      if (
        !isUuid(body.measurementId) ||
        typeof body.accepted !== "boolean"
      ) return json({ error: "Invalid validation" }, 400);
      const saved = await admin.rpc("validate_plan_measurement_service", {
        p_actor_user_id: identity.data.user.id,
        p_project_id: body.projectId,
        p_measurement_id: body.measurementId,
        p_accepted: body.accepted,
      });
      if (saved.error) {
        return json(
          { error: "Validation rejected" },
          saved.error.code === "42501" ? 403 : 422,
        );
      }
      return json({
        measurement: Array.isArray(saved.data) ? saved.data[0] : saved.data,
      });
    }
    if (body.action !== "saveMeasurement" || !validMeasurement(body)) {
      return json({ error: "Invalid measurement" }, 400);
    }
    let quantity: number;
    try {
      quantity = verifyPlanGeometry(
        body.kind,
        body.method,
        body.unit,
        body.quantity,
        body.source,
      );
    } catch {
      return json({ error: "Geometry rejected" }, 422);
    }
    const saved = await admin.rpc("save_plan_measurement_service", {
      p_actor_user_id: identity.data.user.id,
      p_project_id: body.projectId,
      p_measurement_id: body.measurementId || null,
      p_document_version_id: body.documentVersionId,
      p_page_number: body.pageNumber,
      p_kind: body.kind,
      p_label: body.label,
      p_quantity: quantity,
      p_unit: body.unit,
      p_method: body.method,
      p_source: body.source,
      p_assumptions: body.assumptions,
    });
    if (saved.error) {
      return json(
        { error: "Measurement rejected" },
        saved.error.code === "42501" ? 403 : 422,
      );
    }
    return json({
      measurement: Array.isArray(saved.data) ? saved.data[0] : saved.data,
    });
  } catch (error) {
    console.error(
      "manage-plan-measurement",
      error instanceof Error ? error.name : "unknown",
    );
    return json({ error: "Measurement service failed" }, 500);
  }
});

function validMeasurement(
  body: Record<string, unknown>,
): body is Record<string, unknown> & {
  documentVersionId: string;
  pageNumber: number;
  kind: string;
  label: string;
  quantity: number;
  unit: string;
  method: string;
  source: PlanGeometrySource;
  assumptions: string[];
  measurementId?: string;
} {
  return isUuid(body.documentVersionId) &&
    (body.measurementId === undefined || isUuid(body.measurementId)) &&
    Number.isInteger(body.pageNumber) && Number(body.pageNumber) > 0 &&
    ["length", "area", "count", "volume"].includes(String(body.kind)) &&
    (body.kind !== "volume" || body.unit === "m³") &&
    typeof body.label === "string" && body.label.trim().length > 0 &&
    body.label.length <= 240 && typeof body.quantity === "number" &&
    Number.isFinite(body.quantity) && body.quantity > 0 &&
    typeof body.unit === "string" &&
    /^[\p{L}0-9²³%./ -]{1,24}$/u.test(body.unit) &&
    ["explicit_dimension", "geometric", "ai_estimate", "manual"].includes(
      String(body.method),
    ) &&
    validSource(body.source, Number(body.pageNumber)) &&
    Array.isArray(body.assumptions) && body.assumptions.length <= 20 &&
    body.assumptions.every((item) =>
      typeof item === "string" && item.length <= 500
    );
}

function validSource(
  value: unknown,
  page: number,
): value is PlanGeometrySource {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const source = value as Record<string, unknown>;
  const pageSize = source.pageSize as Record<string, unknown> | undefined;
  if (
    source.page !== page || !pageSize ||
    typeof pageSize.width !== "number" ||
    typeof pageSize.height !== "number" ||
    !Number.isFinite(pageSize.width) || !Number.isFinite(pageSize.height) ||
    pageSize.width <= 0 || pageSize.height <= 0 ||
    pageSize.width > 100_000 || pageSize.height > 100_000 ||
    !["pt", "px"].includes(String(pageSize.unit))
  ) return false;
  if (
    !Array.isArray(source.normalizedPoints) ||
    source.normalizedPoints.length > 2000 ||
    !source.normalizedPoints.every(validPoint)
  ) return false;
  if (
    source.explicitText !== undefined &&
    (typeof source.explicitText !== "string" ||
      source.explicitText.length > 500)
  ) return false;
  if (
    source.lot !== undefined &&
    (typeof source.lot !== "string" ||
      !/^[\p{L}0-9 _'&./-]{1,80}$/u.test(source.lot.trim()))
  ) return false;
  if (
    source.knowledgeFactId !== undefined && !isUuid(source.knowledgeFactId)
  ) return false;
  if (
    source.heightMeters !== undefined &&
    (typeof source.heightMeters !== "number" ||
      !Number.isFinite(source.heightMeters) || source.heightMeters <= 0 ||
      source.heightMeters > 100)
  ) return false;
  if (source.scale === undefined) return true;
  if (
    !source.scale || typeof source.scale !== "object" ||
    Array.isArray(source.scale)
  ) {
    return false;
  }
  const scale = source.scale as Record<string, unknown>;
  return Array.isArray(scale.referencePoints) &&
    scale.referencePoints.length === 2 &&
    scale.referencePoints.every(validPoint) &&
    typeof scale.drawingUnits === "number" &&
    Number.isFinite(scale.drawingUnits) && scale.drawingUnits > 0 &&
    typeof scale.realUnits === "number" &&
    Number.isFinite(scale.realUnits) && scale.realUnits > 0 &&
    ["mm", "cm", "m"].includes(String(scale.unit));
}

function validPoint(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const point = value as Record<string, unknown>;
  return typeof point.x === "number" && Number.isFinite(point.x) &&
    point.x >= 0 && point.x <= 1 &&
    typeof point.y === "number" && Number.isFinite(point.y) &&
    point.y >= 0 && point.y <= 1;
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      .test(
        value,
      );
}

function assertIsolatedTarget() {
  const url = Deno.env.get("SUPABASE_URL") || "",
    host = url ? new URL(url).hostname : "",
    ref = host.endsWith(".supabase.co")
      ? host.slice(0, -".supabase.co".length)
      : host,
    allowed = Deno.env.get("PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF");
  if (
    Deno.env.get("PLAN_MEASUREMENTS_BACKEND_ENABLED") !== "true" || !allowed ||
    ref !== allowed || ref === "fwuwzoxanrmsobwfnbxe"
  ) throw new Error("Qualification target refused");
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
