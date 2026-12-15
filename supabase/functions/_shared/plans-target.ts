// Plans & Métrés may run only on the project declared by
// PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF. The production project needs, in
// addition, PLAN_MEASUREMENTS_PRODUCTION_RELEASE set to its exact reference:
// an explicit release decision that no qualification environment carries.
export const PRODUCTION_SUPABASE_REF = "fwuwzoxanrmsobwfnbxe";

export function plansTargetAllowed(
  ref: string,
  env: (key: string) => string | undefined,
): boolean {
  const allowed = env("PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF");
  if (!allowed || ref !== allowed) return false;
  if (ref !== PRODUCTION_SUPABASE_REF) return true;
  return env("PLAN_MEASUREMENTS_PRODUCTION_RELEASE") === PRODUCTION_SUPABASE_REF;
}
