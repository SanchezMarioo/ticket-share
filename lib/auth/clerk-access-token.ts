export interface VerifiedClerkSession {
  userId: string | null;
  getToken: () => Promise<string | null>;
}

/**
 * Creates a token callback from Clerk's verified request session. A missing user has no identity;
 * token acquisition failures intentionally propagate instead of silently downgrading the request.
 */
export function createClerkAccessTokenProvider(
  getVerifiedSession: () => Promise<VerifiedClerkSession>,
): () => Promise<string | null> {
  return async () => {
    const session = await getVerifiedSession();
    if (!session.userId) return null;
    return session.getToken();
  };
}
