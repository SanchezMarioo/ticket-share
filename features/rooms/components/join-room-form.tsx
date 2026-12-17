"use client";

import { useAuth } from "@clerk/nextjs";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, KeyRound, Lock, LogIn, ShieldCheck, UserCheck, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { TurnstileWidget } from "@/components/shared/turnstile-widget";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useOptionalWorkspaceDashboard } from "@/features/dashboard/components/workspace-dashboard-provider";
import type { TicketParticipationScope } from "@/features/participants/types/participant";
import {
  PARTICIPANT_COLOR_OPTIONS,
  type ParticipantColorToken,
} from "@/features/profile/schemas/profile.schema";
import {
  joinRoomAction,
  joinRoomAsGuestAction,
  resolvePublicRoomEntryAction,
} from "@/features/rooms/actions/room.actions";
import { parseJoinTargetInput, type ParsedJoinTarget } from "@/features/rooms/services/join-target";
import type { PublicRoomEntryResolved } from "@/features/rooms/types/room-domain";
import { getClientEnv } from "@/lib/env";
import { cn } from "@/lib/utils";

interface JoinRoomFormProps {
  initialCode?: string;
  initialToken?: string;
  initialRoomId?: string;
  onJoined?: () => void;
  onCancel?: () => void;
  submitLabel?: string;
}

const COLOR_SWATCH_CLASS: Record<ParticipantColorToken, string> = {
  teal: "bg-[var(--participant-teal)]",
  cobalt: "bg-[var(--participant-cobalt)]",
  ochre: "bg-[var(--participant-ochre)]",
  plum: "bg-[var(--participant-plum)]",
  rose: "bg-[var(--participant-rose)]",
  cyan: "bg-[var(--participant-cyan)]",
  olive: "bg-[var(--participant-olive)]",
  indigo: "bg-[var(--participant-indigo)]",
};

function getInitialEntryText({
  initialToken,
  initialCode,
  initialRoomId,
}: Pick<JoinRoomFormProps, "initialToken" | "initialCode" | "initialRoomId">): string {
  if (initialToken) return initialToken;
  if (initialCode) return initialCode;
  if (initialRoomId) return initialRoomId;
  return "";
}

function buildReturnJoinHref(target: ParsedJoinTarget | null): string {
  if (!target) return "/rooms/join";
  if ("roomCode" in target) {
    return `/rooms/join?code=${encodeURIComponent(target.roomCode)}`;
  }
  if ("invitationToken" in target) {
    return `/rooms/join?token=${encodeURIComponent(target.invitationToken)}`;
  }
  return `/rooms/join?room=${encodeURIComponent(target.roomId)}`;
}

