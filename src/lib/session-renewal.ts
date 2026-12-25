// Which answer to a session's renewal ends the session.
//
// Supabase's client removes the stored session on any refusal it does not
// know as a server's trouble: also on "too many requests", and on the error
// page of a gateway on the way. Only Auth's own word that the session is over
// may end it; anything else is handed on as "no answer", which leaves the
// session and is tried again.
//
// Free of the app's modules, so scripts/verify-account-storage.mts can drive it.

/**
 * Auth's names for a session that is over: all that its refresh token grant
 * refuses with (supabase/auth, internal/tokens/service.go and
 * internal/api/token_refresh.go; `validation_failed` is a token it never
 * made), and a user who is gone.
 */
const OVER: ReadonlySet<unknown> = new Set([
  'refresh_token_not_found', 'refresh_token_already_used', 'validation_failed',
  'session_not_found', 'session_expired', 'user_not_found', 'user_banned',
]);
/** After a refusal that was not Auth's, the client's quick tries are answered here this long, so fewer go out. */
const REST_MS = 10_000;

async function saysOver(refusal: Response): Promise<boolean> {
  try {
    const { code, error_code: errorCode } = await refusal.clone().json() as { code?: unknown; error_code?: unknown };
    return OVER.has(code) || OVER.has(errorCode);
  } catch { return false; }
}

export const isRenewal = (input: unknown) => typeof input === 'string' && input.includes('/auth/v1/token?grant_type=refresh_token');

export function createRenewal(now = Date.now) {
  let restUntil = 0;
  // 503 is a server's trouble to the client.
  const noAnswer = () => new Response(null, { status: 503 });
  return async (ask: () => Promise<Response>): Promise<Response> => {
    if (now() < restUntil) return noAnswer();
    const response = await ask();
    if (response.ok || await saysOver(response)) return response;
    if (response.status < 500) restUntil = now() + REST_MS;
    return noAnswer();
  };
}
