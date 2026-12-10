import type { Session } from '@supabase/supabase-js';
import { getSupabase } from '@/lib/supabase';
import { parseAccountData } from '@/lib/account-data';
import { initializeGuestStorage } from '@/lib/guest-storage';
import { isNativeApp } from '@/lib/native';
import { awaitSignIn } from '@/lib/app-dialog';
import type { MessageKey } from '@/i18n/messages';
import { readOAuthReturn, type OAuthProvider } from '@/lib/oauth';
import { track } from '@/lib/analytics';
import { addLeaveGuard } from '@/lib/leave-guard';
import {
  getPersistenceSnapshot, lockSession, notifyGuestStorageChanged, setStorageOnline,
  activateAccountStorage, activateGuestStorage, reportGuestStorageError, type AccountBackend,
} from '@/lib/persistence';

let started = false;
let explicitSignOut = false;
let recovery = false;
let callbackError: MessageKey | null = null;
// How the account signed in (Supabase's app_metadata.providers: email, google, apple).
let providers: readonly string[] = [];
// A fresh sign-in with Google or Apple that confirms a deletion, for this user.
export type Reauth = { provider: OAuthProvider; userId: string; at: number; appleCode?: string };
let reauth: Reauth | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
export const getRecoverySnapshot = () => recovery;
export const getRecoveryServerSnapshot = () => false;
export const getCallbackError = () => callbackError;
export const getCallbackErrorServerSnapshot = () => null;
export const getAccountProviders = () => providers;
const noProviders: readonly string[] = [];
export const getAccountProvidersServerSnapshot = () => noProviders;
export const getReauth = () => reauth;
export const getReauthServerSnapshot = () => null;
export function setReauth(value: Reauth | null) {
  reauth = value;
  notify();
}
export function reportAccountLinkError(key: MessageKey = 'account.linkFailed') {
  callbackError = key;
  notify();
}
export function subscribeRecovery(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function finishRecovery() {
  recovery = false;
  callbackError = null;
  notify();
}
export async function startAccountSession() {
  if (started) return;
  started = true;
  // A Google or Apple sign-in coming back, read before Supabase takes it from the URL.
  const oauthReturn = isNativeApp() ? null : readOAuthReturn();
  if (oauthReturn?.error) reportAccountLinkError('account.providerFailed');
  else if (oauthReturn?.intent.purpose === 'delete' && oauthReturn.intent.userId) {
    // Back to confirm a deletion: the dialog stays open on it.
    reauth = { provider: oauthReturn.intent.provider, userId: oauthReturn.intent.userId, at: oauthReturn.intent.at };
  } else if (!isNativeApp() && /(?:^#|&)access_token=/.test(window.location.hash)) {
    // An email link's session, or a sign-in's.
    awaitSignIn();
  }
  try { await initializeGuestStorage(); }
  catch { reportGuestStorageError(); return; }
  setStorageOnline(navigator.onLine);
  window.addEventListener('online', () => setStorageOnline(true));
  window.addEventListener('offline', () => setStorageOnline(false));
  window.addEventListener('storage', notifyGuestStorageChanged);
  window.addEventListener('beforeunload', (event) => {
    if (!getPersistenceSnapshot().dirty) return;
    event.preventDefault();
  });
  addLeaveGuard(() => getPersistenceSnapshot().dirty);
  const client = getSupabase();
  if (!client) {
    activateGuestStorage();
    if (isNativeApp()) await (await import('@/lib/native-runtime')).startNativeRuntime();
    return;
  }
  const remote: AccountBackend = {
    load: async (userId) => {
      const { data, error } = await client.from('account_data').select('data, revision').eq('user_id', userId).maybeSingle();
      if (error) throw error;
      return data ? { data: parseAccountData(data.data), revision: data.revision as number } : null;
    },
    save: async (data, revision, writeId, expectedUserId) => {
      const { data: result, error } = await client.rpc('save_account_data', {
        p_data: data, p_revision: revision, p_write_id: writeId, p_expected_user_id: expectedUserId,
      });
      if (error) throw error;
      if (typeof result !== 'number') throw new Error('Invalid save response');
      return result;
    },
  };
  const acceptSession = (session: Session | null) => {
    const next = session?.user.app_metadata.providers;
    providers = Array.isArray(next) ? next.filter((item): item is string => typeof item === 'string') : [];
    if (reauth && reauth.userId !== session?.user.id) reauth = null;
    notify();
    if (session) void activateAccountStorage(session.user.id, session.user.email ?? null, remote);
    else if (!getPersistenceSnapshot().userId || explicitSignOut) activateGuestStorage();
    else lockSession();
  };
  // Keep this callback synchronous: Supabase holds its auth lock here.
  client.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') {
      recovery = true;
      callbackError = null;
      notify();
    }
    if (event === 'SIGNED_OUT') finishRecovery();
    queueMicrotask(() => acceptSession(session));
  });
  void client.auth.getSession().then(({ data, error }) => {
    if (data.session && oauthReturn?.intent.purpose === 'signIn' && !oauthReturn.error) track('account_signed_in', { method: oauthReturn.intent.provider });
    if (getPersistenceSnapshot().mode !== 'boot') return;
    if (error) lockSession();
    else acceptSession(data.session);
  }).catch(() => lockSession());
  if (isNativeApp()) {
    try { await (await import('@/lib/native-runtime')).startNativeRuntime(); }
    catch { reportAccountLinkError(); }
  }
}
export async function signOutAccount() {
  const client = getSupabase();
  if (!client) return;
  explicitSignOut = true;
  try {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) throw error;
    finishRecovery();
    activateGuestStorage();
  } finally { explicitSignOut = false; }
}
