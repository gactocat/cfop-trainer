// Sign in with Apple's key (.p8), for revoking a deleted account's Apple tokens.
export type AppleConfiguration = {
  teamId: string;
  keyId: string;
  privateKey: string;
  /** The Services ID: the web sign-in's client. */
  servicesId: string;
  /** The app's bundle ID: the app's sign-in's client. */
  bundleId: string;
};

type Configuration = {
  url: string;
  anonKey: string;
  serviceKey: string;
  apple?: AppleConfiguration | null;
  fetcher?: typeof fetch;
  now?: () => number;
};

type AppleToken = { code: string } | { refreshToken: string } | { accessToken: string };
// A deletion without the password needs a sign-in this recent.
const REAUTH_SECONDS = 10 * 60;

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64url = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=')), (char) => char.charCodeAt(0));

// The newest sign-in (amr) in an access token that Auth has already accepted.
function lastSignIn(token: string): number {
  try {
    const claims = JSON.parse(new TextDecoder().decode(fromBase64url(token.split('.')[1] ?? '')));
    if (!Array.isArray(claims?.amr)) return 0;
    return Math.max(0, ...claims.amr.map((entry: { timestamp?: unknown }) => typeof entry?.timestamp === 'number' ? entry.timestamp : 0));
  } catch { return 0; }
}

async function appleClientSecret(apple: AppleConfiguration, clientId: string, now: number) {
  const pem = apple.privateKey.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const key = await crypto.subtle.importKey('pkcs8', fromBase64url(pem), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const encode = (value: unknown) => base64url(new TextEncoder().encode(JSON.stringify(value)));
  const input = `${encode({ alg: 'ES256', kid: apple.keyId })}.${encode({
    iss: apple.teamId, iat: now, exp: now + 300, aud: 'https://appleid.apple.com', sub: clientId,
  })}`;
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(input));
  return `${input}.${base64url(new Uint8Array(signature))}`;
}

