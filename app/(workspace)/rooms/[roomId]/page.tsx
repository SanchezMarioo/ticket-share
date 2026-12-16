import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { RoomWorkspaceView } from "@/features/rooms/components/room-workspace-view";
import { MOCK_ROOMS } from "@/features/rooms/fixtures/mock-rooms";

export function generateStaticParams() {
  return MOCK_ROOMS.map((room) => ({
    roomId: room.id,
  }));
}

function RoomFallback() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-32 w-full rounded-2xl" />
      <Skeleton className="h-64 w-full rounded-2xl" />
    </div>
  );
}

async function RoomContent({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  return <RoomWorkspaceView roomId={roomId} />;
}

export default function RoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  return (
    <Suspense fallback={<RoomFallback />}>
      <RoomContent params={params} />
    </Suspense>
  );
}
