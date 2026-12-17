import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { getActiveGuestSessionContext } from "@/features/auth/services/guest-session";
import { requireAuthenticatedUser } from "@/features/auth/services/server-auth";
import {
  loadRoomProvisionalBalanceForGuestSession,
  loadRoomProvisionalBalanceForRegisteredUser,
} from "@/features/balances/services/room-balance-server";
import { RoomBalanceView } from "@/features/rooms/components/room-balance-view";

function BalanceFallback() {
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Skeleton className="h-28 w-full rounded-2xl" />
      <Skeleton className="h-72 w-full rounded-2xl" />
    </div>
  );
}

async function BalanceContent({ params }: { params: Promise<{ roomId: string }> }) {
  const [{ isAuthenticated }, { roomId }] = await Promise.all([auth(), params]);

  if (isAuthenticated) {
    const { internalUserId } = await requireAuthenticatedUser();
    const loaded = await loadRoomProvisionalBalanceForRegisteredUser(roomId, internalUserId);
    return (
      <RoomBalanceView
        detail={loaded.ok ? loaded.data.detail : null}
        provisionalBalance={loaded.ok ? loaded.data.provisionalBalance : null}
        finalizedBalance={loaded.ok ? loaded.data.finalizedBalance : null}
        error={loaded.ok ? undefined : loaded.error}
        viewerMode="registered"
      />
    );
  }

  const guestSession = await getActiveGuestSessionContext();
  if (!guestSession) {
    return <RoomBalanceView detail={null} provisionalBalance={null} viewerMode="guest" />;
  }

  const loaded = await loadRoomProvisionalBalanceForGuestSession(
    guestSession.sessionTokenHash,
    roomId,
  );
  return (
    <RoomBalanceView
      detail={loaded.ok ? loaded.data.detail : null}
      provisionalBalance={loaded.ok ? loaded.data.provisionalBalance : null}
      finalizedBalance={loaded.ok ? loaded.data.finalizedBalance : null}
      error={loaded.ok ? undefined : loaded.error}
      viewerMode="guest"
    />
  );
}

export default function RoomBalancePage({ params }: { params: Promise<{ roomId: string }> }) {
  return (
    <Suspense fallback={<BalanceFallback />}>
      <BalanceContent params={params} />
    </Suspense>
  );
}
