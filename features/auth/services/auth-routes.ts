export const AUTH_ROUTES = ["/sign-in", "/sign-up", "/forgot-password", "/verify-email"] as const;

export const PRIVATE_CLERK_ONLY_PATHS = ["/dashboard", "/rooms/new"] as const;

export const PUBLIC_ROOM_ENTRY_PATHS = ["/rooms/join"] as const;

export const PUBLIC_WEBHOOK_PREFIX = "/api/webhooks/";

export function isAuthRoutePath(pathname: string): boolean {
  return AUTH_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

export function isPublicRoomEntryPath(pathname: string): boolean {
  return PUBLIC_ROOM_ENTRY_PATHS.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
}

export function isRoomSessionCapablePath(pathname: string): boolean {
  if (!pathname.startsWith("/rooms/")) {
    return false;
  }
  if (pathname === "/rooms/new" || pathname.startsWith("/rooms/new/")) {
    return false;
  }
  if (isPublicRoomEntryPath(pathname)) {
    return false;
  }
  return true;
}

export function isPrivateAppPath(pathname: string): boolean {
  return (
    PRIVATE_CLERK_ONLY_PATHS.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    ) || isRoomSessionCapablePath(pathname)
  );
}

export function isPublicWebhookPath(pathname: string): boolean {
  return pathname.startsWith(PUBLIC_WEBHOOK_PREFIX);
}

export function sanitizePostAuthRedirect(target: string | null | undefined): string {
  if (!target) return "/dashboard";
  const trimmed = target.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return "/dashboard";
  }
  if (isAuthRoutePath(trimmed) || trimmed.startsWith("/sso-callback")) {
    return "/dashboard";
  }
  return trimmed;
}
