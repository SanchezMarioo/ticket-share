import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createClerkAccessTokenProvider } from "@/lib/auth/clerk-access-token";
import { clientEnvSchema } from "@/lib/env";
import { createSupabaseClient } from "@/lib/supabase/client-factory";

describe("integración del token Clerk con Supabase", () => {
  it("no atribuye identidad a una solicitud sin sesión Clerk", async () => {
    let authorizationHeader: string | null = null;
    const accessToken = createClerkAccessTokenProvider(async () => ({
      userId: null,
      getToken: async () => "unexpected-token",
    }));
    const client = createSupabaseClient({
      url: "https://example.supabase.co",
      publishableKey: "sb_publishable_test",
      accessToken,
      fetch: async (_input, init) => {
        authorizationHeader = new Headers(init?.headers).get("Authorization");
        return new Response("[]", {
          status: 200,
          headers: { "Content-Type": "application/json", "Content-Range": "*/0" },
        });
      },
    });

    await client.from("users").select("id");

    assert.equal(authorizationHeader, "Bearer sb_publishable_test");
  });

  it("obtiene el token desde una sesión Clerk verificada en cada solicitud", async () => {
    let sessionReads = 0;
    const accessToken = createClerkAccessTokenProvider(async () => {
      sessionReads += 1;
      return { userId: "user_test123", getToken: async () => "clerk-session-jwt" };
    });

    assert.equal(await accessToken(), "clerk-session-jwt");
    assert.equal(await accessToken(), "clerk-session-jwt");
    assert.equal(sessionReads, 2);
  });

  it("transmite el token sin transformarlo y deja que Supabase valide su firma", async () => {
    let authorizationHeader: string | null = null;
    const client = createSupabaseClient({
      url: "https://example.supabase.co",
      publishableKey: "sb_publishable_test",
      accessToken: async () => "not-a-valid-jwt",
      fetch: async (_input, init) => {
        authorizationHeader = new Headers(init?.headers).get("Authorization");
        return new Response(JSON.stringify({ code: "PGRST301", message: "Invalid JWT" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      },
    });

    const { error } = await client.from("users").select("id");

    assert.equal(authorizationHeader, "Bearer not-a-valid-jwt");
    assert.ok(error);
    assert.equal(error.code, "PGRST301");
  });

  it("propaga errores al obtener el token en vez de degradar silenciosamente", async () => {
    const accessToken = createClerkAccessTokenProvider(async () => ({
      userId: "user_test123",
      getToken: async () => {
        throw new Error("Clerk session token unavailable");
      },
    }));

    await assert.rejects(accessToken(), /Clerk session token unavailable/);
  });

  it("mantiene los secretos fuera del esquema de variables cliente", () => {
    assert.equal("CLERK_SECRET_KEY" in clientEnvSchema.shape, false);
    assert.equal("CLERK_WEBHOOK_SIGNING_SECRET" in clientEnvSchema.shape, false);
    assert.equal("SUPABASE_SERVICE_ROLE_KEY" in clientEnvSchema.shape, false);
  });
});
