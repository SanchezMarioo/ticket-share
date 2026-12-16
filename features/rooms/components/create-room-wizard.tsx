"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Globe,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ComandaStamp, ThermalLeader, TicketDivider } from "@/components/brand/ticket-motifs";
import { StepIndicator, type StepItem } from "@/components/shared/step-indicator";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useDemoWorkspace } from "@/features/rooms/context/demo-workspace-context";
import { ROOM_TEMPLATES_FOR_NEW_ROOM } from "@/features/rooms/fixtures/mock-rooms";
import type { RoomAccessMode, RoomRegistrationRequirement } from "@/features/rooms/types/demo-room";
import { cn } from "@/lib/utils";

const WIZARD_STEPS: StepItem[] = [
  { id: "info", title: "01 · Nombre y detalles", shortTitle: "Mesa" },
  { id: "access", title: "02 · Acceso a la sala", shortTitle: "Acceso" },
  { id: "privacy", title: "03 · Privacidad y registro", shortTitle: "Registro" },
  { id: "summary", title: "04 · Ficha y confirmación", shortTitle: "Resumen" },
];

const ACCESS_MODE_OPTIONS: Array<{
  value: RoomAccessMode;
  title: string;
  description: string;
  badge?: string;
  icon: typeof KeyRound;
}> = [
  {
    value: "por_codigo",
    title: "Acceso por código compartible",
    description:
      "Se genera un código corto tipo TS-XXXX. Quien lo reciba puede entrar y marcar sus consumos.",
    badge: "Recomendado",
    icon: KeyRound,
  },
  {
    value: "abierta",
    title: "Enlace abierto del grupo",
    description:
      "Pensado para comidas informales: cualquier persona con el enlace accede directamente.",
    icon: Globe,
  },
  {
    value: "solo_invitacion",
    title: "Solo participantes invitados",
    description:
      "Únicamente las personas añadidas por quien organiza pueden visualizar o editar consumos.",
    icon: Lock,
  },
];

const REGISTRATION_OPTIONS: Array<{
  value: RoomRegistrationRequirement;
  title: string;
  description: string;
  icon: typeof Users;
}> = [
  {
    value: "opcional",
    title: "Registro opcional (invitados con nombre)",
    description:
      "Ideal para agilizar el reparto en la mesa: cualquiera indica su nombre y marca productos al instante.",
    icon: Users,
  },
  {
    value: "obligatorio",
    title: "Registro obligatorio con cuenta",
    description: "Solo usuarios identificados pueden entrar a la sala y confirmar sus consumos.",
    icon: UserCheck,
  },
];