// Apple requires an account's tokens to be revoked when it is deleted. Only
// statuses are logged, never a token or the key.
async function revokeApple(apple: AppleConfiguration, token: AppleToken, fetcher: typeof fetch, now: number): Promise<boolean> {
  const post = (path: string, body: Record<string, string>) => fetcher(`https://appleid.apple.com/auth/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(), signal: AbortSignal.timeout(15000),
  });
  // An authorization code comes from the app, a token from the web sign-in.
  const clientId = 'code' in token ? apple.bundleId : apple.servicesId;
  const secret = await appleClientSecret(apple, clientId, now);
  let value: string;
  let hint: 'refresh_token' | 'access_token';
  if ('code' in token) {
    const exchanged = await post('token', { client_id: clientId, client_secret: secret, code: token.code, grant_type: 'authorization_code' });
    if (!exchanged.ok) { console.error('apple_token_exchange_failed', exchanged.status); return false; }
    const result = await exchanged.json();
    if (typeof result.refresh_token === 'string') { value = result.refresh_token; hint = 'refresh_token'; }
    else if (typeof result.access_token === 'string') { value = result.access_token; hint = 'access_token'; }
    else return false;
  } else if ('refreshToken' in token) { value = token.refreshToken; hint = 'refresh_token'; }
  else { value = token.accessToken; hint = 'access_token'; }
  const revoked = await post('revoke', { client_id: clientId, client_secret: secret, token: value, token_type_hint: hint });
  if (!revoked.ok) console.error('apple_revoke_failed', revoked.status);
  return revoked.ok;
}

function readAppleToken(value: unknown): AppleToken | null | undefined {
  if (value === undefined) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const entries = Object.entries(value);
  if (!entries.length) return null;
  if (entries.length !== 1) return undefined;
  const [[key, token]] = entries;
  if (!['code', 'refreshToken', 'accessToken'].includes(key) || typeof token !== 'string' || !token || token.length > 4096) return undefined;
  return { [key]: token } as AppleToken;
}

// capacitor://localhost is the iOS app's pages, https://localhost the Android app's.
const origins = new Set([
  'https://cfop.app', 'https://cfop-trainer-ten.vercel.app', 'capacitor://localhost', 'https://localhost',
  'http://localhost:3000', 'http://127.0.0.1:3000',
]);

export function createDeleteAccountHandler({ url, anonKey, serviceKey, apple = null, fetcher = fetch, now = () => Math.floor(Date.now() / 1000) }: Configuration) {
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get('origin');
    const headers: Record<string, string> = {
      'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Vary': 'Origin',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    };
    if (origin && origins.has(origin)) headers['Access-Control-Allow-Origin'] = origin;
    const respond = (status: number, code?: string) => new Response(code ? JSON.stringify({ code }) : null, { status, headers });
    if (origin && !origins.has(origin)) return respond(403, 'origin_not_allowed');
    if (request.method === 'OPTIONS') return respond(204);
    if (request.method !== 'POST') return respond(405, 'method_not_allowed');
    const authorization = request.headers.get('authorization');
    if (!authorization || !/^Bearer \S+$/i.test(authorization)) return respond(401, 'session_invalid');
    if (!request.headers.get('content-type')?.startsWith('application/json')) return respond(415, 'invalid_request');
    try {
      // Read a bounded body; passwords and tokens must never be logged.
      const reader = request.body?.getReader();
      if (!reader) return respond(400, 'invalid_request');
      let body = '';
      let bytes = 0;
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 8192) { await reader.cancel(); return respond(413, 'invalid_request'); }
        body += decoder.decode(value, { stream: true });
      }
      body += decoder.decode();
      let input: unknown;
      try { input = JSON.parse(body); } catch { return respond(400, 'invalid_request'); }
      if (!input || typeof input !== 'object' || Array.isArray(input)) return respond(400, 'invalid_request');
      const payload = input as Record<string, unknown>;
      const appleToken = readAppleToken(payload.apple);
      if (Object.keys(payload).some((key) => key !== 'password' && key !== 'confirm' && key !== 'apple') ||
        payload.confirm !== true || appleToken === undefined ||
        (payload.password !== undefined && (typeof payload.password !== 'string' || !payload.password || payload.password.length > 1024))) {
        return respond(400, 'invalid_request');
      }
      const password = payload.password as string | undefined;
      const call = (path: string, init: RequestInit) => fetcher(`${url}/auth/v1/${path}`, {
        ...init, signal: AbortSignal.timeout(15000),
      });
      // Resolve the user on the server; never accept a client-supplied user id.
      const current = await call('user', { headers: { apikey: anonKey, Authorization: authorization } });
      if (!current.ok) return respond(current.status >= 500 ? 503 : 401, 'session_invalid');
      const user = await current.json();
      if (typeof user.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(user.id)) return respond(401, 'session_invalid');
      const providers: unknown[] = Array.isArray(user.app_metadata?.providers) ? user.app_metadata.providers : [];
      if (password !== undefined) {
        if (typeof user.email !== 'string') return respond(401, 'session_invalid');
        const verified = await call('token?grant_type=password', {
          method: 'POST', headers: { apikey: anonKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: user.email, password }),
        });
        if (!verified.ok) {
          if (verified.status === 429) return respond(429, 'rate_limited');
          return respond(verified.status >= 500 ? 503 : 403, verified.status >= 500 ? 'unavailable' : 'password_invalid');
        }
        const reauthenticated = await verified.json();
        if (reauthenticated.user?.id !== user.id) return respond(403, 'session_invalid');
      } else if (now() - lastSignIn(authorization.slice(7)) > REAUTH_SECONDS) {
        // Without a password (Google, Apple): a sign-in in the last minutes.
        return respond(403, 'reauthentication_required');
      }
      if (apple && providers.includes('apple')) {
        // Apple's tokens are revoked first; a failed revocation is logged and
        // does not keep the person's account from being deleted.
        if (!appleToken) return respond(403, 'reauthentication_required');
        try { await revokeApple(apple, appleToken, fetcher, now()); }
        catch { console.error('apple_revoke_failed'); }
      }
      // Hard deletion also cascades account_data and auth sessions in Postgres.
      const deleted = await call(`admin/users/${user.id}`, {
        method: 'DELETE', headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ should_soft_delete: false }),
      });
      if (!deleted.ok) return respond(503, 'delete_failed');
      return respond(204);
    } catch {
      return respond(503, 'unavailable');
    }
  };
}
