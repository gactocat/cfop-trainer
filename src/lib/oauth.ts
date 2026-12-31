import type { Session, User } from '@supabase/supabase-js';
import { getSupabase, isAuthConfigured } from '@/lib/supabase';
import type { MessageKey } from '@/i18n/messages';
import { isAndroidApp, isNativeApp, NativeBridge } from '@/lib/native';
import { noteTrial } from '@/lib/smart-cube/cube-trial';
import { GOOGLE_RETURN_PATH, RETURN_OFFLINE_HASH, takeGoogleAnswer } from '@/lib/google-return';

export type OAuthProvider = 'google' | 'apple';
export type OAuthPurpose = 'signIn' | 'delete';

// Each provider shows only once it is set up in Supabase (and, for the app,
// with Apple and Google): docs/auth/google-apple-setup.md.
const on = (value: string | undefined) => value === '1' || value === 'true';
const GOOGLE = on(process.env.NEXT_PUBLIC_AUTH_GOOGLE);
const APPLE = on(process.env.NEXT_PUBLIC_AUTH_APPLE);
const GOOGLE_IOS_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '';

// With the web client's ID set, Google returns to this site where that address
// is registered with it, and never goes through Supabase: Google refuses
// Supabase's callback while the brand is verified. Without it, or on another
// origin, Supabase's redirect is used, which needs that callback registered
// again (docs/auth/google-apple-setup.md).
const GOOGLE_WEB_CLIENT_ID = (process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '').trim();
// The iOS app signs in natively and never comes back this way: its build has no addresses.
const GOOGLE_RETURN_ORIGINS = process.env.NEXT_PUBLIC_NATIVE_APP === '1' ? [] : ['https://cfop.app', 'http://localhost:3000'];
const CLIENT_ID = /^[\w-]+\.apps\.googleusercontent\.com$/;
const returnsHere = () => CLIENT_ID.test(GOOGLE_WEB_CLIENT_ID) && GOOGLE_RETURN_ORIGINS.includes(window.location.origin);

/** The providers this build offers, in the order their buttons are drawn. */
export function oauthProviders(native = isNativeApp()): OAuthProvider[] {
  if (!isAuthConfigured) return [];
  // Android has no Apple sign-in yet (`appleElsewhere`), and its Google sheet gives a token for the website's client.
  if (native && isAndroidApp()) return GOOGLE && CLIENT_ID.test(GOOGLE_WEB_CLIENT_ID) ? ['google'] : [];
  // App Review 4.8: an app that offers Google sign-in offers Apple's too.
  const google = GOOGLE && (!native || (APPLE && CLIENT_ID.test(GOOGLE_IOS_CLIENT_ID)));
  return [...(google ? ['google' as const] : []), ...(APPLE ? ['apple' as const] : [])];
}

/** What a sign-in that failed says: only the providers the app offers are named. */
export const providerFailed = () => (isAndroidApp() ? 'account.providerFailed.android' : 'account.providerFailed');

/** Accounts made with Apple exist and this app cannot sign in to them so: the Android app, which says what to do instead. */
export const appleElsewhere = () => isAuthConfigured && APPLE && isAndroidApp();

/** How an account confirms its deletion: its password, or signing in again; `website` where this app cannot. */
export function deletionMethod(providers: readonly string[]): 'password' | 'website' | OAuthProvider {
  const offered = oauthProviders();
  // Apple's tokens are revoked on deletion, which takes a fresh Apple sign-in.
  if (providers.includes('apple') && offered.includes('apple')) return 'apple';
  if (providers.includes('apple') && appleElsewhere()) return 'website';
  if (providers.includes('email') || !providers.length) return 'password';
  if (providers.includes('google') && offered.includes('google')) return 'google';
  return 'password';
}

// A sign-in on the web leaves the page; what it was for waits in the tab.
const INTENT_KEY = 'pll-app:oauth-intent:v1';
const INTENT_TTL = 10 * 60_000;
export type Intent = { provider: OAuthProvider; purpose: OAuthPurpose; userId: string | null; at: number; google?: GoogleRequest };
/** What Google's answer at /auth/google must match: `state`, and the nonce Supabase checks the ID token against. */
type GoogleRequest = { state: string; nonce: string };

