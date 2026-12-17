import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { ProfileRepository } from "@/features/profile/repositories/profile-repository";
import {
  buildProfileInitials,
  updateProfileIdentitySchema,
  updateUserPreferencesSchema,
} from "@/features/profile/schemas/profile.schema";
import {
  getMyFullProfile,
  updateMyProfileIdentity,
  updateMyUserPreferences,
  type ProfileServiceDeps,
} from "@/features/profile/services/profile-service";
import type { FullUserProfile } from "@/features/profile/types/profile";

function createInMemoryProfileState(): FullUserProfile {
  return {
    user: {
      id: "a5567219-5376-44b5-b4d6-14726f5afa1d",
      clerkUserId: "user_3NbTyUJoQULH02yZnRF5NFgdMrK",
      email: "ticketshare+clerk_test@example.com",
      displayName: "TicketShare TestUser",
      shortName: "TicketShare",
      avatarUrl: null,
      defaultColor: "cobalt",
      createdAt: "2026-12-17T12:00:00.000Z",
      updatedAt: "2026-12-17T12:00:00.000Z",
    },
    preferences: {
      defaultCurrency: "EUR",
      locale: "es-ES",
      notifyRoomActivity: true,
      notifyParticipantChanges: true,
      notifyRetentionWarnings: true,
      updatedAt: "2026-12-17T12:00:00.000Z",
    },
    statistics: {
      roomsHostedCount: 0,
      roomsParticipatedCount: 0,
      roomsFinalizedCount: 0,
      ticketsSharedCount: 0,
      updatedAt: "2026-12-17T12:00:00.000Z",
    },
    currencyStatistics: [],
  };
}

function createFakeDeps(
  state: FullUserProfile,
  authenticatedUserId: string | null = state.user.id,
): ProfileServiceDeps {
  const repo: ProfileRepository = {
    async getProfileByInternalId(internalUserId) {
      if (internalUserId !== state.user.id) {
        throw new Error("Acceso denegado por RLS");
      }
      return structuredClone(state);
    },
    async updateIdentity(internalUserId, input) {
      if (internalUserId !== state.user.id) {
        throw new Error("Acceso denegado por RLS");
      }
      state.user = {
        ...state.user,
        displayName: input.displayName,
        shortName: input.shortName,
        defaultColor: input.defaultColor,
        ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
        updatedAt: new Date().toISOString(),
      };
      return structuredClone(state.user);
    },
    async upsertPreferences(internalUserId, input) {
      if (internalUserId !== state.user.id) {
        throw new Error("Acceso denegado por RLS");
      }
      state.preferences = {
        defaultCurrency: input.defaultCurrency,
        locale: input.locale,
        notifyRoomActivity: input.notifyRoomActivity,
        notifyParticipantChanges: input.notifyParticipantChanges,
        notifyRetentionWarnings: input.notifyRetentionWarnings,
        updatedAt: new Date().toISOString(),
      };
      return structuredClone(state.preferences);
    },
  };

  return {
    getContext: async () => (authenticatedUserId ? { internalUserId: authenticatedUserId } : null),
    repo,
  };
}