export function CreateRoomWizard() {
  const router = useRouter();
  const { user, createSimulatedRoom } = useDemoWorkspace();

  const [stepIndex, setStepIndex] = useState(0);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [participantDraft, setParticipantDraft] = useState("");
  const [participants, setParticipants] = useState<string[]>(["Laura Martín", "Carlos Ruiz"]);
  const [accessMode, setAccessMode] = useState<RoomAccessMode>("por_codigo");
  const [registrationRequirement, setRegistrationRequirement] =
    useState<RoomRegistrationRequirement>("opcional");
  const [stepError, setStepError] = useState<string | null>(null);

  const handleAddParticipant = () => {
    const trimmed = participantDraft.trim();
    if (!trimmed) return;
    if (participants.some((p) => p.toLowerCase() === trimmed.toLowerCase())) {
      toast.info("Ese nombre ya está en la lista de participantes.");
      return;
    }
    if (participants.length >= 7) {
      toast.info("En la simulación puedes añadir hasta 7 invitados iniciales.");
      return;
    }
    setParticipants((prev) => [...prev, trimmed]);
    setParticipantDraft("");
    toast.success(`${trimmed} añadido a la mesa`);
  };

  const handleRemoveParticipant = (target: string) => {
    setParticipants((prev) => prev.filter((item) => item !== target));
  };

  const handleNext = () => {
    if (stepIndex === 0) {
      const trimmedName = name.trim();
      if (trimmedName.length < 3) {
        setStepError("Escribe un nombre de al menos 3 caracteres para identificar la sala.");
        return;
      }
    }
    setStepError(null);
    setStepIndex((prev) => Math.min(WIZARD_STEPS.length - 1, prev + 1));
  };

  const handleBack = () => {
    setStepError(null);
    setStepIndex((prev) => Math.max(0, prev - 1));
  };

  const handleConfirm = () => {
    if (name.trim().length < 3) {
      setStepIndex(0);
      setStepError("El nombre de la sala es obligatorio.");
      return;
    }

    const created = createSimulatedRoom({
      name,
      description,
      accessMode,
      registrationRequirement,
      initialParticipants: participants,
    });

    toast.success(`Sala simulada "${created.name}" abierta (${created.code})`);
    router.push(`/rooms/${created.id}`);
  };

  const selectedAccessLabel =
    ACCESS_MODE_OPTIONS.find((item) => item.value === accessMode)?.title ?? "";
  const selectedRegistrationLabel =
    REGISTRATION_OPTIONS.find((item) => item.value === registrationRequirement)?.title ?? "";

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <Link
            href="/dashboard"
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 font-mono text-xs font-medium transition-colors"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            <span>Volver al Dashboard</span>
          </Link>
          <h1 className="font-display text-foreground text-3xl font-extrabold tracking-tight">
            Abrir nueva sala
          </h1>
          <p className="text-muted-foreground text-sm">
            Configura la mesa compartida, cómo entrarán los comensales y qué nivel de registro
            necesita el reparto.
          </p>
        </div>

        <ComandaStamp label={`Paso 0${stepIndex + 1} / 04`} tone="ink" />
      </div>

      <div className="border-border bg-card shadow-[var(--shadow-paper)] rounded-2xl border p-4 sm:p-6">
        <StepIndicator
          steps={WIZARD_STEPS}
          currentStepIndex={stepIndex}
          onStepSelect={(idx) => {
            setStepError(null);
            setStepIndex(idx);
          }}
          className="border-border mb-6 border-b border-dashed pb-5"
        />

        {stepError && (
          <Alert variant="destructive" className="mb-5">
            <AlertDescription>{stepError}</AlertDescription>
          </Alert>
        )}

        {/* Paso 1: Nombre y descripción */}
        {stepIndex === 0 && (
          <div className="animate-drawer-in space-y-5">
            <div className="space-y-2">
              <label htmlFor="room-name" className="text-foreground text-sm font-semibold">
                Nombre de la sala <span className="text-primary">*</span>
              </label>
              <Input
                id="room-name"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (stepError) setStepError(null);
                }}
                placeholder="Ej. Cena sábado en Malasaña"
                className="bg-background h-11"
                maxLength={80}
              />
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-muted-foreground font-mono text-[11px]">Sugerencias:</span>
                {ROOM_TEMPLATES_FOR_NEW_ROOM.map((tpl) => (
                  <button
                    key={tpl.name}
                    type="button"
                    onClick={() => {
                      setName(tpl.name);
                      setDescription(tpl.description);
                      setStepError(null);
                    }}
                    className="border-border bg-secondary/75 hover:border-primary hover:text-primary cursor-pointer rounded-md border px-2.5 py-0.5 text-xs font-medium transition-colors"
                  >
                    {tpl.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="room-description" className="text-foreground text-sm font-semibold">
                Descripción <span className="text-muted-foreground font-normal">(opcional)</span>
              </label>
              <Textarea
                id="room-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Añade contexto para el grupo: restaurante, viaje o tickets incluidos."
                className="bg-background"
                rows={3}
                maxLength={240}
              />
            </div>

            <div className="space-y-2.5">
              <label
                htmlFor="room-participant-draft"
                className="text-foreground text-sm font-semibold"
              >
                Participantes iniciales{" "}
                <span className="text-muted-foreground font-normal">(simulados)</span>
              </label>
              <div className="flex gap-2">
                <Input
                  id="room-participant-draft"
                  value={participantDraft}
                  onChange={(event) => setParticipantDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      handleAddParticipant();
                    }
                  }}
                  placeholder="Añadir nombre (ej. Sofía)"
                  className="bg-background"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleAddParticipant}
                  className="bg-background shrink-0 gap-1"
                >
                  <Plus className="size-4" aria-hidden="true" />
                  <span>Añadir</span>
                </Button>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <Badge variant="secondary" className="gap-1 py-1 font-mono text-xs">
                  <span>{user.name} (Organizador)</span>
                </Badge>
                {participants.map((person) => (
                  <Badge key={person} variant="outline" className="gap-1.5 py-1 pr-1.5">
                    <span>{person}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveParticipant(person)}
                      aria-label={`Quitar a ${person}`}
                      className="text-muted-foreground hover:text-destructive cursor-pointer rounded-full p-0.5"
                    >
                      <X className="size-3" />
                    </button>
                  </Badge>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Paso 2: Configuración de acceso */}
        {stepIndex === 1 && (
          <div className="animate-drawer-in space-y-4">
            <div>
              <h2 className="font-display text-foreground text-lg font-bold">
                ¿Cómo entrarán los comensales?
              </h2>
              <p className="text-muted-foreground text-sm">
                Elige el método de entrada según si estás en persona o en un grupo cerrado.
              </p>
            </div>

            <div className="space-y-3" role="radiogroup" aria-label="Configuración de acceso">
              {ACCESS_MODE_OPTIONS.map((option) => {
                const Icon = option.icon;
                const selected = accessMode === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setAccessMode(option.value)}
                    className={cn(
                      "flex w-full cursor-pointer items-start gap-3.5 rounded-xl border p-4 text-left transition-colors",
                      selected
                        ? "border-primary bg-primary-subtle/50"
                        : "border-border bg-background/60 hover:bg-secondary/60",
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg",
                        selected ? "bg-primary text-primary-foreground" : "bg-secondary text-ink",
                      )}
                    >
                      <Icon className="size-4" aria-hidden="true" />
                    </span>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-foreground text-sm font-semibold">
                          {option.title}
                        </span>
                        {option.badge && <ComandaStamp label={option.badge} tone="primary" />}
                      </div>
                      <p className="text-muted-foreground text-xs leading-relaxed sm:text-sm">
                        {option.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Paso 3: Privacidad y requisito de registro */}
        {stepIndex === 2 && (
          <div className="animate-drawer-in space-y-5">
            <div>
              <h2 className="font-display text-foreground text-lg font-bold">
                Privacidad y requisito de registro
              </h2>
              <p className="text-muted-foreground text-sm">
                Decide si tus invitados necesitan cuenta verificada o pueden marcar con su nombre.
              </p>
            </div>

            <div className="space-y-3" role="radiogroup" aria-label="Requisito de registro">
              {REGISTRATION_OPTIONS.map((option) => {
                const Icon = option.icon;
                const selected = registrationRequirement === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setRegistrationRequirement(option.value)}
                    className={cn(
                      "flex w-full cursor-pointer items-start gap-3.5 rounded-xl border p-4 text-left transition-colors",
                      selected
                        ? "border-primary bg-primary-subtle/50"
                        : "border-border bg-background/60 hover:bg-secondary/60",
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg",
                        selected ? "bg-primary text-primary-foreground" : "bg-secondary text-ink",
                      )}
                    >
                      <Icon className="size-4" aria-hidden="true" />
                    </span>

                    <div className="min-w-0 flex-1 space-y-1">
                      <span className="text-foreground text-sm font-semibold">{option.title}</span>
                      <p className="text-muted-foreground text-xs leading-relaxed sm:text-sm">
                        {option.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <Alert className="bg-secondary/50 border-border">
              <ShieldCheck className="text-ink size-4" />
              <AlertTitle className="text-sm font-semibold">
                Visibilidad dentro de la comanda
              </AlertTitle>
              <AlertDescription className="text-xs">
                Los integrantes verán únicamente los productos del ticket y qué unidades ha marcado
                cada participante en esta sala.
              </AlertDescription>
            </Alert>
          </div>
        )}

        {/* Paso 4: Ficha de apertura y confirmación */}
        {stepIndex === 3 && (
          <div className="animate-drawer-in space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-foreground text-lg font-bold">
                  Ficha de apertura de sala
                </h2>
                <p className="text-muted-foreground text-sm">
                  Revisa y edita cualquier apartado antes de abrir la mesa simulada.
                </p>
              </div>
              <ComandaStamp label="LISTA PARA ABRIR" tone="success" tilted />
            </div>

            <div className="border-border bg-background/70 rounded-xl border p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <p className="text-muted-foreground font-mono text-[11px] font-semibold uppercase">
                    01 · Mesa y comensales
                  </p>
                  <p className="font-display text-foreground text-xl font-bold">{name.trim()}</p>
                  <p className="text-muted-foreground text-sm">
                    {description.trim() || "Sin descripción adicional."}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setStepIndex(0)}
                  className="shrink-0 gap-1 font-mono text-xs"
                >
                  <Pencil className="size-3.5" aria-hidden="true" />
                  <span>Editar</span>
                </Button>
              </div>

              <TicketDivider notchBgClass="bg-card" />

              <div className="space-y-3">
                <ThermalLeader
                  label="Participantes iniciales"
                  value={`${participants.length + 1} personas`}
                  sublabel={[user.name, ...participants].join(" · ")}
                />

                <div className="flex items-center justify-between gap-3 pt-1">
                  <div className="min-w-0">
                    <p className="text-muted-foreground font-mono text-[11px] uppercase">
                      02 · Acceso
                    </p>
                    <p className="text-foreground text-sm font-semibold">{selectedAccessLabel}</p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setStepIndex(1)}
                    className="shrink-0 gap-1 font-mono text-xs"
                  >
                    <Pencil className="size-3.5" aria-hidden="true" />
                    <span>Editar</span>
                  </Button>
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <div className="min-w-0">
                    <p className="text-muted-foreground font-mono text-[11px] uppercase">
                      03 · Registro
                    </p>
                    <p className="text-foreground text-sm font-semibold">
                      {selectedRegistrationLabel}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setStepIndex(2)}
                    className="shrink-0 gap-1 font-mono text-xs"
                  >
                    <Pencil className="size-3.5" aria-hidden="true" />
                    <span>Editar</span>
                  </Button>
                </div>
              </div>
            </div>

            <Alert className="bg-secondary/50 border-border">
              <AlertDescription className="text-xs">
                Se abrirá una sala simulada en memoria local con un ticket inicial de ejemplo para
                que pruebes la interacción completa.
              </AlertDescription>
            </Alert>
          </div>
        )}

        {/* Footer Controls */}
        <div className="border-border mt-6 flex flex-col-reverse gap-2.5 border-t border-dashed pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            {stepIndex > 0 ? (
              <Button
                type="button"
                variant="outline"
                onClick={handleBack}
                className="bg-background w-full gap-1.5 sm:w-auto"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                <span>Atrás</span>
              </Button>
            ) : (
              <Button asChild variant="ghost" className="w-full sm:w-auto">
                <Link href="/dashboard">Cancelar</Link>
              </Button>
            )}
          </div>

          <div>
            {stepIndex < WIZARD_STEPS.length - 1 ? (
              <Button type="button" onClick={handleNext} className="w-full gap-1.5 sm:w-auto">
                <span>Siguiente</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            ) : (
              <Button
                type="button"
                onClick={handleConfirm}
                className="w-full gap-1.5 font-semibold sm:w-auto"
              >
                <Check className="size-4" aria-hidden="true" />
                <span>Abrir sala simulada</span>
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
