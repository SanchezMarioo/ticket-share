"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, KeyRound, Link2, LockKeyhole, Plus, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { ComandaStamp, TicketDivider, TicketShell } from "@/components/brand/ticket-motifs";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useOptionalWorkspaceDashboard } from "@/features/dashboard/components/workspace-dashboard-provider";
import { useCurrentUserProfile } from "@/features/profile/components/current-user-profile-provider";
import { SUPPORTED_CURRENCY_OPTIONS } from "@/features/profile/schemas/profile.schema";
import { createRoomAction } from "@/features/rooms/actions/room.actions";
import { createRoomInputSchema } from "@/features/rooms/schemas/room.schema";
import type {
  RoomAccessMode,
  RoomRegistrationRequirement,
} from "@/features/rooms/types/room-domain";
import { cn } from "@/lib/utils";

const ACCESS_MODE_OPTIONS: Array<{
  value: RoomAccessMode;
  title: string;
  description: string;
  icon: typeof Link2;
}> = [
  {
    value: "abierta",
    title: "Abierta",
    description:
      "Entrada directa mediante código o enlace de sala para usuarios autorizados, sin PIN obligatorio.",
    icon: Link2,
  },
  {
    value: "por_codigo",
    title: "Por código y PIN",
    description:
      "Los participantes entran introduciendo el código de sala y el PIN cifrado que definas ahora.",
    icon: KeyRound,
  },
  {
    value: "solo_invitacion",
    title: "Solo invitación",
    description:
      "Acceso restringido a enlaces con token generados por el anfitrión. La sala no se descubre por código.",
    icon: LockKeyhole,
  },
];