/** Whether it was kept. */
function writeIntent(intent: Intent | null): boolean {
  try {
    if (intent) sessionStorage.setItem(INTENT_KEY, JSON.stringify(intent));
    else sessionStorage.removeItem(INTENT_KEY);
    return true;
  } catch { return false; /* No room, or storage refused: a sign-in through Supabase (Apple's) still works, without its follow-up. */ }
}

/** The intent, once. One waiting for Google's return here is left alone by any other page. */
function takeOAuthIntent(atGoogle = false): Intent | null {
  let raw: string | null = null;
  try { raw = sessionStorage.getItem(INTENT_KEY); } catch { return null; }
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Intent>;
    if (value.google && !atGoogle) return null;
    writeIntent(null);
    if ((value.provider !== 'google' && value.provider !== 'apple') ||
      (value.purpose !== 'signIn' && value.purpose !== 'delete') ||
      typeof value.at !== 'number' || Date.now() - value.at > INTENT_TTL || Date.now() < value.at) return null;
    const google = value.google && typeof value.google.state === 'string' && typeof value.google.nonce === 'string' ? { state: value.google.state, nonce: value.google.nonce } : undefined;
    return { provider: value.provider, purpose: value.purpose, userId: typeof value.userId === 'string' ? value.userId : null, at: value.at, ...(google ? { google } : {}) };
  } catch {
    writeIntent(null);
    return null;
  }
}

/** A sign-in come back on the web: what it was for, or that it failed. */
export type OAuthReturn = { intent: Intent; error: boolean } | { intent: null; error: true };

// Auth makes an account and signs in to it in one transaction, milliseconds
// apart. A second sign-in, or a first one with Google to an account made by
// email, is at least a trip to the provider's page later.
const MADE_WITHIN_MS = 2000;

/**
 * Whether the sign-in that gave this user also made the account. Both times
 * are the server's: this device's clock may be wrong, and a session renewed
 * keeps the time of its sign-in.
 */
export function madeBySignIn({ created_at, last_sign_in_at }: Pick<User, 'created_at' | 'last_sign_in_at'>): boolean {
  const apart = Date.parse(last_sign_in_at ?? '') - Date.parse(created_at);
  return Math.abs(apart) < MADE_WITHIN_MS;
}

/**
 * The web sign-in this page came back from, if it did: its intent, and
 * whether the provider or Supabase sent an error instead of a session. An
 * error is cleared from the address before Supabase reads it.
 */
export function readOAuthReturn(): OAuthReturn | null {
  const intent = takeOAuthIntent();
  if (!intent) return null;
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const query = new URLSearchParams(window.location.search);
  const error = hash.has('error') || query.has('error');
  if (!error && !hash.has('access_token')) return null;
  if (error) window.history.replaceState(window.history.state, '', window.location.pathname);
  return { intent, error };
}

/**
 * What Supabase says of a link that signed nobody in, on /account: a link in
 * an email that has expired or was used before (`#error_code=otp_expired`), or
 * a provider's sign-in this tab no longer knows of. Cleared from the address,
 * so it is said once.
 */
export function takeLinkError(): 'link' | 'provider' | null {
  const { pathname, search, hash } = window.location;
  if (!/^\/account\/?$/.test(pathname)) return null;
  const said = [hash.slice(1), search.slice(1)].map((part) => new URLSearchParams(part)).find((part) => part.has('error') || part.has('error_code'));
  if (!said) return null;
  window.history.replaceState(window.history.state, '', pathname);
  return said.get('error_code') === 'otp_expired' ? 'link' : 'provider';
}

/** Back from Google without a connection (public/sw.js): said once, on the top page. */
export function takeOfflineReturn(): boolean {
  if (window.location.hash !== RETURN_OFFLINE_HASH) return false;
  takeOAuthIntent(true);
  window.history.replaceState(window.history.state, '', window.location.pathname);
  return true;
}

