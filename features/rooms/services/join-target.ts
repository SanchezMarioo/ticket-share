import { z } from "zod";
import { ROOM_CODE_REGEX } from "@/features/rooms/schemas/room.schema";

const uuidSchema = z.string().uuid();

export type ParsedJoinTarget =
  { roomCode: string } | { invitationToken: string } | { roomId: string };

/**
 * Extracts a room code, invitation token, or room UUID from user input or pasted share URLs.
 */
export function parseJoinTargetInput(rawValue: string): ParsedJoinTarget | null {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return null;
  }

  if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("/")) {
    try {
      const url = new URL(trimmed, "https://ticketshare.local");
      const tokenParam = url.searchParams.get("token")?.trim();
      if (tokenParam && tokenParam.length >= 16) {
        return { invitationToken: tokenParam };
      }

      const codeParam = url.searchParams.get("code")?.trim().toUpperCase();
      if (codeParam && ROOM_CODE_REGEX.test(codeParam)) {
        return { roomCode: codeParam };
      }

      const roomParam = url.searchParams.get("room")?.trim();
      if (roomParam && uuidSchema.safeParse(roomParam).success) {
        return { roomId: roomParam };
      }

      const segments = url.pathname.split("/").filter(Boolean);
      if (segments[0] === "rooms" && segments[1] && uuidSchema.safeParse(segments[1]).success) {
        return { roomId: segments[1] };
      }
    } catch {
      return null;
    }
  }

  if (uuidSchema.safeParse(trimmed).success) {
    return { roomId: trimmed };
  }

  const normalizedCode = trimmed.toUpperCase();
  if (ROOM_CODE_REGEX.test(normalizedCode)) {
    return { roomCode: normalizedCode };
  }

  if (trimmed.length >= 16 && trimmed.length <= 256) {
    return { invitationToken: trimmed };
  }

  return null;
}
