import "server-only";

import { createClient } from "@supabase/supabase-js";
import { requireServerEnv } from "@/lib/env";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

/**
 * Creates a server-only Supabase admin client using `SUPABASE_SERVICE_ROLE_KEY`.
 * Strictly restricted to trusted backend flows without user session (e.g., verified webhooks).
 */
export function createAdminSupabaseClient() {
  const { url } = getSupabasePublicConfig();
  const { SUPABASE_SERVICE_ROLE_KEY } = requireServerEnv(["SUPABASE_SERVICE_ROLE_KEY"]);

  return createClient(url, SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