/**
 * Finishes Google's sign-in at /auth/google: its ID token goes to Supabase,
 * and nowhere else, if the answer is to this tab's own request. Anything
 * else (an error, no answer, one used before or too old) is a failure, and
 * nothing is sent.
 */
export async function finishGoogleReturn(): Promise<OAuthReturn> {
  const answer = takeGoogleAnswer();
  const intent = takeOAuthIntent(true);
  const token = answer.get('id_token');
  const failed: OAuthReturn = { intent: null, error: true };
  const client = getSupabase();
  if (!client || !intent?.google || answer.get('state') !== intent.google.state || answer.has('error') || !token) return failed;
  try {
    // A stored session may be renewed just now; it must not take the new one's place.
    await client.auth.initialize();
    const { error } = await client.auth.signInWithIdToken({ provider: 'google', token, nonce: intent.google.nonce });
    return error ? failed : { intent, error: false };
  } catch { return failed; }
}

export class OAuthCanceled extends Error {}
/** A sign-in that could not be, with words of its own for why. */
export class OAuthImpossible extends Error {
  readonly messageKey: MessageKey;
  constructor(messageKey: MessageKey) { super(messageKey); this.messageKey = messageKey; }
}

function randomString(bytes = 32) {
  const values = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(values, (value) => value.toString(16).padStart(2, '0')).join('');
}
async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
}
const codeOf = (error: unknown) => (error && typeof error === 'object' && 'code' in error ? error.code : undefined);

/** Never settles, unless this page is come back to as it was left: then the person turned back. */
const untilBack = () => new Promise<never>((_, reject) => {
  window.addEventListener('pageshow', (event) => { if (event.persisted) reject(new OAuthCanceled()); });
});

/**
 * Leaves for Google's sign-in, which returns to /auth/google with an ID
 * token. Fails, and stays, when the tab cannot keep what the answer must
 * match. Google gets the nonce's SHA-256, Supabase the nonce.
 */
async function leaveForGoogle(purpose: OAuthPurpose, userId: string | null, prompt: string): Promise<never> {
  const google = { state: randomString(), nonce: randomString() };
  const hashed = await sha256Hex(google.nonce);
  if (!writeIntent({ provider: 'google', purpose, userId, at: Date.now(), google })) throw new Error('The sign-in cannot be kept in this tab');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: GOOGLE_WEB_CLIENT_ID, redirect_uri: `${window.location.origin}${GOOGLE_RETURN_PATH}`,
    response_type: 'id_token', scope: 'openid email profile', nonce: hashed, state: google.state, prompt,
  }).toString();
  window.location.assign(url.href);
  return untilBack();
}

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
    // A deletion is confirmed by signing in again, not by a remembered choice.
    const prompt = purpose === 'delete' ? 'login' : 'select_account';
    if (provider === 'google' && returnsHere()) return leaveForGoogle(purpose, userId, prompt);
    writeIntent({ provider, purpose, userId, at: Date.now() });
    const { error } = await client.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}/account`,
        queryParams: provider === 'google' ? { prompt } : undefined,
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
      token = (await NativeBridge.signInWithGoogle({ clientId: isAndroidApp() ? GOOGLE_WEB_CLIENT_ID : GOOGLE_IOS_CLIENT_ID, nonce: hashed })).idToken;
    }
  } catch (error) {
    if (process.env.NEXT_PUBLIC_CUBE_TRIAL === '1') noteTrial(`sign-in with ${provider}: ${String((error as { data?: { said?: string } }).data?.said ?? error)}`);
    const code = codeOf(error);
    if (code === 'canceled') throw new OAuthCanceled();
    if (code === 'no-account') throw new OAuthImpossible('account.googleNoAccount');
    if (code === 'unavailable') throw new OAuthImpossible('account.googleUnavailable');
    throw error;
  }
  const { data, error } = await client.auth.signInWithIdToken({ provider, token, nonce });
  if (error) throw error;
  return { session: data.session, appleCode };
}
