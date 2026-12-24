import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isNativeApp, nativeSessionStorage } from '@/lib/native';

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

/**
 * The user whose session is on this device, before it is checked or renewed
 * (which may need the network); null for none, undefined when not read yet.
 */
export function storedUserId(): string | null | undefined {
  if (!isAuthConfigured || typeof window === 'undefined') return null;
  try {
    const stored = isNativeApp() ? nativeSession : window.localStorage.getItem(sessionKey());
    if (stored === undefined) return undefined;
    const id = (JSON.parse(stored ?? 'null') as { user?: { id?: unknown } } | null)?.user?.id;
    return typeof id === 'string' ? id : null;
  } catch {
    return null;
  }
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
        fetch: (input, init) => fetch(input, {
          ...init, cache: 'no-store',
          signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
        }),
      },
    },
  );
  return client;
}
