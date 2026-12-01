export async function verifyOpenRouterKey(key: string, send: typeof fetch = fetch): Promise<void> {
  const response = await send("https://openrouter.ai/api/v1/key", {
    headers: { Authorization: `Bearer ${key}` },
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  await response.body?.cancel();
  if (!response.ok) throw Object.assign(new Error("Diagnostic fournisseur refusé"), { status: response.status });
}