function JoinRoomFormContent({
  isSignedIn,
  isAuthLoaded,
  initialCode,
  initialToken,
  initialRoomId,
  onJoined,
  onCancel,
  submitLabel = "Entrar en la sala",
}: JoinRoomFormProps & { isSignedIn: boolean; isAuthLoaded: boolean }) {
  const router = useRouter();
  const dashboardCtx = useOptionalWorkspaceDashboard();

  const [entryText, setEntryText] = useState(() =>
    getInitialEntryText({ initialToken, initialCode, initialRoomId }),
  );
  const [pinSecret, setPinSecret] = useState("");
  const [requiresPin, setRequiresPin] = useState(false);
  const [ticketScope, setTicketScope] =
    useState<TicketParticipationScope>("all_existing_and_future");
  const [publicResolution, setPublicResolution] = useState<PublicRoomEntryResolved | null>(null);

  // Guest-specific state (only used when !isSignedIn and registrationRequirement === 'opcional')
  const [guestDisplayName, setGuestDisplayName] = useState("");
  const [guestShortName, setGuestShortName] = useState("");
  const [guestColor, setGuestColor] = useState<ParticipantColorToken>("teal");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const autoResolvedRef = useRef(false);
  const errorBannerRef = useRef<HTMLDivElement | null>(null);

  function showFormError(message: string) {
    setErrorMessage(message);
    toast.error(message);
    requestAnimationFrame(() => {
      errorBannerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  const isDevelopment = process.env.NODE_ENV === "development";
  const requiresTurnstile = !isDevelopment;
  const parsedTarget = parseJoinTargetInput(entryText);
  const returnJoinPath = buildReturnJoinHref(parsedTarget);

  useEffect(() => {
    if (autoResolvedRef.current || !isAuthLoaded || isSignedIn || (!initialCode && !initialToken)) {
      return;
    }

    autoResolvedRef.current = true;
    const target = parseJoinTargetInput(initialToken || initialCode || "");
    if (!target || "roomId" in target) {
      return;
    }

    let cancelled = false;
    void resolvePublicRoomEntryAction(target).then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        setErrorMessage(res.error);
        return;
      }
      setPublicResolution(res.data);
      setRequiresPin(res.data.requiresPin);
    });

    return () => {
      cancelled = true;
    };
  }, [initialCode, initialToken, isAuthLoaded, isSignedIn]);

  function handleEntryChange(value: string) {
    setEntryText(value);
    setRequiresPin(false);
    setPinSecret("");
    setPublicResolution(null);
    setErrorMessage(null);
  }

  async function handleRegisteredSubmit(target: ParsedJoinTarget) {
    if (requiresPin && pinSecret.trim().length < 4) {
      setErrorMessage("Introduce el PIN de la sala (mínimo 4 caracteres).");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await joinRoomAction({
        ...target,
        pinSecret: pinSecret.trim() || undefined,
        ticketScope,
      });

      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      const outcome = result.data;
      if (outcome.status === "pin_required") {
        setRequiresPin(true);
        setErrorMessage(null);
        return;
      }

      if (outcome.status === "pin_invalid") {
        setRequiresPin(true);
        const attemptsText =
          typeof outcome.failedAttempts === "number"
            ? ` (intento fallido ${outcome.failedAttempts} de 5)`
            : "";
        setErrorMessage(`PIN incorrecto${attemptsText}. Revisa el código secreto e inténtalo.`);
        return;
      }

      if (outcome.status === "pin_locked") {
        setRequiresPin(true);
        const lockedLabel = outcome.lockedUntil
          ? ` hasta ${new Date(outcome.lockedUntil).toLocaleTimeString("es-ES", {
              hour: "2-digit",
              minute: "2-digit",
            })}`
          : " durante 15 minutos";
        setErrorMessage(`Acceso bloqueado temporalmente por intentos fallidos${lockedLabel}.`);
        return;
      }

      toast.success(
        outcome.alreadyMember ? "Ya formas parte de esta sala" : "Te has unido a la sala",
      );
      if (dashboardCtx) {
        void dashboardCtx.refreshDashboard();
      }
      onJoined?.();
      router.push(`/rooms/${outcome.roomId}`);
      router.refresh();
    } catch {
      setErrorMessage("Error de red al intentar unirte a la sala.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handlePublicPrecheck(target: ParsedJoinTarget) {
    if ("roomId" in target) {
      setErrorMessage(
        "Para entrar sin cuenta utiliza el código de sala o el enlace de invitación completo.",
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await resolvePublicRoomEntryAction(target);
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }
      setPublicResolution(result.data);
      setRequiresPin(result.data.requiresPin);
    } catch {
      setErrorMessage("Error de red al comprobar el acceso de la sala.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleGuestJoinSubmit(target: ParsedJoinTarget) {
    if ("roomId" in target) {
      showFormError("Para unirte como invitado necesitas el código o token de invitación.");
      return;
    }

    if (!guestDisplayName.trim()) {
      showFormError("Introduce tu nombre visible para participar como invitado.");
      return;
    }

    if (requiresPin && pinSecret.trim().length < 4) {
      showFormError("Introduce el PIN de la sala (mínimo 4 caracteres).");
      return;
    }

    if (requiresTurnstile && !turnstileToken) {
      showFormError("Completa la verificación CAPTCHA antes de continuar como invitado.");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await joinRoomAsGuestAction({
        ...target,
        pinSecret: pinSecret.trim() || undefined,
        displayName: guestDisplayName.trim(),
        shortName: (guestShortName.trim() || guestDisplayName.trim().slice(0, 24)).trim(),
        avatarColor: guestColor,
        ticketScope,
        turnstileToken: requiresTurnstile ? (turnstileToken ?? undefined) : undefined,
      });

      if (!result.ok) {
        setErrorMessage(result.error);
        setTurnstileResetKey((prev) => prev + 1);
        return;
      }

      const outcome = result.data;
      if (outcome.status === "pin_invalid") {
        setTurnstileResetKey((prev) => prev + 1);
        const attemptsText =
          typeof outcome.failedAttempts === "number"
            ? ` (intento fallido ${outcome.failedAttempts} de 5)`
            : "";
        setErrorMessage(`PIN incorrecto${attemptsText}. Revisa el código secreto e inténtalo.`);
        return;
      }

      if (outcome.status === "pin_locked") {
        setTurnstileResetKey((prev) => prev + 1);
        const lockedLabel = outcome.lockedUntil
          ? ` hasta ${new Date(outcome.lockedUntil).toLocaleTimeString("es-ES", {
              hour: "2-digit",
              minute: "2-digit",
            })}`
          : " durante 15 minutos";
        setErrorMessage(`Acceso bloqueado temporalmente por intentos fallidos${lockedLabel}.`);
        return;
      }

      toast.success(
        outcome.alreadyMember
          ? "Has recuperado tu acceso como invitado en la sala"
          : "Has entrado en la sala como invitado",
      );
      onJoined?.();
      router.push(`/rooms/${outcome.roomId}`);
      router.refresh();
    } catch {
      setErrorMessage("Error de red al entrar como invitado.");
      setTurnstileResetKey((prev) => prev + 1);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    setErrorMessage(null);

    if (!parsedTarget) {
      setErrorMessage(
        "Introduce un código válido (6-16 caracteres) o pega un enlace o token de invitación.",
      );
      return;
    }

    if (isSignedIn) {
      await handleRegisteredSubmit(parsedTarget);
      return;
    }

    if (!publicResolution) {
      await handlePublicPrecheck(parsedTarget);
      return;
    }

    if (publicResolution.registrationRequirement === "obligatorio") {
      return;
    }

    await handleGuestJoinSubmit(parsedTarget);
  }

  const showGuestFields =
    !isSignedIn &&
    publicResolution !== null &&
    publicResolution.registrationRequirement === "opcional" &&
    !publicResolution.isImmutable;

  const showMandatoryAuthGate =
    !isSignedIn &&
    publicResolution !== null &&
    publicResolution.registrationRequirement === "obligatorio";

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {errorMessage && (
        <div ref={errorBannerRef}>
          <Alert variant="destructive">
            <AlertTitle>No se pudo completar el acceso</AlertTitle>
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        </div>
      )}

      <div className="space-y-1.5">
        <label htmlFor="join-entry-input" className="text-foreground block text-sm font-semibold">
          Código de sala o enlace de invitación
        </label>
        <Input
          id="join-entry-input"
          value={entryText}
          onChange={(event) => handleEntryChange(event.target.value)}
          placeholder="Ej. TS-8F4K2M o https://.../rooms/join?token=..."
          disabled={isSubmitting}
          autoFocus={!initialToken && !initialCode && !initialRoomId}
        />
        <p className="text-muted-foreground text-xs">
          Acepta códigos de sala descubribles, tokens o URLs completas de invitación.
        </p>
      </div>

      {/* Immutable room notice on pre-check */}
      {!isSignedIn && publicResolution?.isImmutable && (
        <Alert variant="destructive">
          <Lock className="size-4" aria-hidden="true" />
          <AlertTitle>Sala bloqueada o finalizada</AlertTitle>
          <AlertDescription className="text-xs">
            Esta sala ya no admite nuevas incorporaciones de participantes.
          </AlertDescription>
        </Alert>
      )}

      {/* Registration mandatory notice for unauthenticated visitors */}
      {showMandatoryAuthGate && !publicResolution.isImmutable && (
        <div className="border-border bg-secondary/45 space-y-3 rounded-xl border p-4">
          <div className="text-foreground flex items-center gap-2 text-sm font-semibold">
            <LogIn className="text-primary size-4 shrink-0" aria-hidden="true" />
            <span>Esta sala exige cuenta verificada</span>
          </div>
          <p className="text-muted-foreground text-xs leading-relaxed">
            El anfitrión configuró el acceso con registro obligatorio. Inicia sesión o crea una
            cuenta y volverás automáticamente aquí para completar la entrada.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline" onClick={onJoined}>
              <Link href={`/sign-up?redirect_url=${encodeURIComponent(returnJoinPath)}`}>
                Crear cuenta
              </Link>
            </Button>
            <Button asChild size="sm" onClick={onJoined}>
              <Link href={`/sign-in?redirect_url=${encodeURIComponent(returnJoinPath)}`}>
                Iniciar sesión
              </Link>
            </Button>
          </div>
        </div>
      )}

      {/* Guest optional registration flow */}
      {showGuestFields && (
        <div className="border-border bg-secondary/35 space-y-4 rounded-xl border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-foreground flex items-center gap-2 text-sm font-semibold">
              <UserPlus className="text-primary size-4" aria-hidden="true" />
              <span>Continuar como invitado</span>
            </div>
            <Link
              href={`/sign-in?redirect_url=${encodeURIComponent(returnJoinPath)}`}
              className="text-primary text-xs font-medium hover:underline"
              onClick={onJoined}
            >
              ¿Ya tienes cuenta? Inicia sesión
            </Link>
          </div>

          <p className="text-muted-foreground text-xs leading-relaxed">
            Esta sala permite entrar sin cuenta ni contraseña. Guardaremos tu sesión de invitado en
            una cookie segura para conservar tu acceso y podrás convertirla en cuenta más adelante.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="guest-display-name"
                className="text-foreground block text-xs font-semibold"
              >
                Tu nombre <span className="text-destructive">*</span>
              </label>
              <Input
                id="guest-display-name"
                value={guestDisplayName}
                onChange={(event) => {
                  const next = event.target.value;
                  setGuestDisplayName(next);
                  if (!guestShortName || guestDisplayName.startsWith(guestShortName)) {
                    setGuestShortName(next.trim().slice(0, 14));
                  }
                }}
                placeholder="Ej. Laura Martín"
                maxLength={80}
                disabled={isSubmitting}
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="guest-short-name"
                className="text-foreground block text-xs font-semibold"
              >
                Alias corto
              </label>
              <Input
                id="guest-short-name"
                value={guestShortName}
                onChange={(event) => setGuestShortName(event.target.value)}
                placeholder="Ej. Laura"
                maxLength={24}
                disabled={isSubmitting}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-foreground block text-xs font-semibold">
              Color identificativo
            </span>
            <div className="grid grid-cols-4 gap-2">
              {PARTICIPANT_COLOR_OPTIONS.map((option) => {
                const active = guestColor === option.token;
                return (
                  <button
                    key={option.token}
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setGuestColor(option.token)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-all",
                      active
                        ? "border-primary bg-primary-subtle/35 ring-primary/30 ring-2"
                        : "border-border bg-card hover:border-border-strong",
                    )}
                  >
                    <span
                      className={cn(
                        "size-3 shrink-0 rounded-full",
                        COLOR_SWATCH_CLASS[option.token],
                      )}
                      aria-hidden="true"
                    />
                    <span className="truncate">{option.label.split(" ")[0]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {requiresTurnstile && (
            <TurnstileWidget resetKey={turnstileResetKey} onTokenChange={setTurnstileToken} />
          )}
        </div>
      )}

      {requiresPin && !showMandatoryAuthGate && (
        <div className="border-border bg-secondary/45 space-y-2 rounded-xl border p-3.5">
          <div className="text-foreground flex items-center gap-1.5 text-sm font-semibold">
            <Lock className="text-primary size-4" aria-hidden="true" />
            <span>Esta sala solicita PIN</span>
          </div>
          <Input
            id="join-pin-input"
            type="password"
            autoComplete="off"
            value={pinSecret}
            onChange={(event) => setPinSecret(event.target.value)}
            placeholder="Introduce el PIN proporcionado por el anfitrión"
            maxLength={32}
            disabled={isSubmitting}
            autoFocus={!showGuestFields}
          />
        </div>
      )}

      {(isSignedIn || showGuestFields) && (
        <div className="space-y-2">
          <span className="text-foreground block text-xs font-semibold">
            Alcance en los tickets de la sala
          </span>
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setTicketScope("all_existing_and_future")}
              aria-pressed={ticketScope === "all_existing_and_future"}
              className={cn(
                "rounded-lg border p-2.5 text-left text-xs transition-all",
                ticketScope === "all_existing_and_future"
                  ? "border-primary bg-primary-subtle/40 font-medium"
                  : "border-border bg-secondary/30 text-muted-foreground hover:border-border-strong",
              )}
            >
              <div className="text-foreground font-semibold">Tickets actuales y futuros</div>
              <div className="text-muted-foreground mt-0.5 text-[11px]">
                Participación completa desde el inicio de la sala.
              </div>
            </button>

            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setTicketScope("future_only")}
              aria-pressed={ticketScope === "future_only"}
              className={cn(
                "rounded-lg border p-2.5 text-left text-xs transition-all",
                ticketScope === "future_only"
                  ? "border-primary bg-primary-subtle/40 font-medium"
                  : "border-border bg-secondary/30 text-muted-foreground hover:border-border-strong",
              )}
            >
              <div className="text-foreground font-semibold">Solo tickets nuevos</div>
              <div className="text-muted-foreground mt-0.5 text-[11px]">
                Solo los tickets creados tras tu entrada.
              </div>
            </button>
          </div>
        </div>
      )}

      <div className="border-border bg-secondary/35 text-muted-foreground flex items-start gap-2 rounded-lg border p-3 text-xs">
        {isSignedIn ? (
          <>
            <UserCheck className="text-primary mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              Entrarás con tu <strong className="text-foreground">cuenta registrada</strong>{" "}
              verificada en TicketShare.
            </span>
          </>
        ) : (
          <>
            <ShieldCheck className="text-primary mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              Primero comprobamos el código o invitación sin exponer datos privados para saber si la
              sala exige cuenta o permite acceso como invitado.
            </span>
          </>
        )}
      </div>

      {!showMandatoryAuthGate && !publicResolution?.isImmutable && (
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {onCancel && (
            <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
              Cancelar
            </Button>
          )}
          <Button type="submit" disabled={isSubmitting} className="gap-1.5">
            <KeyRound className="size-4" aria-hidden="true" />
            <span>
              {isSubmitting
                ? "Validando acceso..."
                : !isSignedIn && !publicResolution
                  ? "Comprobar código o enlace"
                  : showGuestFields
                    ? "Entrar como invitado"
                    : submitLabel}
            </span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Button>
        </div>
      )}
    </form>
  );
}

function ClerkAwareJoinRoomForm(props: JoinRoomFormProps) {
  const { isLoaded, isSignedIn } = useAuth();
  return (
    <JoinRoomFormContent
      {...props}
      isAuthLoaded={isLoaded}
      isSignedIn={Boolean(isLoaded && isSignedIn)}
    />
  );
}

export function JoinRoomForm(props: JoinRoomFormProps) {
  const hasClerkKey = Boolean(getClientEnv().NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
  if (!hasClerkKey) {
    return <JoinRoomFormContent {...props} isAuthLoaded={true} isSignedIn={false} />;
  }
  return <ClerkAwareJoinRoomForm {...props} />;
}
