"use client";

import "client-only";

import { useAuth } from "@clerk/nextjs";
import { useMemo } from "react";
import { createSupabaseClient } from "@/lib/supabase/client-factory";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

/** Use from Client Components; Clerk's hook supplies the current session token on demand. */
export function useSupabaseClient() {
  const { getToken } = useAuth();

  return useMemo(() => {
    const { url, publishableKey } = getSupabasePublicConfig();
    return createSupabaseClient({ url, publishableKey, accessToken: getToken });
  }, [getToken]);
}
