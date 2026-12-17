import { ProtectedWorkspacePage } from "@/features/auth/components/protected-workspace-page";
import { CreateRoomWizard } from "@/features/rooms/components/create-room-wizard";

export default function CreateRoomPage() {
  return (
    <ProtectedWorkspacePage>
      <CreateRoomWizard />
    </ProtectedWorkspacePage>
  );
}
