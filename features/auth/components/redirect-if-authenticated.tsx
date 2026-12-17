import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { ensureCurrentUserSynced } from "@/features/auth/services/jit-sync";
import { sanitizePostAuthRedirect } from "@/features/auth/services/auth-routes";
import { resolveOrSyncInternalUserId } from "@/features/auth/services/server-auth-core";
import { createServerSupabaseClient } from "@/lib/supabase/server";

interface RedirectIfAuthenticatedProps {
  children: ReactNode;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

async function AuthGateInner({ children, searchParams }: RedirectIfAuthenticatedProps) {
  const params = searchParams ? await searchParams : {};
  const authError = typeof params.authError === "string" ? params.authError : undefined;

  if (authError) {
    return <>{children}</>;
  }

  const { isAuthenticated, userId } = await auth();
  if (!isAuthenticated || !userId) {
    return <>{children}</>;
  }

  const supabase = createServerSupabaseClient();
  let hasActiveInternalUser = false;

  try {
    const internalId = await resolveOrSyncInternalUserId({
      findActiveInternalUserId: async () => {
        const { data, error } = await supabase
          .from("users")
          .select("id")
          .is("deleted_at", null)
          .maybeSingle();
        return !error && data && typeof data.id === "string" ? data.id : null;
      },
      syncCurrentUser: () => ensureCurrentUserSynced(),
    });
    hasActiveInternalUser = Boolean(internalId);
  } catch {
    hasActiveInternalUser = false;
  }

  if (hasActiveInternalUser) {
    const rawTarget = typeof params.redirect_url === "string" ? params.redirect_url : undefined;
    redirect(sanitizePostAuthRedirect(rawTarget));
  }

  return <>{children}</>;
}

function AuthPageFallback() {
  return (
    <div className="bg-background flex min-h-screen items-center justify-center px-4">
      <Skeleton className="h-[460px] w-full max-w-md rounded-2xl" />
    </div>
  );
}

export function RedirectIfAuthenticated({ children, searchParams }: RedirectIfAuthenticatedProps) {
  return (
    <Suspense fallback={<AuthPageFallback />}>
      <AuthGateInner searchParams={searchParams}>{children}</AuthGateInner>
    </Suspense>
  );
}
