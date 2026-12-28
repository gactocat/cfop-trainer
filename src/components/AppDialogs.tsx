'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { usePathname } from '@/hooks/useAppNavigation';
import { usePersistence } from '@/hooks/usePersistence';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { closeAppDialog, followSignIn, getAppDialog, getAppDialogServerSnapshot, openAccountDialog, subscribeAppDialog, type AppDialog } from '@/lib/app-dialog';
import { getRecoveryServerSnapshot, getRecoverySnapshot, subscribeRecovery } from '@/lib/account-session';
import { isNativeApp } from '@/lib/native';
import { AccountPanel } from './AccountPanel';
import { AppModal } from './AppModal';
import { SmartCubePanel } from './SmartCubePanel';

const DIALOG_TITLES = {
  account: 'account.title',
  smartCube: 'smartCube.title',
} as const satisfies Record<NonNullable<AppDialog>, MessageKey>;

// The account and smart cube dialogs, opened from the top page's settings and
// from anywhere else that needs them (a practice's cube prompt, an email link
// to /account, the iOS app).
export function AppDialogs() {
  const { t } = useT();
  const state = usePersistence();
  const pathname = usePathname();
  const dialog = useSyncExternalStore(subscribeAppDialog, getAppDialog, getAppDialogServerSnapshot);
  const recovery = useSyncExternalStore(subscribeRecovery, getRecoverySnapshot, getRecoveryServerSnapshot);

  useEffect(() => {
    if (pathname === '/account' || pathname === '/account/') openAccountDialog();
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
