import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import {
  isPrivateAppPath,
  isPublicRoomEntryPath,
  isPublicWebhookPath,
  isRoomSessionCapablePath,
} from "@/features/auth/services/auth-routes";
import { GUEST_SESSION_COOKIE_NAME } from "@/features/auth/services/guest-session-constants";

const handleClerk = clerkMiddleware(async (auth, request) => {
  const { pathname, search } = request.nextUrl;

  if (isPublicWebhookPath(pathname) || isPublicRoomEntryPath(pathname)) {
    return NextResponse.next();
  }

  if (isPrivateAppPath(pathname)) {
    const { isAuthenticated } = await auth();
    if (!isAuthenticated) {
      // Room detail routes accept an opaque HttpOnly guest session cookie verified by the server page.
      if (isRoomSessionCapablePath(pathname) && request.cookies.has(GUEST_SESSION_COOKIE_NAME)) {
        return NextResponse.next();
      }

      const signInUrl = new URL("/sign-in", request.url);
      signInUrl.searchParams.set("redirect_url", `${pathname}${search}`);
      return NextResponse.redirect(signInUrl);
    }
  }

  return NextResponse.next();
});

export default function proxy(request: NextRequest, event: NextFetchEvent) {
  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || !process.env.CLERK_SECRET_KEY) {
    return NextResponse.next();
  }

  return handleClerk(request, event);
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
    "/__clerk/(.*)",
  ],
};