describe("Gestión real del perfil de usuario", () => {
  it("recupera los datos completos del usuario autenticado y rechaza solicitudes sin sesión", async () => {
    const state = createInMemoryProfileState();

    const unauth = await getMyFullProfile(createFakeDeps(state, null));
    assert.equal(unauth.ok, false);

    const loaded = await getMyFullProfile(createFakeDeps(state));
    assert.equal(loaded.ok, true);
    if (loaded.ok) {
      assert.equal(loaded.data.user.clerkUserId, "user_3NbTyUJoQULH02yZnRF5NFgdMrK");
      assert.equal(loaded.data.user.defaultColor, "cobalt");
      assert.equal(loaded.data.preferences.defaultCurrency, "EUR");
      assert.equal(loaded.data.statistics.roomsHostedCount, 0);
    }
  });

  it("modifica nombres, color identificativo y avatar y persiste tras recargar", async () => {
    const state = createInMemoryProfileState();
    const deps = createFakeDeps(state);

    const updated = await updateMyProfileIdentity(
      {
        displayName: "Lucía Navarro",
        shortName: "Lucía",
        defaultColor: "olive",
        avatarUrl: "https://img.clerk.com/avatar-lucia.png",
      },
      deps,
    );

    assert.equal(updated.ok, true);

    const reloaded = await getMyFullProfile(deps);
    assert.equal(reloaded.ok, true);
    if (reloaded.ok) {
      assert.equal(reloaded.data.user.displayName, "Lucía Navarro");
      assert.equal(reloaded.data.user.shortName, "Lucía");
      assert.equal(reloaded.data.user.defaultColor, "olive");
      assert.equal(reloaded.data.user.avatarUrl, "https://img.clerk.com/avatar-lucia.png");
    }

    const clearedAvatar = await updateMyProfileIdentity(
      {
        displayName: "Lucía Navarro",
        shortName: "Lucía",
        defaultColor: "olive",
        avatarUrl: null,
      },
      deps,
    );
    assert.equal(clearedAvatar.ok, true);
    if (clearedAvatar.ok) {
      assert.equal(clearedAvatar.data.avatarUrl, null);
    }
  });

  it("actualiza preferencias reales sin permitir campos ficticios", async () => {
    const state = createInMemoryProfileState();
    const deps = createFakeDeps(state);

    const okRes = await updateMyUserPreferences(
      {
        defaultCurrency: "usd",
        locale: "en-US",
        notifyRoomActivity: false,
        notifyParticipantChanges: true,
        notifyRetentionWarnings: false,
      },
      deps,
    );

    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      assert.equal(okRes.data.defaultCurrency, "USD");
      assert.equal(okRes.data.notifyRoomActivity, false);
    }

    const extraField = updateUserPreferencesSchema.safeParse({
      defaultCurrency: "EUR",
      locale: "es-ES",
      notifyRoomActivity: true,
      notifyParticipantChanges: true,
      notifyRetentionWarnings: true,
      themeMode: "dark",
    });
    assert.equal(extraField.success, false);
  });

  it("rechaza modificaciones no autorizadas, valores inválidos y campos sensibles protegidos", async () => {
    const state = createInMemoryProfileState();

    const unauthUpdate = await updateMyProfileIdentity(
      {
        displayName: "Otro",
        shortName: "Otro",
        defaultColor: "teal",
      },
      createFakeDeps(state, null),
    );
    assert.equal(unauthUpdate.ok, false);

    // Intento de modificar perfil ajeno bloqueado por RLS/contexto
    const crossUserUpdate = await updateMyProfileIdentity(
      {
        displayName: "Intruso",
        shortName: "Intruso",
        defaultColor: "rose",
      },
      createFakeDeps(state, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"),
    );
    assert.equal(crossUserUpdate.ok, false);

    // Campos sensibles protegidos rechazados por esquema estricto
    for (const protectedPayload of [
      {
        displayName: "Ok",
        shortName: "Ok",
        defaultColor: "cobalt",
        clerk_user_id: "user_Hack999",
      },
      {
        displayName: "Ok",
        shortName: "Ok",
        defaultColor: "cobalt",
        email: "hacked@example.com",
      },
      {
        displayName: "Ok",
        shortName: "Ok",
        defaultColor: "cobalt",
        deleted_at: null,
      },
      {
        displayName: "Ok",
        shortName: "Ok",
        defaultColor: "cobalt",
        anonymized_at: null,
      },
    ]) {
      const parsed = updateProfileIdentitySchema.safeParse(protectedPayload);
      assert.equal(parsed.success, false);
    }

    // URL de avatar no HTTPS ni color fuera de enum rechazados
    assert.equal(
      updateProfileIdentitySchema.safeParse({
        displayName: "Nombre válido",
        shortName: "Alias",
        defaultColor: "neon_pink",
      }).success,
      false,
    );
    assert.equal(
      updateProfileIdentitySchema.safeParse({
        displayName: "Nombre válido",
        shortName: "Alias",
        defaultColor: "cobalt",
        avatarUrl: "http://insecure.example/avatar.png",
      }).success,
      false,
    );
  });

  it("verifica estados de carga/error y ausencia de datos de demostración en perfil y shell", () => {
    const profileDialogSource = readFileSync(
      new URL("../components/profile-dialog.tsx", import.meta.url),
      "utf8",
    );
    const shellSource = readFileSync(
      new URL("../../../components/layout/workspace-shell.tsx", import.meta.url),
      "utf8",
    );
    const dialogsSource = readFileSync(
      new URL("../../../components/layout/workspace-dialogs.tsx", import.meta.url),
      "utf8",
    );
    const emailEditorSource = readFileSync(
      new URL("../components/profile-email-editor.tsx", import.meta.url),
      "utf8",
    );

    assert.match(profileDialogSource, /Skeleton/);
    assert.match(profileDialogSource, /Reintentar/);
    assert.match(profileDialogSource, /Cambios sin guardar/);
    assert.match(profileDialogSource, /Sin actividad registrada/);
    assert.match(emailEditorSource, /useReverification/);
    assert.match(emailEditorSource, /attemptVerification/);

    for (const src of [profileDialogSource, shellSource, dialogsSource]) {
      assert.doesNotMatch(src, /Mario Gómez|mariog|COMENSAL · DEMO|Autenticación pendiente/);
    }

    assert.equal(buildProfileInitials("TicketShare TestUser"), "TT");
  });
});
