import { verifyOpenRouterKey } from "../admin-ai-control/connection.ts";

Deno.test("OpenRouter diagnostic uses the fixed read-only endpoint and discards private metadata", async () => {
  const result = await verifyOpenRouterKey("synthetic", async (url, init) => {
    if (url !== "https://openrouter.ai/api/v1/key" || new Headers(init?.headers).get("Authorization") !== "Bearer synthetic") throw new Error("Incorrect diagnostic request");
    return new Response(JSON.stringify({ data: { label: "private", usage: 20 } }));
  });
  if (result !== undefined) throw new Error("Unexpected provider metadata");
});

Deno.test("OpenRouter diagnostic exposes only the status on rejection", async () => {
  try {
    await verifyOpenRouterKey("synthetic", async () => new Response("sensitive provider message", { status: 403 }));
  } catch (error) {
    if (error instanceof Error && "status" in error && error.status === 403 && !error.message.includes("sensitive")) return;
  }
  throw new Error("Expected sanitized diagnostic rejection");
});
