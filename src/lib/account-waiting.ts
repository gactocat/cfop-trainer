// Changes made on this device that the account does not have, after its user
// is signed out. They wait under the user's id and go when they sign in again
// (persistence.ts for the account's data, solve-store.ts for the solves).
// That cannot happen once the account is deleted, so it is said once, and
// the person keeps them as this device's data or drops them.
//
// The server says that an account is gone only to a session of it that is
// still good, or by the same address signing in as someone new. A session it
// refuses may be a deleted account's or not, so then the person says which;
// asked only then, right where the user's own data was open a moment ago,
// never of whoever comes later.

import { activateGuestStorage, changesLeft, getPersistenceSnapshot, settleWaiting, waitingUsers } from '@/lib/persistence';

export interface WaitingNotice {
  userId: string;
  /** The account no longer exists; else its session was refused, whatever the reason. */
  gone: boolean;
}
let notice: WaitingNotice | null = null;
const listeners = new Set<() => void>();
function set(next: WaitingNotice | null) {
  notice = next;
  listeners.forEach((listener) => listener());
}
export const getWaitingNotice = () => notice;
export const getWaitingNoticeServerSnapshot = () => null;
export function subscribeWaitingNotice(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The solves' outboxes (solve-store.ts), looked at without loading them. */
const OUTBOXES = ['cfop:solve-outbox:v1', 'cfop:practice-solve-outbox:v1'];
function solvesWait(userId: string): boolean {
  return OUTBOXES.some((key) => {
    try { return Object.hasOwn(JSON.parse(window.localStorage.getItem(key) ?? '{}') as object, userId); } catch { return false; }
  });
}

/** The user was signed out by the server: say so if something of theirs waits here. */
export async function noteWaiting(userId: string, gone: boolean) {
  if (await changesLeft() || solvesWait(userId)) set({ userId, gone });
}
/** Someone signed in: the address of one whose changes wait, under another id, means that account is gone. */
export async function noteGoneAccounts(userId: string, email: string | null) {
  if (!email) return;
  const before = (await waitingUsers()).find((user) => user.email?.toLowerCase() === email.toLowerCase() && user.userId !== userId);
  if (before) set({ userId: before.userId, gone: true });
}
/** Not now: they wait on, and are not mentioned again. */
export const closeWaitingNotice = () => set(null);
/** The person says the account was deleted. */
export const sayGone = () => { if (notice) set({ ...notice, gone: true }); };
/** Keep what waits as this device's data, or drop it. */
export async function settleNotice(how: 'keep' | 'drop') {
  if (!notice) return;
  const { userId } = notice;
  if (solvesWait(userId)) await (await import('@/lib/solve-store')).settleWaitingSolves(userId, how);
  await settleWaiting(userId, how);
  set(null);
  // Nobody is signed in any more: on to this device's own data.
  if (getPersistenceSnapshot().error === 'session') activateGuestStorage();
}
