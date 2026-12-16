import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { RoomBalanceView } from "@/features/rooms/components/room-balance-view";
import { MOCK_ROOMS } from "@/features/rooms/fixtures/mock-rooms";

export function generateStaticParams() {
  return MOCK_ROOMS.map((room) => ({
    roomId: room.id,
  }));
}

function BalanceFallback() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-28 w-full rounded-2xl" />
      <Skeleton className="h-64 w-full rounded-2xl" />
    </div>
  );
}

async function BalanceContent({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  return <RoomBalanceView roomId={roomId} />;
}

export default function RoomBalancePage({ params }: { params: Promise<{ roomId: string }> }) {
  return (
    <Suspense fallback={<BalanceFallback />}>
      <BalanceContent params={params} />
    </Suspense>
  );
}
