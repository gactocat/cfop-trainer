// The app asks cfop.app which versions it wants (app-update.ts) at launch
// and when it comes back to the front, at most every half hour. Offline, a
// failed read or a file not as written leave everything as it is: the app
// works offline. What to show waits while a solve or practice is timed or
// inspected (timer-focus.ts) or a record is still being saved (leave-guard.ts),
// and comes up when that is over. See docs/app-store/updates.md.

import { appInfo } from '@/lib/app-info';
import { leaveHeld } from '@/lib/leave-guard';
import { isAndroidApp, NativeBridge } from '@/lib/native';
import { SITE_URL } from '@/lib/site-metadata';
import { getTimerFocus, subscribeTimerFocus } from '@/lib/timer-focus';
import { parseAppConfig, updateNotice, type UpdateNotice } from '@/lib/app-update';

const CONFIG_URL = `${SITE_URL}/app-config.json`;
/** The latest version whose notice was closed, kept on this device only. */
const DISMISSED_KEY = 'pll-app:app-update-dismissed:v1';
const CHECK_EVERY_MS = 30 * 60_000;
const TIMEOUT_MS = 10_000;
const RETRY_MS = 1000;

let pending: UpdateNotice = null;
let shown: UpdateNotice = null;
let lastCheck = 0;
let checking = false;
let retry: ReturnType<typeof setTimeout> | null = null;
let started = false;
const listeners = new Set<() => void>();

export const getAppUpdateSnapshot = () => shown;
export const getAppUpdateServerSnapshot = (): UpdateNotice => null;
export function subscribeAppUpdate(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function readDismissed(): string | null {
  try { return window.localStorage.getItem(DISMISSED_KEY); } catch { return null; }
}

const busy = () => getTimerFocus() || leaveHeld();

/** Shows what is pending once nothing is being timed or saved. */
function settle() {
  if (retry !== null) { clearTimeout(retry); retry = null; }
  if (JSON.stringify(pending) === JSON.stringify(shown)) return;
  // Taking a notice away never waits.
  if (pending !== null && busy()) {
    if (!getTimerFocus()) retry = setTimeout(settle, RETRY_MS);
    return;
  }
  shown = pending;
  listeners.forEach((listener) => listener());
}

async function check() {
  if (checking || Date.now() - lastCheck < CHECK_EVERY_MS) return;
  checking = true;
  try {
    const info = await appInfo();
    if (!info) return;
    const url = info.configUrl || CONFIG_URL;
    const response = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) return;
    const config = parseAppConfig(await response.json(), isAndroidApp() ? 'android' : 'ios');
    if (!config) return;
    lastCheck = Date.now();
    pending = updateNotice(info.version, config, readDismissed());
    settle();
  } catch {
    // Offline, or not answered: nothing changes.
  } finally {
    checking = false;
  }
}

/** At launch, and each time the app comes to the front (native-runtime.ts). */
export function checkForUpdate() {
  if (!started) {
    started = true;
    subscribeTimerFocus(settle);
  }
  void check();
}

/** Closes the notice of a newer version, for good for that version. */
export function dismissUpdate() {
  if (shown?.kind !== 'available') return;
  try { window.localStorage.setItem(DISMISSED_KEY, shown.version); } catch { /* shown again next time */ }
  pending = null;
  shown = null;
  listeners.forEach((listener) => listener());
}

/** The app's page in its store (the App Store, Google Play). A notice of a newer version is closed with it. */
export function openAppStore() {
  void NativeBridge.openAppStore().catch(() => {});
  dismissUpdate();
}
