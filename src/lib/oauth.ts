import type { Session } from '@supabase/supabase-js';
import { getSupabase, isAuthConfigured } from '@/lib/supabase';
import { isNativeApp, NativeBridge } from '@/lib/native';

export type OAuthProvider = 'google' | 'apple';
export type OAuthPurpose = 'signIn' | 'delete';

// Each provider shows only once it is set up in Supabase (and, for the app,
// with Apple and Google): docs/auth/google-apple-setup.md.
const on = (value: string | undefined) => value === '1' || value === 'true';
const GOOGLE = on(process.env.NEXT_PUBLIC_AUTH_GOOGLE);
const APPLE = on(process.env.NEXT_PUBLIC_AUTH_APPLE);
const GOOGLE_IOS_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '';

/** The providers this build offers, in the order their buttons are drawn. */
export function oauthProviders(native = isNativeApp()): OAuthProvider[] {
  if (!isAuthConfigured) return [];
  // App Review 4.8: an app that offers Google sign-in offers Apple's too.
  const google = GOOGLE && (!native || (APPLE && /^[\w-]+\.apps\.googleusercontent\.com$/.test(GOOGLE_IOS_CLIENT_ID)));
  return [...(google ? ['google' as const] : []), ...(APPLE ? ['apple' as const] : [])];
}

/** How an account confirms its deletion: its password, or signing in again. */
export function deletionMethod(providers: readonly string[]): 'password' | OAuthProvider {
  const offered = oauthProviders();
  // Apple's tokens are revoked on deletion, which takes a fresh Apple sign-in.
  if (providers.includes('apple') && offered.includes('apple')) return 'apple';
  if (providers.includes('email') || !providers.length) return 'password';
  if (providers.includes('google') && offered.includes('google')) return 'google';
  return 'password';
}

// A sign-in on the web leaves the page; what it was for waits in the tab.
const INTENT_KEY = 'pll-app:oauth-intent:v1';
const INTENT_TTL = 10 * 60_000;
export type Intent = { provider: OAuthProvider; purpose: OAuthPurpose; userId: string | null; at: number };

function writeIntent(intent: Intent | null) {
  try {
    if (intent) sessionStorage.setItem(INTENT_KEY, JSON.stringify(intent));
    else sessionStorage.removeItem(INTENT_KEY);
  } catch { /* Private mode: the sign-in still works, without its follow-up. */ }
}

function takeOAuthIntent(): Intent | null {
  let raw: string | null = null;
  try { raw = sessionStorage.getItem(INTENT_KEY); } catch { return null; }
  writeIntent(null);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Intent>;
    if ((value.provider !== 'google' && value.provider !== 'apple') ||
      (value.purpose !== 'signIn' && value.purpose !== 'delete') ||
      typeof value.at !== 'number' || Date.now() - value.at > INTENT_TTL || Date.now() < value.at) return null;
    return { provider: value.provider, purpose: value.purpose, userId: typeof value.userId === 'string' ? value.userId : null, at: value.at };
  } catch { return null; }
}

/**
 * The web sign-in this page came back from, if it did: its intent, and
 * whether the provider or Supabase sent an error instead of a session. An
 * error is cleared from the address before Supabase reads it.
 */
export function readOAuthReturn(): { intent: Intent; error: boolean } | null {
  const intent = takeOAuthIntent();
  if (!intent) return null;
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const query = new URLSearchParams(window.location.search);
  const error = hash.has('error') || query.has('error');
  if (!error && !hash.has('access_token')) return null;
  if (error) window.history.replaceState(window.history.state, '', window.location.pathname);
  return { intent, error };
}

export class OAuthCanceled extends Error {}

function randomString(bytes = 32) {
  const values = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(values, (value) => value.toString(16).padStart(2, '0')).join('');
}
async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
}
const canceled = (error: unknown) => !!error && typeof error === 'object' && 'code' in error && error.code === 'canceled';

/**
 * Signs in with Google or Apple. On the web the page leaves for the provider
 * and comes back to /account (the promise never settles); in the app the
 * system's sheet signs in and Supabase takes its ID token. The app's Apple
 * sign-in returns the authorization code, which a deletion revokes.
 */
export async function signInWithProvider(provider: OAuthProvider, purpose: OAuthPurpose, userId: string | null): Promise<{ session: Session; appleCode?: string }> {
  const client = getSupabase();
  if (!client) throw new Error('Authentication is not configured');
  if (!isNativeApp()) {
    writeIntent({ provider, purpose, userId, at: Date.now() });
    const { error } = await client.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}/account`,
        // A deletion is confirmed by signing in again, not by a remembered choice.
        queryParams: provider === 'google' ? { prompt: purpose === 'delete' ? 'login' : 'select_account' } : undefined,
      },
    });
    if (error) { writeIntent(null); throw error; }
    return new Promise(() => {});
  }
  const nonce = randomString();
  const hashed = await sha256Hex(nonce);
  let token: string;
  let appleCode: string | undefined;
  try {
    if (provider === 'apple') {
      const result = await NativeBridge.signInWithApple({ nonce: hashed });
      token = result.idToken;
      appleCode = result.authorizationCode;
    } else {
      token = (await NativeBridge.signInWithGoogle({ clientId: GOOGLE_IOS_CLIENT_ID, nonce: hashed })).idToken;
    }
  } catch (error) {
    if (canceled(error)) throw new OAuthCanceled();
    throw error;
  }
  const { data, error } = await client.auth.signInWithIdToken({ provider, token, nonce });
  if (error) throw error;
  return { session: data.session, appleCode };
}
