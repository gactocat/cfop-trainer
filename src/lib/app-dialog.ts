import type { PersistenceState } from '@/lib/persistence';

export type AppDialog = 'account' | 'smartCube' | null;
let current: AppDialog = null;
// The account dialog waits for a sign-in to finish: it closes itself once
// the account is ready, but never when someone already signed in opens it.
let awaitingSignIn = false;
const listeners = new Set<() => void>();

export const getAppDialog = () => current;
export const getAppDialogServerSnapshot = () => null;
export function subscribeAppDialog(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function openAppDialog(dialog: AppDialog) {
  if (dialog !== 'account') awaitingSignIn = false;
  current = dialog;
  listeners.forEach((listener) => listener());
}
export const openAccountDialog = () => openAppDialog('account');
export const closeAppDialog = () => openAppDialog(null);
// A sign-in is on its way without the form: an email link opened the app.
export function awaitSignIn() { awaitingSignIn = true; }
// Run on every change of the account or the dialog. Signed out (a guest, or
// a session that ended) or with a new account's start to choose, with the
// dialog open, it waits for that; once
// the account has loaded, and its first-login choice is made, it closes.
// A password recovery keeps it open for the new password.
export function followSignIn(state: Pick<PersistenceState, 'mode' | 'userId' | 'error'>, recovery: boolean) {
  if (recovery) { awaitingSignIn = false; return; }
  if (current === 'account' && (state.mode === 'guest' || state.mode === 'choice' || (state.mode === 'boot' && state.error === 'session'))) awaitingSignIn = true;
  else if (state.mode === 'account' && state.userId) {
    const close = awaitingSignIn && current === 'account';
    awaitingSignIn = false;
    if (close) closeAppDialog();
  }
}
