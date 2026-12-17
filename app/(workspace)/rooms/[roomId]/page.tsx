import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { getActiveGuestSessionContext } from "@/features/auth/services/guest-session";
import { requireAuthenticatedUser } from "@/features/auth/services/server-auth";
import {
  loadRoomAdditionalConceptsForGuestSession,
  loadRoomAdditionalConceptsForRegisteredUser,
} from "@/features/balances/services/additional-concept-server";
import { computeProvisionalRoomBalance } from "@/features/balances/services/provisional-balance";
import {
  loadFinalizedRoomSnapshotForGuestSession,
  loadFinalizedRoomSnapshotForRegisteredUser,
  loadRoomManualExpensesForRegisteredUser,
} from "@/features/balances/services/room-balance-server";
import { RoomWorkspaceView } from "@/features/rooms/components/room-workspace-view";
import { loadGuestRoomDetail, loadInitialRoomDetail } from "@/features/rooms/services/room-server";
import {
  loadRoomTicketsForGuestSession,
  loadRoomTicketsForRegisteredUser,
} from "@/features/tickets/services/ticket-server";

function RoomFallback() {
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Skeleton className="h-32 w-full rounded-2xl" />
      <Skeleton className="h-72 w-full rounded-2xl" />
    </div>
  );
}

async function RoomContent({
  params,
  searchParams,
}: {
  params: Promise<{ roomId: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const [{ isAuthenticated }, { roomId }, resolvedSearch] = await Promise.all([
    auth(),
    params,
    searchParams,
  ]);

  if (isAuthenticated) {
    const { internalUserId } = await requireAuthenticatedUser();
    const detailResult = await loadInitialRoomDetail(roomId, internalUserId);
    const detailData = detailResult.ok ? detailResult.data : null;
    const isHost = Boolean(detailData && detailData.currentParticipant.role === "host");
    const isFinalized = detailData?.room.status === "finalizada";

    const [ticketsResult, conceptsResult, manualExpenses, finalizedResult] = detailData
      ? await Promise.all([
          loadRoomTicketsForRegisteredUser(roomId, isHost),
          loadRoomAdditionalConceptsForRegisteredUser(roomId),
          isFinalized ? Promise.resolve([]) : loadRoomManualExpensesForRegisteredUser(roomId),
          isFinalized
            ? loadFinalizedRoomSnapshotForRegisteredUser(
                roomId,
                detailData.participants,
                detailData.currentParticipant.id,
              )
            : Promise.resolve({ ok: true as const, data: null }),
        ])
      : [
          { ok: true as const, data: [] },
          { ok: true as const, data: [] },
          [],
          { ok: true as const, data: null },
        ];

    const provisionalBalance =
      !isFinalized && detailData && ticketsResult.ok && conceptsResult.ok
        ? computeProvisionalRoomBalance({
            roomId: detailData.room.id,
            currency: detailData.room.currency,
            participants: detailData.participants,
            tickets: ticketsResult.data,
            additionalConcepts: conceptsResult.data,
            manualExpenses,
            currentParticipantId: detailData.currentParticipant.id,
          })
        : null;

    return (
      <RoomWorkspaceView
        detail={detailData}
        tickets={ticketsResult.ok ? ticketsResult.data : []}
        additionalConcepts={conceptsResult.ok ? conceptsResult.data : []}
        provisionalBalance={provisionalBalance}
        finalizedBalance={finalizedResult.ok ? finalizedResult.data : null}
        error={
          !detailResult.ok
            ? detailResult.error
            : !ticketsResult.ok
              ? ticketsResult.error
              : !conceptsResult.ok
                ? conceptsResult.error
                : !finalizedResult.ok
                  ? finalizedResult.error
                  : undefined
        }
        justCreated={resolvedSearch.created === "1"}
        viewerMode="registered"
      />
    );
  }

  const guestSession = await getActiveGuestSessionContext();
  if (!guestSession) {
    return <RoomWorkspaceView detail={null} viewerMode="guest" />;
  }

  const guestResult = await loadGuestRoomDetail(roomId, guestSession.sessionTokenHash);
  const guestData = guestResult.ok ? guestResult.data : null;
  const isGuestFinalized = guestData?.room.status === "finalizada";

  const [guestTicketsResult, guestConceptsResult, guestFinalizedResult] = guestData
    ? await Promise.all([
        loadRoomTicketsForGuestSession(guestSession.sessionTokenHash, roomId),
        loadRoomAdditionalConceptsForGuestSession(guestSession.sessionTokenHash, roomId),
        isGuestFinalized
          ? loadFinalizedRoomSnapshotForGuestSession(
              guestSession.sessionTokenHash,
              roomId,
              guestData.participants,
              guestData.currentParticipant.id,
            )
          : Promise.resolve({ ok: true as const, data: null }),
      ])
    : [
        { ok: true as const, data: [] },
        { ok: true as const, data: [] },
        { ok: true as const, data: null },
      ];

  const guestProvisionalBalance =
    !isGuestFinalized && guestData && guestTicketsResult.ok && guestConceptsResult.ok
      ? computeProvisionalRoomBalance({
          roomId: guestData.room.id,
          currency: guestData.room.currency,
          participants: guestData.participants,
          tickets: guestTicketsResult.data,
          additionalConcepts: guestConceptsResult.data,
          manualExpenses: [],
          currentParticipantId: guestData.currentParticipant.id,
        })
      : null;

  return (
    <RoomWorkspaceView
      detail={guestData}
      tickets={guestTicketsResult.ok ? guestTicketsResult.data : []}
      additionalConcepts={guestConceptsResult.ok ? guestConceptsResult.data : []}
      provisionalBalance={guestProvisionalBalance}
      finalizedBalance={guestFinalizedResult.ok ? guestFinalizedResult.data : null}
      error={
        !guestResult.ok
          ? guestResult.error
          : !guestTicketsResult.ok
            ? guestTicketsResult.error
            : !guestConceptsResult.ok
              ? guestConceptsResult.error
              : !guestFinalizedResult.ok
                ? guestFinalizedResult.error
                : undefined
      }
      viewerMode="guest"
    />
  );
}

export default function RoomPage({
  params,
  searchParams,
}: {
  params: Promise<{ roomId: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  return (
    <Suspense fallback={<RoomFallback />}>
      <RoomContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
