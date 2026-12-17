import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  PASSWORD_MIN_LENGTH,
  forgotPasswordRequestSchema,
  forgotPasswordResetSchema,
  signInSchema,
  signUpSchema,
  verifyCodeSchema,
} from "@/features/auth/schemas/auth-forms.schema";
import { isNetworkAuthError, mapAuthError } from "@/features/auth/services/auth-errors";
import {
  isAuthRoutePath,
  isPrivateAppPath,
  isPublicWebhookPath,
  sanitizePostAuthRedirect,
} from "@/features/auth/services/auth-routes";
import { resolveOrSyncInternalUserId } from "@/features/auth/services/server-auth-core";
import { syncAuthenticatedSessionUser } from "@/features/auth/services/sync-client";

const signInSource = readFileSync(
  new URL("../components/sign-in-form.tsx", import.meta.url),
  "utf8",
);
const signUpSource = readFileSync(
  new URL("../components/sign-up-form.tsx", import.meta.url),
  "utf8",
);
const verifyEmailSource = readFileSync(
  new URL("../components/verify-email-form.tsx", import.meta.url),
  "utf8",
);
const forgotPasswordSource = readFileSync(
  new URL("../components/forgot-password-form.tsx", import.meta.url),
  "utf8",
);
const signOutSource = readFileSync(
  new URL("../components/sign-out-button.tsx", import.meta.url),
  "utf8",
);
const authFieldSource = readFileSync(
  new URL("../components/auth-field.tsx", import.meta.url),
  "utf8",
);
const proxySource = readFileSync(new URL("../../../proxy.ts", import.meta.url), "utf8");
const dashboardPageSource = readFileSync(
  new URL("../../../app/(workspace)/dashboard/page.tsx", import.meta.url),
  "utf8",
);

