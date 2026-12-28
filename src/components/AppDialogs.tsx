'use client';

import { useEffect, useEffectEvent, useSyncExternalStore } from 'react';
import { usePathname } from '@/hooks/useAppNavigation';
import { useLocale } from '@/hooks/useLocale';
import { usePersistence } from '@/hooks/usePersistence';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { closeAppDialog, followSignIn, getAppDialog, getAppDialogServerSnapshot, openAccountDialog, subscribeAppDialog, type AppDialog } from '@/lib/app-dialog';
import { getRecoveryServerSnapshot, getRecoverySnapshot, subscribeRecovery } from '@/lib/account-session';
import { localePath } from '@/lib/locale-path';
import { isNativeApp } from '@/lib/native';
import { renamePage } from '@/lib/page-motion';
import { getPersistenceSnapshot } from '@/lib/persistence';
import { AccountPanel } from './AccountPanel';
import { AppModal } from './AppModal';
import { SmartCubePanel } from './SmartCubePanel';

const DIALOG_TITLES = {
  account: 'account.title',
  smartCube: 'smartCube.title',
} as const satisfies Record<NonNullable<AppDialog>, MessageKey>;

const isAccountPage = (pathname: string) => pathname === '/account' || pathname === '/account/';

/**
 * /account becomes the top page's own address, in place, so that a reload, a
 * restored tab or "back" does not open the dialog again. What comes after the
 * path stays only until the session is known: Supabase may still have to
 * read it from there. The iOS app has no address to be loaded again.
 */
function leaveAccountPage(home: string) {
  if (process.env.NEXT_PUBLIC_NATIVE_APP === '1' || !isAccountPage(location.pathname)) return;
  renamePage(getPersistenceSnapshot().mode === 'boot' ? `${home}${location.search}${location.hash}` : home);
}

// The account and smart cube dialogs, opened from the top page's settings and
// from anywhere else that needs them (a practice's cube prompt, an email link
// to /account, the iOS app).
export function AppDialogs() {
  const { t } = useT();
  const state = usePersistence();
  const pathname = usePathname();
  const dialog = useSyncExternalStore(subscribeAppDialog, getAppDialog, getAppDialogServerSnapshot);
  const recovery = useSyncExternalStore(subscribeRecovery, getRecoverySnapshot, getRecoveryServerSnapshot);

  const { locale } = useLocale();
  const leave = useEffectEvent(() => leaveAccountPage(localePath('/', locale)));

  useEffect(() => {
    if (!isAccountPage(pathname)) return;
    // Supabase takes a session out of the address in a history entry of its
    // own: a step back to the one before it has nothing left to sign in with.
    if (/[#&]access_token=/.test(location.hash) && getPersistenceSnapshot().mode !== 'boot') leave();
    else openAccountDialog();
    // Closed by hand, by itself or by a link in it: at once, before that link's
    // move, which a later change of the address would call off.
    return subscribeAppDialog(() => { if (getAppDialog() !== 'account') leave(); });
  }, [pathname]);
  // Signing in closes the account dialog by itself, quietly.
  useEffect(() => { followSignIn(state, recovery); }, [dialog, state, recovery]);

  if (!dialog) return null;
  return (
    <AppModal key={dialog} inPage={dialog === 'account'} title={t(DIALOG_TITLES[dialog])} info={dialog === 'smartCube' ? (isNativeApp() ? 'smartCube.dialogNative' : 'smartCube.dialog') : undefined} onClose={closeAppDialog}>
      {dialog === 'account' ? <AccountPanel key={state.generation} /> : <SmartCubePanel />}
    </AppModal>
  );
}
