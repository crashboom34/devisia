import {
  createGetUserAiModelHandler,
  type ScopedSupabaseClient,
} from "./handler.ts";

function assertEquals(actual: unknown, expected: unknown): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `Valeur inattendue\nAttendu: ${JSON.stringify(expected)}\nReçu: ${
        JSON.stringify(actual)
      }`,
    );
  }
}

const USER_ID = "13700000-0000-4000-8000-000000000001";
const MODEL_ID = "23700000-0000-4000-8000-000000000001";

type Fixture = {
  authUser?: { id: string } | null;
  authError?: unknown;
  rpcData?: unknown;
  rpcError?: unknown;
};

function setup(fixture: Fixture = {}) {
  const calls: Array<{ name: string; value: unknown }> = [];
  const client: ScopedSupabaseClient = {
    auth: {
      getUser: async (token) => {
        calls.push({ name: "getUser", value: token });
        return {
          data: {
            user: fixture.authUser === undefined
              ? { id: USER_ID }
              : fixture.authUser,
          },
          error: fixture.authError ?? null,
        };
      },
    },
    rpc: async (name, parameters) => {
      calls.push({ name, value: parameters });
      return {
        data: fixture.rpcData ?? [{
          model_id: MODEL_ID,
          model_identifier: "gpt-6-luna",
          provider: "openai",
          max_tokens: 128000,
        }],
        error: fixture.rpcError ?? null,
      };
    },
  };
  const handler = createGetUserAiModelHandler((authorization) => {
    calls.push({ name: "createClient", value: authorization });
    return client;
  });
  return { handler, calls };
}

function request(method = "POST", authorization = "Bearer session-token") {
  return new Request("https://isolated.invalid/get-user-ai-model", {
    method,
    headers: authorization ? { Authorization: authorization } : undefined,
  });
}

Deno.test("refuse une requête sans jeton avant de créer le client", async () => {
  const { handler, calls } = setup();
  const response = await handler(request("POST", ""));
  assertEquals(response.status, 401);
  assertEquals(calls, []);
});

Deno.test("refuse un schéma d’authentification différent de Bearer", async () => {
  const { handler, calls } = setup();
  const response = await handler(request("POST", "Basic opaque"));
  assertEquals(response.status, 401);
  assertEquals(calls, []);
});

Deno.test("vérifie la session puis lie le RPC au seul utilisateur authentifié", async () => {
  const { handler, calls } = setup();
  const response = await handler(request());
  assertEquals(response.status, 200);
  assertEquals(calls, [
    { name: "createClient", value: "Bearer session-token" },
    { name: "getUser", value: "session-token" },
    { name: "get_user_ai_model", value: { p_user_id: USER_ID } },
  ]);
  assertEquals(await response.json(), {
    model_id: MODEL_ID,
    model_identifier: "gpt-6-luna",
    provider: "openai",
    max_tokens: 128000,
    tier_info: "Offre Starter — IA Devisia",
  });
  assertEquals(response.headers.get("cache-control"), "no-store");
});

for (
  const [model_identifier, tier_info] of [
    ["gpt-6-luna", "Offre Starter — IA Devisia"],
    ["gpt-6.1-terra", "Offre Business — IA Devisia"],
    ["gpt-6.2-sol", "Offre Pro — IA Devisia"],
  ]
) {
  Deno.test(`accepte uniquement la route commerciale ${model_identifier}`, async () => {
    const { handler } = setup({
      rpcData: [{
        model_id: MODEL_ID,
        model_identifier,
        provider: "openai",
        max_tokens: 64000,
      }],
    });
    const response = await handler(request("GET"));
    assertEquals(response.status, 200);
    assertEquals((await response.json()).tier_info, tier_info);
  });
}

Deno.test("refuse une session invalide sans appeler le routage", async () => {
  const { handler, calls } = setup({
    authUser: null,
    authError: new Error("invalid"),
  });
  const response = await handler(request());
  assertEquals(response.status, 401);
  assertEquals(calls.map((call) => call.name), ["createClient", "getUser"]);
});

for (
  const [name, rpcData, rpcError] of [
    ["erreur RPC", [], new Error("db")],
    ["aucun routage", [], null],
    ["routage ambigu", [{ model_id: MODEL_ID }, { model_id: MODEL_ID }], null],
    ["ancien fournisseur", [{
      model_id: MODEL_ID,
      model_identifier: "gpt-6-luna",
      provider: "openrouter",
      max_tokens: 64000,
    }], null],
    ["modèle hors matrice", [{
      model_id: MODEL_ID,
      model_identifier: "openai/gpt-4.1",
      provider: "openai",
      max_tokens: 64000,
    }], null],
    ["identifiant invalide", [{
      model_id: "not-a-uuid",
      model_identifier: "gpt-6-luna",
      provider: "openai",
      max_tokens: 64000,
    }], null],
    ["limite invalide", [{
      model_id: MODEL_ID,
      model_identifier: "gpt-6-luna",
      provider: "openai",
      max_tokens: 0,
    }], null],
  ] as const
) {
  Deno.test(`refuse fermé en cas de ${name}`, async () => {
    const { handler } = setup({ rpcData, rpcError });
    const response = await handler(request());
    assertEquals(response.status, 503);
    assertEquals(await response.json(), { error: "Routage IA indisponible" });
  });
}

Deno.test("répond au précontrôle sans authentification", async () => {
  const { handler, calls } = setup();
  const response = await handler(request("OPTIONS", ""));
  assertEquals(response.status, 200);
  assertEquals(calls, []);
});

Deno.test("refuse une méthode non prévue", async () => {
  const { handler, calls } = setup();
  const response = await handler(request("PUT"));
  assertEquals(response.status, 405);
  assertEquals(calls, []);
});

Deno.test("masque une erreur interne de configuration", async () => {
  const handler = createGetUserAiModelHandler(() => {
    throw new Error("private configuration detail");
  });
  const response = await handler(request());
  assertEquals(response.status, 503);
  assertEquals(await response.json(), { error: "Routage IA indisponible" });
});
