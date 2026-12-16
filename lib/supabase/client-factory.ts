import { createClient } from "@supabase/supabase-js";

export interface SupabaseClientConfig {
  url: string;
  publishableKey: string;
  accessToken: () => Promise<string | null>;
  fetch?: typeof fetch;
}

/** Creates a Supabase client that always asks its identity provider for a fresh token. */
export function createSupabaseClient({
  url,
  publishableKey,
  accessToken,
  fetch: fetchImplementation,
}: SupabaseClientConfig) {
  return createClient(url, publishableKey, {
    accessToken,
    ...(fetchImplementation ? { global: { fetch: fetchImplementation } } : {}),
  });
}