describe("Registro: validación, errores Clerk, verificación email, JIT y doble envío", () => {
  it("valida email, contraseña mínima de 15 caracteres y confirmación", () => {
    assert.equal(PASSWORD_MIN_LENGTH, 15);

    const badEmail = signUpSchema.safeParse({
      email: "invalido",
      password: "una-contrasena-muy-segura-123",
      confirmPassword: "una-contrasena-muy-segura-123",
    });
    assert.equal(badEmail.success, false);

    const shortPw = signUpSchema.safeParse({
      email: "persona@example.com",
      password: "corta-1234",
      confirmPassword: "corta-1234",
    });
    assert.equal(shortPw.success, false);

    const mismatch = signUpSchema.safeParse({
      email: "persona@example.com",
      password: "contrasena-larga-12345",
      confirmPassword: "otra-contrasena-larga-123",
    });
    assert.equal(mismatch.success, false);

    const valid = signUpSchema.safeParse({
      email: "persona@example.com",
      password: "contrasena-larga-12345",
      confirmPassword: "contrasena-larga-12345",
    });
    assert.equal(valid.success, true);
  });

  it("valida código de verificación numérico de 6 dígitos", () => {
    assert.equal(verifyCodeSchema.safeParse({ code: "12345" }).success, false);
    assert.equal(verifyCodeSchema.safeParse({ code: "12ab56" }).success, false);
    assert.equal(verifyCodeSchema.safeParse({ code: "123456" }).success, true);
  });

  it("traduce errores de Clerk en registro y verificación sin filtrar internos", () => {
    const exists = mapAuthError({ code: "form_identifier_exists" }, "sign_up");
    assert.match(exists.message, /Ya existe una cuenta/i);

    const pwned = mapAuthError({ code: "form_password_pwned" }, "sign_up");
    assert.match(pwned.message, /filtraciones/i);

    const badCode = mapAuthError({ code: "form_code_incorrect" }, "verify_email");
    assert.match(badCode.message, /no es correcto/i);

    const expired = mapAuthError({ code: "verification_expired" }, "verify_email");
    assert.match(expired.message, /caducado/i);
  });

  it("sincroniza usuario JIT tras registro sin enviar identificadores desde cliente", async () => {
    let capturedBody: string | undefined;
    const result = await syncAuthenticatedSessionUser(async (_input, init) => {
      capturedBody = typeof init?.body === "string" ? init.body : undefined;
      return new Response(
        JSON.stringify({ status: "synced", userId: "a5567219-5376-44b5-b4d6-14726f5afa1d" }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    assert.deepEqual(result, { ok: true, userId: "a5567219-5376-44b5-b4d6-14726f5afa1d" });
    assert.equal(capturedBody, undefined);
  });

  it("evita doble envío en formularios de registro y verificación y enlaza accesibilidad", () => {
    assert.match(signUpSource, /if \(isBusy\) return;/);
    assert.match(signUpSource, /signUp\.verifications\.sendEmailCode/);
    assert.match(verifyEmailSource, /if \(isBusy\) return;/);
    assert.match(verifyEmailSource, /signUp\.verifications\.verifyEmailCode/);
    assert.match(authFieldSource, /aria-invalid/);
    assert.match(authFieldSource, /aria-describedby/);
  });
});

describe("Inicio de sesión: credenciales, MFA, sesión existente y errores OAuth", () => {
  it("valida credenciales de acceso y no distingue correo inexistente vs contraseña incorrecta", () => {
    assert.equal(signInSchema.safeParse({ email: "", password: "x" }).success, false);
    assert.equal(
      signInSchema.safeParse({ email: "ok@example.com", password: "secret" }).success,
      true,
    );

    const wrongPw = mapAuthError({ code: "form_password_incorrect" }, "sign_in");
    const unknownEmail = mapAuthError({ code: "form_identifier_not_found" }, "sign_in");
    assert.equal(wrongPw.message, unknownEmail.message);

    const locked = mapAuthError({ code: "user_locked" }, "sign_in");
    assert.equal(locked.kind, "account_unavailable");
  });

  it("contempla verificación pendiente, MFA, sesión existente y errores OAuth", () => {
    assert.match(signInSource, /needs_first_factor/);
    assert.match(signInSource, /needs_second_factor/);
    assert.match(signInSource, /needs_client_trust/);
    assert.match(signInSource, /existingSession/);

    const oauthErr = mapAuthError({ code: "oauth_access_denied" }, "oauth");
    assert.equal(oauthErr.kind, "oauth");
    assert.match(oauthErr.message, /proveedor externo/i);
  });
});

describe("Recuperación de contraseña: privacidad, código, cambio y errores de red", () => {
  it("valida solicitud, código y nueva contraseña mínima de 15 caracteres", () => {
    assert.equal(forgotPasswordRequestSchema.safeParse({ email: "mal" }).success, false);
    assert.equal(
      forgotPasswordRequestSchema.safeParse({ email: "user@example.com" }).success,
      true,
    );

    assert.equal(
      forgotPasswordResetSchema.safeParse({
        code: "123456",
        newPassword: "corta",
        confirmPassword: "corta",
      }).success,
      false,
    );

    assert.equal(
      forgotPasswordResetSchema.safeParse({
        code: "123456",
        newPassword: "nueva-contrasena-segura-123",
        confirmPassword: "nueva-contrasena-segura-123",
      }).success,
      true,
    );
  });

  it("nunca revela en recuperación si el correo está registrado y detecta errores de red", () => {
    const notFoundRecovery = mapAuthError({ code: "form_identifier_not_found" }, "forgot_password");
    assert.doesNotMatch(notFoundRecovery.message, /no existe|no registrado|no encontrado/i);

    assert.equal(isNetworkAuthError(new TypeError("Failed to fetch")), true);
    assert.equal(isNetworkAuthError({ status: 503 }), true);

    const netErr = mapAuthError(new TypeError("Failed to fetch"), "forgot_password");
    assert.equal(netErr.kind, "network");

    assert.match(forgotPasswordSource, /resetPasswordEmailCode\.sendCode/);
    assert.match(forgotPasswordSource, /resetPasswordEmailCode\.verifyCode/);
    assert.match(forgotPasswordSource, /resetPasswordEmailCode\.submitPassword/);
  });
});

describe("Sesiones, rutas protegidas, cierre de sesión e identidad interna", () => {
  it("clasifica correctamente rutas privadas, públicas de auth y webhooks", () => {
    assert.equal(isPrivateAppPath("/dashboard"), true);
    assert.equal(isPrivateAppPath("/rooms/cena-viernes"), true);
    assert.equal(isPrivateAppPath("/sign-in"), false);
    assert.equal(isPublicWebhookPath("/api/webhooks/clerk"), true);
    assert.equal(isAuthRoutePath("/sign-in"), true);
    assert.equal(isAuthRoutePath("/forgot-password"), true);
    assert.equal(sanitizePostAuthRedirect("https://evil.example"), "/dashboard");
    assert.equal(sanitizePostAuthRedirect("/sign-in"), "/dashboard");
    assert.equal(sanitizePostAuthRedirect("/rooms/cena-viernes"), "/rooms/cena-viernes");
  });

  it("reutiliza identidad interna existente sin redundancia JIT y bloquea cuentas eliminadas", async () => {
    let syncCalled = false;
    const existing = await resolveOrSyncInternalUserId({
      findActiveInternalUserId: async () => "a5567219-5376-44b5-b4d6-14726f5afa1d",
      syncCurrentUser: async () => {
        syncCalled = true;
        return { status: "synced", userId: "should-not-happen" };
      },
    });
    assert.equal(existing, "a5567219-5376-44b5-b4d6-14726f5afa1d");
    assert.equal(syncCalled, false);

    // Primera entrada cuando aún no existe fila en public.users -> dispara JIT
    const firstJoin = await resolveOrSyncInternalUserId({
      findActiveInternalUserId: async () => null,
      syncCurrentUser: async () => ({
        status: "synced",
        userId: "82ff72f3-a416-4235-9227-d7c9cc76637c",
      }),
    });
    assert.equal(firstJoin, "82ff72f3-a416-4235-9227-d7c9cc76637c");

    // Cuenta eliminada sin identidad interna activa -> sync rechazado
    await assert.rejects(
      resolveOrSyncInternalUserId({
        findActiveInternalUserId: async () => null,
        syncCurrentUser: async () => {
          throw new Error("Cannot synchronize deleted user account");
        },
      }),
    );

    const rejectedClient = await syncAuthenticatedSessionUser(
      async () => new Response(JSON.stringify({ error: "Account unavailable" }), { status: 403 }),
    );
    assert.equal(rejectedClient.ok, false);
    if (!rejectedClient.ok) {
      assert.equal(rejectedClient.kind, "account_unavailable");
    }
  });

  it("verifica protección en proxy.ts, páginas privadas y cierre de sesión con clerk.signOut", () => {
    assert.match(proxySource, /isPublicWebhookPath/);
    assert.match(proxySource, /isPrivateAppPath/);
    assert.match(proxySource, /\/sign-in/);
    assert.match(dashboardPageSource, /ProtectedWorkspacePage/);
    assert.match(signOutSource, /clerk\.signOut/);
  });
});
