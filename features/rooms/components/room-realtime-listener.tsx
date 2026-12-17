"use client";

import { useAuth } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useSupabaseClient } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";

type RealtimeConnectionState = "connecting" | "connected" | "unavailable";

interface RoomRealtimeListenerProps {
  roomId: string;
}

/**
 * Subscribes exclusively to the private Broadcast channel `room:{roomId}:activity`
 * with Clerk JWT authentication (`setAuth`), triggering `router.refresh()` on events.
 */
export function RoomRealtimeListener({ roomId }: RoomRealtimeListenerProps) {
  const router = useRouter();
  const { getToken, isSignedIn } = useAuth();
  const supabase = useSupabaseClient();
  const [status, setStatus] = useState<RealtimeConnectionState>("connecting");
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const displayStatus: RealtimeConnectionState = !isSignedIn ? "unavailable" : status;

  useEffect(() => {
    if (!isSignedIn) {
      return;
    }

    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    function scheduleRefresh() {
      if (refreshTimerRef.current !== null) {
        clearTimeout(refreshTimerRef.current);
      }
      refreshTimerRef.current = setTimeout(() => {
        refreshTimerRef.current = null;
        router.refresh();
      }, 200);
    }

    async function connectChannel() {
      const token = await getToken();
      if (cancelled || !token) {
        if (!cancelled) {
          setStatus("unavailable");
        }
        return;
      }

      try {
        await supabase.realtime.setAuth(token);
      } catch {
        if (!cancelled) {
          setStatus("unavailable");
        }
        return;
      }

      if (cancelled) {
        return;
      }

      channel = supabase
        .channel(`room:${roomId}:activity`, {
          config: { private: true },
        })
        .on("broadcast", { event: "*" }, () => {
          scheduleRefresh();
        })
        .subscribe((subscriptionStatus) => {
          if (cancelled) {
            return;
          }
          if (subscriptionStatus === "SUBSCRIBED") {
            setStatus("connected");
            return;
          }
          if (
            subscriptionStatus === "CHANNEL_ERROR" ||
            subscriptionStatus === "TIMED_OUT" ||
            subscriptionStatus === "CLOSED"
          ) {
            setStatus("unavailable");
          }
        });
    }

    void connectChannel();

    return () => {
      cancelled = true;
      if (refreshTimerRef.current !== null) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
      if (channel) {
        void supabase.removeChannel(channel);
      }
    };
  }, [getToken, isSignedIn, roomId, router, supabase]);

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px]",
        displayStatus === "connected"
          ? "border-success-border bg-success-surface text-success-foreground"
          : displayStatus === "connecting"
            ? "border-border bg-secondary text-muted-foreground"
            : "border-warning-border bg-warning-surface text-warning-foreground",
      )}
      aria-live="polite"
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          displayStatus === "connected"
            ? "bg-success-foreground"
            : displayStatus === "connecting"
              ? "bg-muted-foreground animate-pulse"
              : "bg-warning-foreground",
        )}
        aria-hidden="true"
      />
      <span>
        {displayStatus === "connected"
          ? "Sincronización en vivo"
          : displayStatus === "connecting"
            ? "Conectando canal..."
            : "Modo manual (sin live)"}
      </span>
    </span>
  );
}
