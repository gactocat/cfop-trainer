import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isNativeApp, nativeSessionStorage } from '@/lib/native';
import { createRenewal, isRenewal } from '@/lib/session-renewal';

export const isAuthConfigured = !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
let client: SupabaseClient | null = null;

/** Where Supabase keeps the session on this device: its own default, named so storedUserId can read it. */
const sessionKey = () => `sb-${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split('.')[0]}-auth-token`;
let nativeSession: string | null | undefined;
/** The app's session storage (the Keychain, read without waiting only here): what it last held is noted. */
const notedSessionStorage: typeof nativeSessionStorage = {
  async getItem(key) {
    const value = await nativeSessionStorage.getItem(key);
    if (key === sessionKey()) nativeSession = value;
    return value;
  },
  async setItem(key, value) {
    await nativeSessionStorage.setItem(key, value);
    if (key === sessionKey()) nativeSession = value;
  },
  async removeItem(key) {
    await nativeSessionStorage.removeItem(key);
    if (key === sessionKey()) nativeSession = null;
  },
};

type StoredUser = { id: string; email: string | null };
function userIn(stored: string | null): StoredUser | null {
  try {
    const user = (JSON.parse(stored ?? 'null') as { user?: { id?: unknown; email?: unknown } } | null)?.user;
    return typeof user?.id === 'string' ? { id: user.id, email: typeof user.email === 'string' ? user.email : null } : null;
  } catch { return null; }
}

/**
 * The user whose session is on this device, before it is checked or renewed
 * (which may need the network); null for none, undefined when that is not
 * known: not read yet, or storage that cannot be read. Supabase then keeps
 * the session in the page, so it is not "nobody".
 */
export function storedUserId(): string | null | undefined {
  if (!isAuthConfigured || typeof window === 'undefined') return null;
  let stored: string | null | undefined;
  try { stored = isNativeApp() ? nativeSession : window.localStorage.getItem(sessionKey()); } catch { return undefined; }
  return stored === undefined ? undefined : userIn(stored)?.id ?? null;
}

/** The stored session's user, reading the Keychain when it was not read yet; null for none, undefined when it cannot be read. */
export async function readStoredUser(): Promise<StoredUser | null | undefined> {
  if (!isAuthConfigured || typeof window === 'undefined') return null;
  try { return userIn(isNativeApp() ? await notedSessionStorage.getItem(sessionKey()) : window.localStorage.getItem(sessionKey())); }
  catch { return undefined; }
}

/** Remove the stored session without the server: signing out has to work offline too. */
export async function forgetStoredSession(): Promise<void> {
  if (isNativeApp()) await notedSessionStorage.removeItem(sessionKey());
  // Refused: then it is not there either, but in the page.
  else try { window.localStorage.removeItem(sessionKey()); } catch { /* nothing to remove */ }
}

const supabaseFetch: typeof fetch = (input, init) => fetch(input, {
  ...init, cache: 'no-store',
  signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
});
const renew = createRenewal();

/** Whether Supabase answers, whatever it says: then there is a connection, which the browser's word is not always right about. */
export async function supabaseAnswers(): Promise<boolean> {
  try {
    await supabaseFetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/health`, { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY! } });
    return true;
  } catch { return false; }
}

export function getSupabase(): SupabaseClient | null {
  if (!isAuthConfigured) return null;
  client ??= createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: {
        storageKey: sessionKey(),
        flowType: isNativeApp() ? 'pkce' : 'implicit',
        detectSessionInUrl: !isNativeApp(), persistSession: true, autoRefreshToken: true,
        ...(isNativeApp() ? { storage: notedSessionStorage } : {}),
      },
      global: {
        fetch: (input, init) => (isRenewal(input) ? renew(() => supabaseFetch(input, init)) : supabaseFetch(input, init)),
      },
    },
  );
  return client;
}
