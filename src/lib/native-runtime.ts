import { App } from '@capacitor/app';
import { Network } from '@capacitor/network';
import { checkForUpdate } from '@/lib/app-update-store';
import { noteAppOpened } from '@/lib/review-store';
import { awaitSignIn, openAccountDialog } from '@/lib/app-dialog';
import { reportAccountLinkError } from '@/lib/account-session';
import { flushAccount, getPersistenceSnapshot, setStorageOnline } from '@/lib/persistence';
import { recheckBluetoothAllowed, releaseLeftoverCubes } from '@/lib/smart-cube-store';
import { getSupabase } from '@/lib/supabase';
import { isAndroidApp, NATIVE_AUTH_REDIRECT } from '@/lib/native';

let started = false;
let lastCode: string | null = null;
let pendingCode: string | null = null;

async function receiveUrl(raw: string) {
  // Compared as it is written: a WebView before 130 reads no host in an address of a scheme it does not know.
  if (raw.split(/[?#]/, 1)[0] !== NATIVE_AUTH_REDIRECT) return;
  const url = new URL(raw);
  openAccountDialog();
  const code = url.searchParams.get('code');
  if (!code || code.length > 4096 || url.searchParams.has('error')) {
    reportAccountLinkError();
    return;
  }
  if (code === lastCode || code === pendingCode) return;
  // Signed out, the link signs in: the dialog closes when it has.
  if (!getPersistenceSnapshot().userId) awaitSignIn();
  pendingCode = code;
  try {
    const client = getSupabase();
    if (!client) throw new Error('Authentication is not configured');
    const { error } = await client.auth.exchangeCodeForSession(code);
    if (error) throw error;
    lastCode = code;
  } catch {
    // Never log the callback URL or authorization code.
    reportAccountLinkError();
  } finally { pendingCode = null; }
}

export async function startNativeRuntime() {
  if (started) return;
  started = true;
  if (isAndroidApp()) void import('@/lib/android-back').then(({ startAndroidBack }) => startAndroidBack()).catch(() => {});
  // From 1.1 on, the app's errors (native-error-tracking.ts).
  void import('@/lib/native-error-tracking').then(({ startErrorTracking }) => startErrorTracking()).catch(() => {});
  // A cube left linked by the page before a reload stays hidden from other apps.
  void releaseLeftoverCubes();
  await Network.addListener('networkStatusChange', ({ connected }) => setStorageOnline(connected));
  setStorageOnline((await Network.getStatus()).connected);
  await App.addListener('appStateChange', ({ isActive }) => {
    const client = getSupabase();
    if (isActive) {
      client?.auth.startAutoRefresh();
      checkForUpdate();
      // Bluetooth may have been allowed in Settings meanwhile.
      void recheckBluetoothAllowed();
      void Network.getStatus().then(({ connected }) => setStorageOnline(connected));
    } else {
      client?.auth.stopAutoRefresh();
      window.dispatchEvent(new Event('cfop:pause'));
      void flushAccount();
    }
  });
  checkForUpdate();
  noteAppOpened();
  await App.addListener('appUrlOpen', ({ url }) => { void receiveUrl(url); });
  const launch = await App.getLaunchUrl();
  if (launch?.url) await receiveUrl(launch.url);
}
