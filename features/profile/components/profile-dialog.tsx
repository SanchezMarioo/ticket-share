"use client";

import { Activity, Bell, Loader2, Palette, RefreshCw, SlidersHorizontal, User } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ComandaStamp, TicketDivider } from "@/components/brand/ticket-motifs";
import { ParticipantAvatar } from "@/components/shared/participant-avatar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AuthFeedbackAlert } from "@/features/auth/components/auth-feedback-alert";
import { AuthField } from "@/features/auth/components/auth-field";
import { SignOutButton } from "@/features/auth/components/sign-out-button";
import {
  updateMyPreferencesAction,
  updateMyProfileIdentityAction,
} from "@/features/profile/actions/profile.actions";
import { useCurrentUserProfile } from "@/features/profile/components/current-user-profile-provider";
import {
  ProfileAvatarUploadControls,
  ProfileColorPicker,
} from "@/features/profile/components/profile-avatar-controls";
import { ProfileEmailEditor } from "@/features/profile/components/profile-email-editor";
import {
  SUPPORTED_CURRENCY_OPTIONS,
  SUPPORTED_LOCALE_OPTIONS,
  buildProfileInitials,
  updateProfileIdentitySchema,
  updateUserPreferencesSchema,
  type ParticipantColorToken,
} from "@/features/profile/schemas/profile.schema";
import type {
  FullUserProfile,
  UserPreferencesRecord,
  UserProfileRecord,
} from "@/features/profile/types/profile";
import { cn } from "@/lib/utils";

