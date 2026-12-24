import { ACCOUNT_DB_NAME } from '@/lib/account-copy';
import { IDB_TIMEOUT_MS } from '@/lib/indexed-db';
import { clearGuestStorage } from '@/lib/guest-storage';
import { clearAccountData, getPersistenceSnapshot } from '@/lib/persistence';
import { signOutAccount } from '@/lib/account-session';
import { SMART_SOLVES_DB_NAME } from '@/lib/smart-solve-store';
import { deleteAccountSolves, resumeSolveSync, SOLVES_DB_NAME } from '@/lib/solve-store';

// Developer mode's "Reset everything": delete all the app keeps, so the top
// page opens as for someone visiting for the first time. Signed in, the
// account's solves (the `solves` table) and its document are deleted first,
// then the account is signed out on this device; then everything on the
// device goes: settings, records, developer mode, the sign-in, the solves
// not yet sent, and the service worker with its caches.

/** The app's own keys in localStorage (the dev GAN spike's too), and Supabase's session (`sb-`). */
const PREFIXES = ['pll-app:', 'cfop:', 'gan-i4-spike:', 'sb-'];
/** IndexedDB databases: the copies of accounts' data, device solves, smart cube solves, the GAN spike's log. */
const DATABASES = [ACCOUNT_DB_NAME, SOLVES_DB_NAME, SMART_SOLVES_DB_NAME, 'gan-i4-spike'];

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    // Open connections close themselves (onversionchange); if one does not,
    // the reload below closes it and the deletion completes then.
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
    // Storage that does not answer: the reload goes on, and the deletion with it.
    setTimeout(resolve, IDB_TIMEOUT_MS);
  });
}

async function clearServiceWorker() {
  if ('serviceWorker' in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.unregister()));
  }
  if (typeof caches !== 'undefined') {
    await Promise.all((await caches.keys()).map((name) => caches.delete(name)));
  }
}

/**
 * Rejects, with nothing on this device deleted, when the account could not
 * be emptied (offline, a failed save); trying again finishes it.
 */
export async function resetEverything() {
  const { mode, userId } = getPersistenceSnapshot();
  if (mode === 'account' && userId) {
    try {
      await deleteAccountSolves(userId);
      await clearAccountData();
    } catch (error) {
      resumeSolveSync();
      throw error;
    }
    // Signed out on this device only; the account itself stays.
    await signOutAccount().catch(() => {});
  }
  for (const key of Object.keys(window.localStorage)) {
    if (PREFIXES.some((prefix) => key.startsWith(prefix))) window.localStorage.removeItem(key);
  }
  try { window.sessionStorage.clear(); } catch { /* blocked: nothing kept there */ }
  await clearGuestStorage().catch(() => {});
  if (typeof indexedDB !== 'undefined') await Promise.all(DATABASES.map(deleteDatabase));
  await clearServiceWorker().catch(() => {});
}
