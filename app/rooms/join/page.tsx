import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, KeyRound } from "lucide-react";
import { ComandaStamp, TicketDivider, TicketShell } from "@/components/brand/ticket-motifs";
import { Logo } from "@/components/shared/logo";
import { Skeleton } from "@/components/ui/skeleton";
import { JoinRoomForm } from "@/features/rooms/components/join-room-form";

interface JoinRoomSearchParams {
  code?: string;
  token?: string;
  room?: string;
}

function JoinRoomFallback() {
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Skeleton className="h-10 w-48 rounded-lg" />
      <Skeleton className="h-72 w-full rounded-2xl" />
    </div>
  );
}

async function JoinRoomContent({ searchParams }: { searchParams: Promise<JoinRoomSearchParams> }) {
  const params = await searchParams;

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div className="space-y-2">
        <Link
          href="/"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 font-mono text-xs transition-colors"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>Volver al inicio</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-display text-foreground text-2xl font-extrabold tracking-tight sm:text-3xl">
            Unirse a una sala
          </h1>
          <ComandaStamp label="Acceso público" tone="primary" />
        </div>

        <p className="text-muted-foreground text-sm">
          Comprueba tu código o enlace de invitación para entrar con tu cuenta o como invitado
          cuando la sala lo permita.
        </p>
      </div>

      <TicketShell perforatedTop perforatedBottom contentClassName="p-5 sm:p-6">
        <div className="flex items-center gap-2 pb-1">
          <span className="bg-primary-subtle text-primary flex size-8 items-center justify-center rounded-lg">
            <KeyRound className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-foreground text-base font-bold">
              Validación de entrada
            </h2>
            <p className="text-muted-foreground font-mono text-[11px]">
              Código · Token de invitación · Cuenta o invitado
            </p>
          </div>
        </div>

        <TicketDivider />

        <JoinRoomForm
          initialCode={typeof params.code === "string" ? params.code : undefined}
          initialToken={typeof params.token === "string" ? params.token : undefined}
          initialRoomId={typeof params.room === "string" ? params.room : undefined}
        />
      </TicketShell>
    </div>
  );
}

export default function PublicJoinRoomPage({
  searchParams,
}: {
  searchParams: Promise<JoinRoomSearchParams>;
}) {
  return (
    <div className="bg-background min-h-screen">
      <header className="border-border bg-card/90 border-b px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          <Logo href="/" />
          <Link
            href="/dashboard"
            className="text-muted-foreground hover:text-foreground font-mono text-xs transition-colors"
          >
            Ir a mi dashboard
          </Link>
        </div>
      </header>

      <main className="px-4 py-8 sm:px-6 sm:py-12">
        <Suspense fallback={<JoinRoomFallback />}>
          <JoinRoomContent searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
