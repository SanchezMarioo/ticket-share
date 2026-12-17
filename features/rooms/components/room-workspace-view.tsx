import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
import { EmptyState, ErrorState } from "@/components/shared/state-feedback";
import { Button } from "@/components/ui/button";
import type { ProvisionalRoomBalanceData } from "@/features/balances/services/provisional-balance";
import type { RoomAdditionalConceptDetail } from "@/features/balances/types/concept-management";
import type { FinalizedRoomBalanceData } from "@/features/balances/types/snapshot";
import { RoomDetailView } from "@/features/rooms/components/room-detail-view";
import type { RoomDetailData } from "@/features/rooms/types/room-domain";
import type { TicketDetailSummary } from "@/features/tickets/types/ticket-domain";

interface RoomWorkspaceViewProps {
  detail: RoomDetailData | null;
  tickets?: TicketDetailSummary[];
  additionalConcepts?: RoomAdditionalConceptDetail[];
  provisionalBalance?: ProvisionalRoomBalanceData | null;
  finalizedBalance?: FinalizedRoomBalanceData | null;
  error?: string;
  justCreated?: boolean;
  viewerMode?: "registered" | "guest";
}

export function RoomWorkspaceView({
  detail,
  tickets = [],
  additionalConcepts = [],
  provisionalBalance = null,
  finalizedBalance = null,
  error,
  justCreated = false,
  viewerMode = "registered",
}: RoomWorkspaceViewProps) {
  const backHref = viewerMode === "guest" ? "/rooms/join" : "/dashboard";
  const backLabel = viewerMode === "guest" ? "Unirse a otra sala" : "Volver al dashboard";

  if (error) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Link
          href={backHref}
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 font-mono text-xs transition-colors"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>{backLabel}</span>
        </Link>
        <ErrorState
          title="No pudimos cargar esta sala"
          description={error}
          action={
            <Button asChild>
              <Link href={backHref}>{backLabel}</Link>
            </Button>
          }
        />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Link
          href={backHref}
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 font-mono text-xs transition-colors"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>{backLabel}</span>
        </Link>
        <EmptyState
          title="Sala no encontrada o sin acceso"
          description="No existe ninguna sala con ese identificador a la que tu sesión actual pertenezca."
          icon={<Lock className="size-5" aria-hidden="true" />}
          action={
            <>
              <Button asChild>
                <Link href="/rooms/join">Unirse con código o invitación</Link>
              </Button>
              {viewerMode === "registered" && (
                <Button asChild variant="outline">
                  <Link href="/dashboard">Volver al dashboard</Link>
                </Button>
              )}
            </>
          }
        />
      </div>
    );
  }

  return (
    <RoomDetailView
      detail={detail}
      tickets={tickets}
      additionalConcepts={additionalConcepts}
      provisionalBalance={provisionalBalance}
      finalizedBalance={finalizedBalance}
      justCreated={justCreated}
      viewerMode={viewerMode}
    />
  );
}
