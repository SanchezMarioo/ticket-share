import "server-only";

import { auth } from "@clerk/nextjs/server";
import { createClerkAccessTokenProvider } from "@/lib/auth/clerk-access-token";
import { createSupabaseClient } from "@/lib/supabase/client-factory";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

/** Use in Server Components, Route Handlers, and Server Actions. Never use a service-role key. */
export function createServerSupabaseClient() {
  const { url, publishableKey } = getSupabasePublicConfig();
  const accessToken = createClerkAccessTokenProvider(async () => {
    const clerkSession = await auth();
    return {
      userId: clerkSession.userId,
      getToken: () => clerkSession.getToken(),
    };
  });

  return createSupabaseClient({ url, publishableKey, accessToken });
}
