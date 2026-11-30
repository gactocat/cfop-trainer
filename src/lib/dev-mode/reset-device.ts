import { clearGuestStorage } from '@/lib/guest-storage';
import { clearAccountData, getPersistenceSnapshot } from '@/lib/persistence';
import { DEV_MODE_KEY } from '@/lib/dev-mode/dev-mode-settings';
import { SMART_SOLVES_DB_NAME } from '@/lib/smart-solve-store';
import { SOLVE_IMPORT_KEY } from '@/lib/solve/solve-import';
import { OUTBOX_KEY, SOLVES_DB_NAME } from '@/lib/solve-store';

// Developer mode's "Reset everything": forget all the app keeps on this
// device, so the top page opens as on a first visit; with `account`, the
// signed-in account's document too. Kept: the sign-in (Supabase's `sb-` keys
// on the web, the Keychain in the iOS app), developer mode itself, and what the account's
// solves still need from this device (solves not yet sent, the import
// choice), so no account solve is lost.

/** The app's own keys in localStorage (the dev GAN spike's too). */
const APP_PREFIXES = ['pll-app:', 'cfop:', 'gan-i4-spike:'];
const KEEP = new Set<string>([DEV_MODE_KEY, OUTBOX_KEY, SOLVE_IMPORT_KEY]);
/** IndexedDB databases: device solves, smart cube solves, the GAN spike's log. */
const DATABASES = [SOLVES_DB_NAME, SMART_SOLVES_DB_NAME, 'gan-i4-spike'];

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    // Open connections close themselves (onversionchange); if one does not,
    // the reload below closes it and the deletion completes then.
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}

/**
 * With `account`, the signed-in account's document is emptied as well (its
 * settings, algorithms and stars, practice records); its solves stay.
 */
export async function resetDeviceData({ account = false }: { account?: boolean } = {}) {
  if (account && getPersistenceSnapshot().mode === 'account') await clearAccountData();
  for (const key of Object.keys(window.localStorage)) {
    if (APP_PREFIXES.some((prefix) => key.startsWith(prefix)) && !KEEP.has(key)) window.localStorage.removeItem(key);
  }
  try { window.sessionStorage.clear(); } catch { /* blocked: nothing kept there */ }
  await clearGuestStorage().catch(() => {});
  if (typeof indexedDB !== 'undefined') await Promise.all(DATABASES.map(deleteDatabase));
}