function formatCentsWithCurrency(cents: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

function PreferenceToggleRow({
  id,
  label,
  description,
  checked,
  disabled,
  onToggle,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onToggle: (next: boolean) => void;
}) {
  return (
    <div className="border-border bg-background/50 flex items-center justify-between gap-4 rounded-xl border p-3.5">
      <div className="min-w-0 space-y-0.5">
        <label htmlFor={id} className="text-foreground block cursor-pointer text-sm font-medium">
          {label}
        </label>
        <p className="text-muted-foreground text-xs leading-relaxed">{description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onToggle(!checked)}
        className={cn(
          "focus-visible:ring-ring relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors outline-none focus-visible:ring-2 disabled:opacity-50",
          checked ? "bg-primary" : "bg-border-strong",
        )}
      >
        <span
          className={cn(
            "pointer-events-none block size-5 rounded-full bg-white shadow-xs transition-transform",
            checked ? "translate-x-5" : "translate-x-0.5",
          )}
        />
      </button>
    </div>
  );
}

function ProfileDialogBody({
  profile,
  refreshProfile,
  applyIdentityUpdate,
  applyPreferencesUpdate,
  onDirtyChange,
}: {
  profile: FullUserProfile;
  refreshProfile: () => Promise<void>;
  applyIdentityUpdate: (user: UserProfileRecord) => void;
  applyPreferencesUpdate: (preferences: UserPreferencesRecord) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [displayName, setDisplayName] = useState(profile.user.displayName);
  const [shortName, setShortName] = useState(profile.user.shortName);
  const [defaultColor, setDefaultColor] = useState<ParticipantColorToken>(
    profile.user.defaultColor,
  );
  const [avatarUrl, setAvatarUrl] = useState<string | null>(profile.user.avatarUrl);
  const [identityErrors, setIdentityErrors] = useState<{
    displayName?: string;
    shortName?: string;
  }>({});
  const [identityFormError, setIdentityFormError] = useState<string | null>(null);
  const [isSavingIdentity, setIsSavingIdentity] = useState(false);

  const [defaultCurrency, setDefaultCurrency] = useState(profile.preferences.defaultCurrency);
  const [locale, setLocale] = useState(profile.preferences.locale);
  const [notifyRoomActivity, setNotifyRoomActivity] = useState(
    profile.preferences.notifyRoomActivity,
  );
  const [notifyParticipantChanges, setNotifyParticipantChanges] = useState(
    profile.preferences.notifyParticipantChanges,
  );
  const [notifyRetentionWarnings, setNotifyRetentionWarnings] = useState(
    profile.preferences.notifyRetentionWarnings,
  );
  const [preferencesFormError, setPreferencesFormError] = useState<string | null>(null);
  const [isSavingPreferences, setIsSavingPreferences] = useState(false);

  const isIdentityDirty = useMemo(
    () =>
      displayName.trim() !== profile.user.displayName ||
      shortName.trim() !== profile.user.shortName ||
      defaultColor !== profile.user.defaultColor ||
      avatarUrl !== profile.user.avatarUrl,
    [avatarUrl, defaultColor, displayName, profile.user, shortName],
  );

  const isPreferencesDirty = useMemo(
    () =>
      defaultCurrency !== profile.preferences.defaultCurrency ||
      locale !== profile.preferences.locale ||
      notifyRoomActivity !== profile.preferences.notifyRoomActivity ||
      notifyParticipantChanges !== profile.preferences.notifyParticipantChanges ||
      notifyRetentionWarnings !== profile.preferences.notifyRetentionWarnings,
    [
      defaultCurrency,
      locale,
      notifyParticipantChanges,
      notifyRetentionWarnings,
      notifyRoomActivity,
      profile.preferences,
    ],
  );

  const updateDirtyBadge = (nextIdentityDirty: boolean, nextPrefsDirty: boolean) => {
    onDirtyChange(nextIdentityDirty || nextPrefsDirty);
  };

  const handleSaveIdentity = async (
    event?: FormEvent<HTMLFormElement>,
    overrideAvatar?: string | null,
  ) => {
    event?.preventDefault();
    if (isSavingIdentity) return;

    setIdentityErrors({});
    setIdentityFormError(null);

    const nextAvatar = overrideAvatar !== undefined ? overrideAvatar : avatarUrl;
    const candidate = {
      displayName: displayName.trim(),
      shortName: shortName.trim(),
      defaultColor,
      avatarUrl: nextAvatar,
    };

    const parsed = updateProfileIdentitySchema.safeParse(candidate);
    if (!parsed.success) {
      const flattened = parsed.error.flatten().fieldErrors;
      setIdentityErrors({
        displayName: flattened.displayName?.[0],
        shortName: flattened.shortName?.[0],
      });
      setIdentityFormError(parsed.error.issues[0]?.message ?? "Revisa los campos del perfil.");
      return;
    }

    setIsSavingIdentity(true);
    try {
      const result = await updateMyProfileIdentityAction(parsed.data);
      if (!result.ok) {
        setIdentityFormError(result.error);
        return;
      }

      applyIdentityUpdate(result.data);
      setDisplayName(result.data.displayName);
      setShortName(result.data.shortName);
      setDefaultColor(result.data.defaultColor);
      setAvatarUrl(result.data.avatarUrl);
      updateDirtyBadge(false, isPreferencesDirty);
      toast.success("Perfil actualizado correctamente.");
    } catch {
      setIdentityFormError("No se pudieron guardar los cambios en el servidor.");
    } finally {
      setIsSavingIdentity(false);
    }
  };

  const handleSavePreferences = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSavingPreferences) return;

    setPreferencesFormError(null);
    const parsed = updateUserPreferencesSchema.safeParse({
      defaultCurrency,
      locale,
      notifyRoomActivity,
      notifyParticipantChanges,
      notifyRetentionWarnings,
    });

    if (!parsed.success) {
      setPreferencesFormError(
        parsed.error.issues[0]?.message ?? "Selecciona preferencias válidas.",
      );
      return;
    }

    setIsSavingPreferences(true);
    try {
      const result = await updateMyPreferencesAction(parsed.data);
      if (!result.ok) {
        setPreferencesFormError(result.error);
        return;
      }

      applyPreferencesUpdate(result.data);
      updateDirtyBadge(isIdentityDirty, false);
      toast.success("Preferencias guardadas.");
    } catch {
      setPreferencesFormError("No se pudieron guardar las preferencias.");
    } finally {
      setIsSavingPreferences(false);
    }
  };

  const previewName = displayName.trim() || profile.user.displayName;
  const previewShort = shortName.trim() || profile.user.shortName;
  const previewInitials = buildProfileInitials(previewShort || previewName);

  const hasAnyStats =
    profile.statistics.roomsHostedCount > 0 ||
    profile.statistics.roomsParticipatedCount > 0 ||
    profile.statistics.roomsFinalizedCount > 0 ||
    profile.statistics.ticketsSharedCount > 0 ||
    profile.currencyStatistics.length > 0;

  return (
    <div className="space-y-5">
      {/* Live Preview Card */}
      <div className="border-border bg-background/70 rounded-xl border p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <ParticipantAvatar
              participant={{
                name: previewName,
                initials: previewInitials,
                color: defaultColor,
                isFinished: false,
                avatarUrl,
              }}
              size="lg"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-display text-foreground truncate text-lg font-bold">
                  {previewName}
                </p>
                <span className="border-border bg-card text-muted-foreground rounded border px-1.5 py-0.5 font-mono text-[11px]">
                  {previewShort}
                </span>
              </div>
              <p className="text-muted-foreground truncate text-xs">{profile.user.email}</p>
            </div>
          </div>
          {(isIdentityDirty || isPreferencesDirty) && (
            <ComandaStamp label="Cambios sin guardar" tone="warning" />
          )}
        </div>
        <TicketDivider notchBgClass="bg-card" className="my-3" />
        <p className="text-muted-foreground font-mono text-[11px]">
          Identidad sincronizada con Clerk · Protegida por RLS
        </p>
      </div>

      <Tabs defaultValue="personal" className="w-full">
        <TabsList className="grid h-auto w-full grid-cols-2 gap-1 p-1 sm:grid-cols-4">
          <TabsTrigger value="personal" className="cursor-pointer gap-1.5 py-1.5 text-xs">
            <User className="size-3.5" aria-hidden="true" />
            <span>Personal</span>
          </TabsTrigger>
          <TabsTrigger value="identity" className="cursor-pointer gap-1.5 py-1.5 text-xs">
            <Palette className="size-3.5" aria-hidden="true" />
            <span>Identidad</span>
          </TabsTrigger>
          <TabsTrigger value="preferences" className="cursor-pointer gap-1.5 py-1.5 text-xs">
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            <span>Preferencias</span>
          </TabsTrigger>
          <TabsTrigger value="activity" className="cursor-pointer gap-1.5 py-1.5 text-xs">
            <Activity className="size-3.5" aria-hidden="true" />
            <span>Actividad</span>
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Personal Info */}
        <TabsContent value="personal" className="mt-4 space-y-4">
          <form onSubmit={(e) => void handleSaveIdentity(e)} noValidate className="space-y-4">
            {identityFormError && <AuthFeedbackAlert tone="error" message={identityFormError} />}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <AuthField
                name="displayName"
                label="Nombre para mostrar"
                value={displayName}
                onChange={(val) => {
                  setDisplayName(val);
                  updateDirtyBadge(
                    val.trim() !== profile.user.displayName ||
                      shortName.trim() !== profile.user.shortName ||
                      defaultColor !== profile.user.defaultColor ||
                      avatarUrl !== profile.user.avatarUrl,
                    isPreferencesDirty,
                  );
                }}
                maxLength={80}
                placeholder="Tu nombre completo"
                helperText="Visible para los miembros de tus salas (1–80 caracteres)."
                error={identityErrors.displayName}
                disabled={isSavingIdentity}
                required
              />

              <AuthField
                name="shortName"
                label="Nombre corto"
                value={shortName}
                onChange={(val) => {
                  setShortName(val);
                  updateDirtyBadge(
                    displayName.trim() !== profile.user.displayName ||
                      val.trim() !== profile.user.shortName ||
                      defaultColor !== profile.user.defaultColor ||
                      avatarUrl !== profile.user.avatarUrl,
                    isPreferencesDirty,
                  );
                }}
                maxLength={24}
                placeholder="Alias corto"
                helperText="Etiqueta breve en tickets y móvil (1–24 caracteres)."
                error={identityErrors.shortName}
                disabled={isSavingIdentity}
                required
              />
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={isSavingIdentity || !isIdentityDirty}
                className="h-10 w-full cursor-pointer font-semibold sm:w-auto"
              >
                {isSavingIdentity ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    <span>Guardando...</span>
                  </span>
                ) : (
                  "Guardar nombres"
                )}
              </Button>
            </div>
          </form>

          <ProfileEmailEditor currentEmail={profile.user.email} onEmailSynced={refreshProfile} />
        </TabsContent>

        {/* Tab 2: Visual Identity */}
        <TabsContent value="identity" className="mt-4 space-y-4">
          {identityFormError && <AuthFeedbackAlert tone="error" message={identityFormError} />}

          <div className="border-border bg-background/50 space-y-3 rounded-xl border p-4">
            <p className="text-foreground text-sm font-medium">Imagen de avatar</p>
            <p className="text-muted-foreground text-xs">
              Sube una foto JPG, PNG o WEBP (máx. 5 MB) gestionada en Clerk, o usa tus iniciales con
              tu color identificativo.
            </p>

            <ProfileAvatarUploadControls
              hasAvatar={Boolean(avatarUrl)}
              disabled={isSavingIdentity}
              onAvatarUpdated={async (nextUrl) => {
                setAvatarUrl(nextUrl);
                await handleSaveIdentity(undefined, nextUrl);
              }}
            />
          </div>

          <ProfileColorPicker
            value={defaultColor}
            onChange={(nextColor) => {
              setDefaultColor(nextColor);
              updateDirtyBadge(
                displayName.trim() !== profile.user.displayName ||
                  shortName.trim() !== profile.user.shortName ||
                  nextColor !== profile.user.defaultColor ||
                  avatarUrl !== profile.user.avatarUrl,
                isPreferencesDirty,
              );
            }}
            disabled={isSavingIdentity}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={isSavingIdentity || !isIdentityDirty}
              onClick={() => void handleSaveIdentity()}
              className="h-10 w-full cursor-pointer font-semibold sm:w-auto"
            >
              {isSavingIdentity ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>Guardando...</span>
                </span>
              ) : (
                "Guardar identidad visual"
              )}
            </Button>
          </div>
        </TabsContent>

        {/* Tab 3: Preferences */}
        <TabsContent value="preferences" className="mt-4">
          <form onSubmit={(e) => void handleSavePreferences(e)} noValidate className="space-y-4">
            {preferencesFormError && (
              <AuthFeedbackAlert tone="error" message={preferencesFormError} />
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="pref-currency" className="text-foreground text-sm font-medium">
                  Divisa predeterminada
                </label>
                <Select
                  value={defaultCurrency}
                  onValueChange={(nextCurrency) => {
                    setDefaultCurrency(nextCurrency);
                    updateDirtyBadge(
                      isIdentityDirty,
                      nextCurrency !== profile.preferences.defaultCurrency ||
                        locale !== profile.preferences.locale ||
                        notifyRoomActivity !== profile.preferences.notifyRoomActivity ||
                        notifyParticipantChanges !== profile.preferences.notifyParticipantChanges ||
                        notifyRetentionWarnings !== profile.preferences.notifyRetentionWarnings,
                    );
                  }}
                  disabled={isSavingPreferences}
                >
                  <SelectTrigger id="pref-currency" className="bg-background/50 h-10 w-full">
                    <SelectValue placeholder="Selecciona divisa" />
                  </SelectTrigger>
                  <SelectContent>
                    {SUPPORTED_CURRENCY_OPTIONS.map((item) => (
                      <SelectItem key={item.code} value={item.code}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="pref-locale" className="text-foreground text-sm font-medium">
                  Idioma y formato regional
                </label>
                <Select
                  value={locale}
                  onValueChange={(nextLocale) => {
                    setLocale(nextLocale);
                    updateDirtyBadge(
                      isIdentityDirty,
                      defaultCurrency !== profile.preferences.defaultCurrency ||
                        nextLocale !== profile.preferences.locale ||
                        notifyRoomActivity !== profile.preferences.notifyRoomActivity ||
                        notifyParticipantChanges !== profile.preferences.notifyParticipantChanges ||
                        notifyRetentionWarnings !== profile.preferences.notifyRetentionWarnings,
                    );
                  }}
                  disabled={isSavingPreferences}
                >
                  <SelectTrigger id="pref-locale" className="bg-background/50 h-10 w-full">
                    <SelectValue placeholder="Selecciona idioma" />
                  </SelectTrigger>
                  <SelectContent>
                    {SUPPORTED_LOCALE_OPTIONS.map((item) => (
                      <SelectItem key={item.code} value={item.code}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <p className="text-foreground flex items-center gap-1.5 text-sm font-medium">
                <Bell className="text-muted-foreground size-3.5" aria-hidden="true" />
                <span>Notificaciones</span>
              </p>

              <PreferenceToggleRow
                id="pref-notify-room"
                label="Actividad en salas y tickets"
                description="Avisos cuando se añaden tickets o cambian asignaciones."
                checked={notifyRoomActivity}
                disabled={isSavingPreferences}
                onToggle={(next) => {
                  setNotifyRoomActivity(next);
                  updateDirtyBadge(
                    isIdentityDirty,
                    defaultCurrency !== profile.preferences.defaultCurrency ||
                      locale !== profile.preferences.locale ||
                      next !== profile.preferences.notifyRoomActivity ||
                      notifyParticipantChanges !== profile.preferences.notifyParticipantChanges ||
                      notifyRetentionWarnings !== profile.preferences.notifyRetentionWarnings,
                  );
                }}
              />

              <PreferenceToggleRow
                id="pref-notify-participants"
                label="Cambios de participantes"
                description="Altas, salidas o confirmaciones de otros miembros."
                checked={notifyParticipantChanges}
                disabled={isSavingPreferences}
                onToggle={(next) => {
                  setNotifyParticipantChanges(next);
                  updateDirtyBadge(
                    isIdentityDirty,
                    defaultCurrency !== profile.preferences.defaultCurrency ||
                      locale !== profile.preferences.locale ||
                      notifyRoomActivity !== profile.preferences.notifyRoomActivity ||
                      next !== profile.preferences.notifyParticipantChanges ||
                      notifyRetentionWarnings !== profile.preferences.notifyRetentionWarnings,
                  );
                }}
              />

              <PreferenceToggleRow
                id="pref-notify-retention"
                label="Avisos de caducidad de salas"
                description="Recordatorios previos al borrado automático de 30 o 90 días."
                checked={notifyRetentionWarnings}
                disabled={isSavingPreferences}
                onToggle={(next) => {
                  setNotifyRetentionWarnings(next);
                  updateDirtyBadge(
                    isIdentityDirty,
                    defaultCurrency !== profile.preferences.defaultCurrency ||
                      locale !== profile.preferences.locale ||
                      notifyRoomActivity !== profile.preferences.notifyRoomActivity ||
                      notifyParticipantChanges !== profile.preferences.notifyParticipantChanges ||
                      next !== profile.preferences.notifyRetentionWarnings,
                  );
                }}
              />
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={isSavingPreferences || !isPreferencesDirty}
                className="h-10 w-full cursor-pointer font-semibold sm:w-auto"
              >
                {isSavingPreferences ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    <span>Guardando...</span>
                  </span>
                ) : (
                  "Guardar preferencias"
                )}
              </Button>
            </div>
          </form>
        </TabsContent>

        {/* Tab 4: Activity */}
        <TabsContent value="activity" className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="border-border bg-background/60 rounded-xl border p-3">
              <p className="text-muted-foreground font-mono text-[10px] uppercase">Salas creadas</p>
              <p className="font-display tabular-amount text-foreground mt-1 text-2xl font-bold">
                {profile.statistics.roomsHostedCount}
              </p>
            </div>
            <div className="border-border bg-background/60 rounded-xl border p-3">
              <p className="text-muted-foreground font-mono text-[10px] uppercase">
                Participaciones
              </p>
              <p className="font-display tabular-amount text-foreground mt-1 text-2xl font-bold">
                {profile.statistics.roomsParticipatedCount}
              </p>
            </div>
            <div className="border-border bg-background/60 rounded-xl border p-3">
              <p className="text-muted-foreground font-mono text-[10px] uppercase">Finalizadas</p>
              <p className="font-display tabular-amount text-foreground mt-1 text-2xl font-bold">
                {profile.statistics.roomsFinalizedCount}
              </p>
            </div>
            <div className="border-border bg-background/60 rounded-xl border p-3">
              <p className="text-muted-foreground font-mono text-[10px] uppercase">Tickets</p>
              <p className="font-display tabular-amount text-foreground mt-1 text-2xl font-bold">
                {profile.statistics.ticketsSharedCount}
              </p>
            </div>
          </div>

          {profile.currencyStatistics.length > 0 && (
            <div className="border-border bg-background/60 space-y-2 rounded-xl border p-3.5">
              <p className="text-foreground text-xs font-semibold uppercase">
                Resumen acumulado por divisa
              </p>
              <div className="space-y-1.5">
                {profile.currencyStatistics.map((row) => (
                  <div key={row.currency} className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground font-mono">
                      {row.currency} · {row.finalizedRoomsCount} salas cerradas
                    </span>
                    <span className="tabular-amount font-semibold">
                      {formatCentsWithCurrency(
                        row.cumulativeConsumedCents,
                        row.currency,
                        profile.preferences.locale,
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!hasAnyStats && (
            <Alert className="border-border bg-secondary/40">
              <AlertTitle className="text-sm font-semibold">
                Sin actividad registrada todavía
              </AlertTitle>
              <AlertDescription className="text-xs">
                Cuando crees o participes en salas reales de TicketShare, verás aquí tus contadores
                actualizados.
              </AlertDescription>
            </Alert>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

export function ProfileDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { profile, isLoading, error, refreshProfile, applyIdentityUpdate, applyPreferencesUpdate } =
    useCurrentUserProfile();

  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setHasUnsavedChanges(false);
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
            <DialogTitle className="font-display flex items-center gap-2 text-xl font-bold">
              <User className="text-primary size-5" aria-hidden="true" />
              <span>Tu perfil</span>
            </DialogTitle>
            {hasUnsavedChanges ? (
              <ComandaStamp label="Cambios sin guardar" tone="warning" />
            ) : (
              <ComandaStamp label="Cuenta verificada" tone="ink" />
            )}
          </div>
          <DialogDescription>
            Gestiona tu identidad visible en TicketShare, tu correo en Clerk, tus preferencias y tu
            actividad real.
          </DialogDescription>
        </DialogHeader>

        {isLoading && !profile ? (
          <div className="space-y-4 py-2">
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-44 w-full rounded-xl" />
          </div>
        ) : error && !profile ? (
          <Alert variant="destructive" className="border-destructive-border bg-destructive-surface">
            <AlertTitle>No se pudo cargar tu perfil</AlertTitle>
            <AlertDescription className="mt-2 flex flex-col items-start gap-3">
              <span>{error}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void refreshProfile()}
                className="bg-card cursor-pointer gap-1.5"
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                <span>Reintentar</span>
              </Button>
            </AlertDescription>
          </Alert>
        ) : profile ? (
          <ProfileDialogBody
            key={`${profile.user.updatedAt}-${profile.preferences.updatedAt ?? "none"}`}
            profile={profile}
            refreshProfile={refreshProfile}
            applyIdentityUpdate={applyIdentityUpdate}
            applyPreferencesUpdate={applyPreferencesUpdate}
            onDirtyChange={setHasUnsavedChanges}
          />
        ) : null}

        <DialogFooter className="border-border flex-col gap-2 border-t border-dashed pt-4 sm:flex-row sm:justify-between">
          <SignOutButton
            variant="outline"
            onSignedOut={() => onOpenChange(false)}
            className="w-full sm:w-auto"
          />
          <Button
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
            className="w-full cursor-pointer sm:w-auto"
          >
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
