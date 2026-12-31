import type { Session } from '@supabase/supabase-js';
import { forgetStoredSession, getSupabase, readStoredUser, storedUserId, supabaseAnswers } from '@/lib/supabase';
import { parseAccountData } from '@/lib/account-data';
import { initializeGuestStorage } from '@/lib/guest-storage';
import { isAndroidApp, isNativeApp, NativeBridge } from '@/lib/native';
import { awaitSignIn, openAccountDialog } from '@/lib/app-dialog';
import type { MessageKey } from '@/i18n/messages';
import { finishGoogleReturn, madeBySignIn, providerFailed, readOAuthReturn, takeLinkError, takeOfflineReturn, type OAuthProvider, type OAuthReturn } from '@/lib/oauth';
import { atGoogleReturn, leaveGoogleReturn } from '@/lib/google-return';
import { track } from '@/lib/analytics';
import { addLeaveGuard } from '@/lib/leave-guard';
import { noteGoneAccounts, noteWaiting } from '@/lib/account-waiting';
import {
  getPersistenceSnapshot, guestData, lockSession, notifyGuestStorageChanged, openAccount, sessionUnanswered, setStorageOnline, tidyCopies, wouldLose,
  activateAccountStorage, activateGuestStorage, lookForStart, reportGuestStorageError, type AccountBackend,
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
export function reportAccountLinkError(key: MessageKey | null = 'account.linkFailed') {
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
  let oauthReturn: OAuthReturn | null = isNativeApp() ? null : readOAuthReturn();
  const linkError = isNativeApp() || oauthReturn ? null : takeLinkError();
  // Google's own return: the session is made first, as Supabase makes one from the URL.
  const fromGoogle = atGoogleReturn();
  if (fromGoogle) {
    oauthReturn = await finishGoogleReturn();
    await leaveGoogleReturn();
  } else if (!isNativeApp() && takeOfflineReturn()) {
    oauthReturn = { intent: null, error: true };
    openAccountDialog();
  }
  // A link or a provider brings its own session: whose device it was does not matter then.
  const arriving = !isNativeApp() && (!!oauthReturn?.intent || /(?:^#|&)access_token=/.test(window.location.hash));
  if (linkError) reportAccountLinkError(linkError === 'link' ? 'account.linkFailed' : providerFailed());
  else if (oauthReturn?.error) reportAccountLinkError(providerFailed());
  else if (oauthReturn?.intent.purpose === 'delete' && oauthReturn.intent.userId) {
    // Back to confirm a deletion: the dialog stays open on it.
    reauth = { provider: oauthReturn.intent.provider, userId: oauthReturn.intent.userId, at: oauthReturn.intent.at };
  } else if (fromGoogle || (!isNativeApp() && /(?:^#|&)access_token=/.test(window.location.hash))) {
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
    if (!wouldLose()) return;
    event.preventDefault();
  });
  addLeaveGuard(wouldLose);
  const client = getSupabase();
  if (!client) {
    activateGuestStorage();
    if (isNativeApp()) await (await import('@/lib/native-runtime')).startNativeRuntime();
    return;
  }
  // A page put aside can miss that the connection is back, and a browser can
  // say there is none where there is one. While it is so, Supabase is asked
  // when the page is shown or used, and its answer decides.
  let asking = false;
  const lookAgain = async () => {
    if (asking || getPersistenceSnapshot().online || document.visibilityState !== 'visible') return;
    asking = true;
    if (await supabaseAnswers()) setStorageOnline(true);
    asking = false;
  };
  void lookAgain();
  window.addEventListener('pageshow', lookAgain);
  document.addEventListener('visibilitychange', lookAgain);
  // A screen reader's press is a click alone.
  for (const used of ['pointerdown', 'keydown', 'click']) window.addEventListener(used, lookAgain, { capture: true, passive: true });
  const remote: AccountBackend = {
    load: async (userId) => {
      const { data, error } = await client.from('account_data').select('data, revision, updated_at').eq('user_id', userId).maybeSingle();
      if (error) throw error;
      return data ? { data: parseAccountData(data.data), revision: data.revision as number, savedAt: typeof data.updated_at === 'string' ? new Date(data.updated_at).toISOString() : null } : null;
    },
    revision: async (userId) => {
      const { data, error } = await client.from('account_data').select('revision').eq('user_id', userId).maybeSingle();
      if (error) throw error;
      return data ? data.revision as number : null;
    },
    gone: async (userId) => {
      const { data: { session } } = await client.auth.getSession();
      if (session?.user.id !== userId) return false;
      const { error } = await client.auth.getUser(session.access_token);
      return error?.code === 'user_not_found';
    },
    nothingHere: async () => {
      const { hasOwnData } = await import('@/lib/device-own');
      return !hasOwnData(guestData()) && !await (await import('@/lib/solve-store')).hasDeviceSolves();
    },
    signedIn: (userId) => { const stored = storedUserId(); return stored === undefined || stored === userId; },
    ended: (userId, why) => {
      if (why === 'gone') void forgetStoredSession().catch(() => {});
      // Its start not chosen yet: this device's data was on screen, and stays.
      if (getPersistenceSnapshot().mode === 'choice') activateGuestStorage();
      else lockSession();
      if (why === 'gone') void noteWaiting(userId, true);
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
  let turn = 0;
  /** `refused`: Supabase itself removed the session, wherever it was kept. */
  const acceptSession = (session: Session | null, refused = false) => {
    const current = ++turn;
    const next = session?.user.app_metadata.providers;
    providers = Array.isArray(next) ? next.filter((item): item is string => typeof item === 'string') : [];
    if (reauth && reauth.userId !== session?.user.id) reauth = null;
    notify();
    if (session) {
      const { id, email } = session.user;
      void activateAccountStorage(id, email ?? null, remote);
      void tidyCopies(id).then(() => noteGoneAccounts(id, email ?? null));
      return;
    }
    // Supabase says "no session" both when there is none and when it could not
    // be renewed for lack of an answer. It removes it only when the server
    // refuses it (or on signing out), so one still stored is still theirs.
    void readStoredUser().then((stored) => {
      if (current !== turn) return;
      if (stored && !explicitSignOut) {
        void openAccount(stored.id, stored.email, remote);
        sessionUnanswered();
        return;
      }
      const { mode, userId } = getPersistenceSnapshot();
      if (mode === 'guest') return;
      // Storage that cannot be read does not say that nobody is signed in.
      if (stored === undefined && userId && !refused && !explicitSignOut) { sessionUnanswered(); return; }
      if (!userId || explicitSignOut) activateGuestStorage();
      else if (getPersistenceSnapshot().error !== 'session') {
        // Refused. Where nothing of theirs was shown yet, the app goes on as a guest's.
        if (mode === 'account') lockSession();
        else activateGuestStorage();
        void noteWaiting(userId, false);
      }
      void tidyCopies(null);
    });
  };
  // Signed out in another tab without a connection: Supabase tells nobody then,
  // and only the session is gone from storage. Looked at again when shown, as
  // a page put aside hears nothing.
  const stillSignedIn = () => {
    const { mode, userId } = getPersistenceSnapshot();
    if (userId && mode !== 'boot' && mode !== 'guest' && !explicitSignOut && storedUserId() === null) acceptSession(null);
  };
  // The app does this as it finds its connection again (native-runtime.ts).
  if (!isNativeApp()) document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void lookForStart(); });
  if (!isNativeApp()) {
    window.addEventListener('storage', stillSignedIn);
    window.addEventListener('pageshow', stillSignedIn);
    document.addEventListener('visibilitychange', stillSignedIn);
  }
  // Keep this callback synchronous: Supabase holds its auth lock here.
  client.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') {
      recovery = true;
      callbackError = null;
      notify();
    }
    if (event === 'SIGNED_OUT') finishRecovery();
    // Signed in after all: what failed before it says nothing any more. (Supabase also says so of a session it finds here.)
    if (event === 'SIGNED_IN' && callbackError && getPersistenceSnapshot().mode === 'guest') reportAccountLinkError(null);
    queueMicrotask(() => acceptSession(session, event === 'SIGNED_OUT'));
  });
  void client.auth.getSession().then(({ data, error }) => {
    if (data.session && oauthReturn && !oauthReturn.error && oauthReturn.intent.purpose === 'signIn') {
      const method = oauthReturn.intent.provider;
      track('account_signed_in', { method });
      if (madeBySignIn(data.session.user)) track('account_signed_up', { method });
    }
    if (getPersistenceSnapshot().mode !== 'boot') return;
    if (error) sessionUnanswered();
    acceptSession(data.session);
  }).catch(() => acceptSession(null));
  if (!arriving) {
    // Whose device it is, before the session is checked or renewed: their copy shows at once.
    void readStoredUser().then((stored) => {
      if (stored && getPersistenceSnapshot().mode === 'boot' && !getPersistenceSnapshot().error) void openAccount(stored.id, stored.email, remote);
    });
  }
  if (isNativeApp()) {
    try { await (await import('@/lib/native-runtime')).startNativeRuntime(); }
    catch { reportAccountLinkError(); }
  }
}
/** Signed out of this device, with or without a connection; the server is told when it can be. */
export async function signOutAccount() {
  const client = getSupabase();
  if (!client) return;
  explicitSignOut = true;
  try {
    // Without a connection an ended session would be tried for renewal first, for half a minute.
    if (getPersistenceSnapshot().online) await client.auth.signOut({ scope: 'local' }).catch(() => {});
    if (storedUserId() !== null) await forgetStoredSession();
    if (isAndroidApp()) void NativeBridge.forgetGoogle().catch(() => { /* Without Google Play services there is nothing to forget. */ });
    finishRecovery();
    activateGuestStorage();
  } finally { explicitSignOut = false; }
}
