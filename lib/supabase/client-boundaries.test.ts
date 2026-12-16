import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const serverClientSource = readFileSync(new URL("./server.ts", import.meta.url), "utf8");
const browserClientSource = readFileSync(new URL("./browser.ts", import.meta.url), "utf8");

describe("separación de clientes Supabase", () => {
  it("marca el cliente servidor como server-only y usa la sesión de Clerk del servidor", () => {
    assert.match(serverClientSource, /import ["']server-only["']/);
    assert.match(serverClientSource, /@clerk\/nextjs\/server/);
    assert.doesNotMatch(serverClientSource, /SUPABASE_SERVICE_ROLE_KEY/);
  });

  it("marca el cliente navegador como client-only y no incluye claves privadas", () => {
    assert.match(browserClientSource, /["']use client["']/);
    assert.match(browserClientSource, /import ["']client-only["']/);
    assert.match(browserClientSource, /@clerk\/nextjs["']/);
    assert.doesNotMatch(browserClientSource, /CLERK_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY/);
  });
});
