import { auth, currentUser } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { convertActiveGuestCookieForCurrentUser } from "@/features/auth/services/guest-session";
import { ensureCurrentUserSynced } from "@/features/auth/services/jit-sync";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function POST() {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    const supabase = createServerSupabaseClient();
    const { data: existing } = await supabase
      .from("users")
      .select("id, email, display_name, short_name, avatar_url")
      .is("deleted_at", null)
      .maybeSingle();

    if (existing && typeof existing.id === "string") {
      const clerkUser = await currentUser();
      const clerkPrimaryEmail =
        clerkUser?.emailAddresses.find((item) => item.id === clerkUser.primaryEmailAddressId)
          ?.emailAddress ??
        clerkUser?.emailAddresses[0]?.emailAddress ??
        null;

      // Preserve user-customized TicketShare names/avatar while propagating verified email updates.
      if (!clerkPrimaryEmail || clerkPrimaryEmail.trim() === existing.email) {
        const guestConversion = await convertActiveGuestCookieForCurrentUser(supabase).catch(
          () => null,
        );
        return NextResponse.json({
          status: "synced",
          userId: existing.id,
          guestConversion,
        });
      }

      const { data: syncedId, error: rpcError } = await supabase.rpc("sync_current_user", {
        p_email: clerkPrimaryEmail.trim(),
        p_display_name: existing.display_name,
        p_short_name: existing.short_name,
        p_avatar_url: existing.avatar_url,
      });

      if (rpcError || typeof syncedId !== "string") {
        throw new Error(rpcError?.message ?? "Failed to update synchronized email.");
      }

      const guestConversion = await convertActiveGuestCookieForCurrentUser(supabase).catch(
        () => null,
      );
      return NextResponse.json({
        status: "synced",
        userId: syncedId,
        guestConversion,
      });
    }

    const result = await ensureCurrentUserSynced();
    if (result.status !== "synced") {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    return NextResponse.json({
      status: "synced",
      userId: result.userId,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    if (message.includes("deleted")) {
      return NextResponse.json({ error: "Account unavailable" }, { status: 403 });
    }

    return NextResponse.json({ error: "Identity synchronization failed" }, { status: 500 });
  }
}
