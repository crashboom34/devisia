import assert from "node:assert/strict";
import { plansTargetAllowed, PRODUCTION_SUPABASE_REF } from "../_shared/plans-target.ts";

const isolat = "vibvekzkhadsiabfvhkp";
const envOf = (values: Record<string, string>) => (key: string) => values[key];

Deno.test("an isolated project is allowed only when it is the declared target", () => {
  assert.equal(plansTargetAllowed(isolat, envOf({ PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: isolat })), true);
  assert.equal(plansTargetAllowed(isolat, envOf({ PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: "other" })), false);
  assert.equal(plansTargetAllowed(isolat, envOf({})), false);
});

Deno.test("production stays refused when it is only declared as the allowed target", () => {
  const env = envOf({ PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: PRODUCTION_SUPABASE_REF });
  assert.equal(plansTargetAllowed(PRODUCTION_SUPABASE_REF, env), false);
});

Deno.test("production needs the explicit release confirmation with its exact reference", () => {
  const approved = envOf({
    PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: PRODUCTION_SUPABASE_REF,
    PLAN_MEASUREMENTS_PRODUCTION_RELEASE: PRODUCTION_SUPABASE_REF,
  });
  assert.equal(plansTargetAllowed(PRODUCTION_SUPABASE_REF, approved), true);
  const wrong = envOf({
    PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: PRODUCTION_SUPABASE_REF,
    PLAN_MEASUREMENTS_PRODUCTION_RELEASE: "true",
  });
  assert.equal(plansTargetAllowed(PRODUCTION_SUPABASE_REF, wrong), false);
});

Deno.test("a release confirmation never opens another project", () => {
  const env = envOf({
    PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF: isolat,
    PLAN_MEASUREMENTS_PRODUCTION_RELEASE: PRODUCTION_SUPABASE_REF,
  });
  assert.equal(plansTargetAllowed(PRODUCTION_SUPABASE_REF, env), false);
});