export function CreateRoomForm() {
  const router = useRouter();
  const dashboardCtx = useOptionalWorkspaceDashboard();
  const { profile } = useCurrentUserProfile();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedCurrency, setSelectedCurrency] = useState<string | null>(null);
  const currency = selectedCurrency ?? profile?.preferences.defaultCurrency ?? "EUR";
  const [accessMode, setAccessMode] = useState<RoomAccessMode>("abierta");
  const [registrationRequirement, setRegistrationRequirement] =
    useState<RoomRegistrationRequirement>("opcional");
  const [isDiscoverable, setIsDiscoverable] = useState(true);
  const [pinSecret, setPinSecret] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function handleAccessModeChange(nextMode: RoomAccessMode) {
    setAccessMode(nextMode);
    setErrorMessage(null);
    if (nextMode === "solo_invitacion") {
      setIsDiscoverable(false);
      setPinSecret("");
      return;
    }
    if (nextMode === "por_codigo") {
      setIsDiscoverable(true);
      return;
    }
    setPinSecret("");
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    setErrorMessage(null);
    const payload = {
      name,
      description,
      currency,
      accessMode,
      registrationRequirement,
      isDiscoverable: accessMode === "solo_invitacion" ? false : isDiscoverable,
      pinSecret: accessMode === "por_codigo" ? pinSecret : undefined,
    };

    const parsed = createRoomInputSchema.safeParse(payload);
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "Revisa los datos del formulario.");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await createRoomAction(payload);
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      toast.success("Sala creada correctamente");
      if (dashboardCtx) {
        void dashboardCtx.refreshDashboard();
      }
      router.push(`/rooms/${result.data.roomId}?created=1`);
      router.refresh();
    } catch {
      setErrorMessage("Error de red al crear la sala. Inténtalo de nuevo.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <Link
          href="/dashboard"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 font-mono text-xs transition-colors"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>Volver al dashboard</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-display text-foreground text-2xl font-extrabold tracking-tight sm:text-3xl">
            Crear nueva sala
          </h1>
          <ComandaStamp label="Alta real" tone="primary" />
        </div>

        <p className="text-muted-foreground text-sm sm:text-base">
          Configura el nombre, la divisa única de la mesa y las reglas de entrada antes de invitar
          al grupo.
        </p>
      </div>

      <TicketShell perforatedTop perforatedBottom contentClassName="p-5 sm:p-6">
        <form onSubmit={handleSubmit} className="space-y-6" noValidate>
          {errorMessage && (
            <Alert variant="destructive">
              <AlertTitle>No pudimos crear la sala</AlertTitle>
              <AlertDescription>{errorMessage}</AlertDescription>
            </Alert>
          )}

          {/* Basic info */}
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="room-name" className="text-foreground block text-sm font-semibold">
                Nombre de la sala <span className="text-destructive">*</span>
              </label>
              <Input
                id="room-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ej. Cena en El Mercado"
                maxLength={100}
                required
                disabled={isSubmitting}
              />
              <p className="text-muted-foreground text-xs">
                Entre 2 y 100 caracteres. Todos los participantes verán este nombre al entrar.
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="room-description"
                className="text-foreground block text-sm font-semibold"
              >
                Descripción <span className="text-muted-foreground font-normal">(opcional)</span>
              </label>
              <Textarea
                id="room-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Notas breves sobre qué gastos se van a repartir en esta mesa..."
                maxLength={500}
                rows={3}
                disabled={isSubmitting}
              />
            </div>

            <div className="space-y-1.5 sm:max-w-xs">
              <label
                htmlFor="room-currency"
                className="text-foreground block text-sm font-semibold"
              >
                Divisa de la sala
              </label>
              <Select value={currency} onValueChange={setSelectedCurrency} disabled={isSubmitting}>
                <SelectTrigger id="room-currency" className="w-full">
                  <SelectValue placeholder="Selecciona una divisa" />
                </SelectTrigger>
                <SelectContent>
                  {SUPPORTED_CURRENCY_OPTIONS.map((option) => (
                    <SelectItem key={option.code} value={option.code}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-muted-foreground text-xs">
                Divisa única ISO 4217 para todos los tickets y liquidaciones de esta sala.
              </p>
            </div>
          </div>

          <TicketDivider />

          {/* Access mode */}
          <div className="space-y-3">
            <div>
              <h2 className="font-display text-foreground text-base font-bold">
                Modalidad de acceso
              </h2>
              <p className="text-muted-foreground text-xs">
                Define cómo podrán entrar otros usuarios en la sala según el nivel de privacidad.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {ACCESS_MODE_OPTIONS.map((option) => {
                const Icon = option.icon;
                const active = accessMode === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => handleAccessModeChange(option.value)}
                    aria-pressed={active}
                    className={cn(
                      "rounded-xl border p-3.5 text-left transition-all",
                      active
                        ? "border-primary bg-primary-subtle/40 ring-primary/30 ring-2"
                        : "border-border bg-secondary/35 hover:border-border-strong",
                    )}
                  >
                    <div className="text-foreground mb-1.5 flex items-center gap-2 text-sm font-semibold">
                      <Icon
                        className={cn("size-4 shrink-0", active ? "text-primary" : "text-ink")}
                        aria-hidden="true"
                      />
                      <span>{option.title}</span>
                    </div>
                    <p className="text-muted-foreground text-xs leading-relaxed">
                      {option.description}
                    </p>
                  </button>
                );
              })}
            </div>

            {accessMode === "por_codigo" && (
              <div className="border-border bg-secondary/40 space-y-2 rounded-xl border p-4">
                <label htmlFor="room-pin" className="text-foreground block text-sm font-semibold">
                  PIN de acceso <span className="text-destructive">*</span>
                </label>
                <Input
                  id="room-pin"
                  type="password"
                  autoComplete="new-password"
                  value={pinSecret}
                  onChange={(event) => setPinSecret(event.target.value)}
                  placeholder="Mínimo 4 caracteres"
                  minLength={4}
                  maxLength={32}
                  required
                  disabled={isSubmitting}
                  className="sm:max-w-xs"
                />
                <p className="text-muted-foreground text-xs">
                  El PIN se guarda cifrado en servidor (bcrypt). Anótalo antes de crear la sala
                  porque no podrá consultarse en texto plano después.
                </p>
              </div>
            )}

            <div className="border-border bg-secondary/35 flex items-start gap-3 rounded-xl border p-3.5">
              <input
                id="room-discoverable"
                type="checkbox"
                checked={accessMode === "solo_invitacion" ? false : isDiscoverable}
                disabled={isSubmitting || accessMode === "solo_invitacion"}
                onChange={(event) => setIsDiscoverable(event.target.checked)}
                className="accent-primary mt-0.5 size-4 shrink-0 rounded"
              />
              <label htmlFor="room-discoverable" className="space-y-0.5 text-xs">
                <span className="text-foreground block font-semibold">
                  Permitir entrada introduciendo el código de sala
                </span>
                <span className="text-muted-foreground block leading-relaxed">
                  {accessMode === "solo_invitacion"
                    ? "Desactivado automáticamente en salas de solo invitación."
                    : "Si está activo, quien conozca el código generado podrá resolver el acceso a esta sala."}
                </span>
              </label>
            </div>
          </div>

          <TicketDivider />

          {/* Registration requirement */}
          <div className="space-y-3">
            <div>
              <h2 className="font-display text-foreground text-base font-bold">
                Requisito de cuenta
              </h2>
              <p className="text-muted-foreground text-xs">
                Los anfitriones siempre pueden añadir participantes administrados sin dispositivo
                propio desde la sala.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setRegistrationRequirement("opcional")}
                aria-pressed={registrationRequirement === "opcional"}
                className={cn(
                  "rounded-xl border p-3.5 text-left transition-all",
                  registrationRequirement === "opcional"
                    ? "border-primary bg-primary-subtle/40 ring-primary/30 ring-2"
                    : "border-border bg-secondary/35 hover:border-border-strong",
                )}
              >
                <div className="text-foreground mb-1 text-sm font-semibold">Registro opcional</div>
                <p className="text-muted-foreground text-xs leading-relaxed">
                  Admite participantes registrados ahora y quedará lista para acceso de invitados
                  anónimos en fases futuras.
                </p>
              </button>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setRegistrationRequirement("obligatorio")}
                aria-pressed={registrationRequirement === "obligatorio"}
                className={cn(
                  "rounded-xl border p-3.5 text-left transition-all",
                  registrationRequirement === "obligatorio"
                    ? "border-primary bg-primary-subtle/40 ring-primary/30 ring-2"
                    : "border-border bg-secondary/35 hover:border-border-strong",
                )}
              >
                <div className="text-foreground mb-1 flex items-center gap-1.5 text-sm font-semibold">
                  <ShieldCheck className="text-primary size-4" aria-hidden="true" />
                  <span>Cuenta obligatoria</span>
                </div>
                <p className="text-muted-foreground text-xs leading-relaxed">
                  Exige que cada participante que entre por su cuenta tenga sesión verificada en
                  TicketShare.
                </p>
              </button>
            </div>
          </div>

          <TicketDivider />

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Button asChild type="button" variant="outline" disabled={isSubmitting}>
              <Link href="/dashboard">Cancelar</Link>
            </Button>
            <Button type="submit" disabled={isSubmitting} className="gap-1.5">
              <Plus className="size-4" aria-hidden="true" />
              <span>{isSubmitting ? "Creando sala..." : "Crear sala"}</span>
            </Button>
          </div>
        </form>
      </TicketShell>
    </div>
  );
}
