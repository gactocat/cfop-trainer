// The server's check that a request comes from a developer: the account's
// access token is checked with Supabase Auth, then the database is asked
// `is_developer()` as that account (the same function the app asks,
// developer-store.ts). Used by the developers' server routes
// (/api/dev-note, /api/reports).

const TIMEOUT_MS = 10000;
/** Before the database is asked again after it turned a good token away. */
const AGAIN_MS = 1000;

export type DeveloperCheck =
  | { ok: true; userId: string; asUser: Record<string, string> }
  | { ok: false; status: 401 | 403 | 503; reason: string };

/** The bearer token of an `Authorization` header, if any. */
export const bearerToken = (request: Request) => /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];

async function turnedAway(answer: Response): Promise<boolean> {
  if (answer.status !== 401) return false;
  try { return ((await answer.clone().json()) as { code?: unknown }).code === 'PGRST303'; } catch { return false; }
}

/**
 * The database asked as an account whose token Auth has just taken. Now and
 * then it turns such a token away all the same (PGRST303, docs/accounts.md,
 * "A good token refused"): then it is asked once more.
 */
export async function askDatabase(fetcher: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  const ask = () => fetcher(url, { ...init, cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  const answer = await ask();
  if (!await turnedAway(answer)) return answer;
  await new Promise((resolve) => { setTimeout(resolve, AGAIN_MS); });
  return ask();
}

/** Throws only when Supabase cannot be reached. */
export async function checkDeveloper(request: Request, options: {
  supabaseUrl?: string;
  supabaseKey?: string;
  fetcher: typeof fetch;
}): Promise<DeveloperCheck> {
  const supabase = options.supabaseUrl?.replace(/\/+$/, '');
  if (!supabase || !options.supabaseKey) return { ok: false, status: 503, reason: 'not configured' };
  const token = bearerToken(request);
  if (!token) return { ok: false, status: 401, reason: 'token' };
  const asUser = { apikey: options.supabaseKey, Authorization: `Bearer ${token}` };
  // The token is the signed-in account's (Auth also refuses one signed out or deleted).
  const user = await options.fetcher(`${supabase}/auth/v1/user`, { headers: asUser, cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  const userId = user.ok ? ((await user.json()) as { id?: unknown }).id : null;
  if (typeof userId !== 'string') return { ok: false, status: 401, reason: 'token' };
  const developer = await askDatabase(options.fetcher, `${supabase}/rest/v1/rpc/is_developer`, {
    method: 'POST', headers: { ...asUser, 'Content-Type': 'application/json' }, body: '{}',
  });
  if (!developer.ok || (await developer.json()) !== true) return { ok: false, status: 403, reason: 'not a developer' };
  return { ok: true, userId, asUser };
}
