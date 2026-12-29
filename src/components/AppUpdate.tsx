'use client';

import Image from 'next/image';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useT } from '@/hooks/useT';
import { dismissUpdate, getAppUpdateServerSnapshot, getAppUpdateSnapshot, openAppStore, subscribeAppUpdate } from '@/lib/app-update-store';
import { openLayer } from '@/lib/back-stack';
import { isAndroidApp } from '@/lib/native';
import { AppModal } from './AppModal';
import { buttonClass } from './ui';

// The apps' update check (app-update-store.ts): a version too old to be used
// is closed off by a full screen with a way to its store (the App Store, or
// Google Play on Android); a newer version is told once, in a dialog that
// closes. Nothing on the website.
export function AppUpdate() {
  if (process.env.NEXT_PUBLIC_NATIVE_APP !== '1') return null;
  return <AppUpdateNative />;
}

function AppUpdateNative() {
  const notice = useSyncExternalStore(subscribeAppUpdate, getAppUpdateSnapshot, getAppUpdateServerSnapshot);
  if (notice?.kind === 'required') return <UpdateRequired />;
  if (notice?.kind === 'available') return <UpdateAvailable version={notice.version} />;
  return null;
}

function UpdateRequired() {
  const { t } = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    // The dialog itself takes focus, not its button (no ring on a screen just opened).
    element.focus();
    const closed = openLayer('leave');
    return () => { closed(); element.close(); };
  }, []);
  return (
    <dialog ref={dialog} tabIndex={-1} data-ui="AppUpdate.required" aria-labelledby="app-update-title" data-app-overlay
      onCancel={(event) => event.preventDefault()}
      className="m-0 h-dvh max-h-none outline-none w-screen max-w-none bg-zinc-50 p-0 text-body backdrop:bg-zinc-50 dark:bg-zinc-950 dark:backdrop:bg-zinc-950">
      <div className="flex h-full flex-col items-center justify-center gap-area px-[max(var(--spacing-area),env(safe-area-inset-left),env(safe-area-inset-right))] pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-center">
        <Image src="/logo.svg" alt="" width={72} height={71} className="h-[71px] w-auto" />
        <div className="max-w-sm space-y-item">
          <h1 id="app-update-title" className="text-lead font-semibold">{t('update.required.title')}</h1>
          <p className="text-read text-secondary">{t(isAndroidApp() ? 'update.required.body.android' : 'update.required.body')}</p>
        </div>
        <button type="button" data-ui="AppUpdate.openStore" className={buttonClass('primary', 'row')} onClick={openAppStore}>
          {t(isAndroidApp() ? 'update.openStore.android' : 'update.openStore')}
        </button>
      </div>
    </dialog>
  );
}

function UpdateAvailable({ version }: { version: string }) {
  const { t } = useT();
  return (
    <AppModal title={t('update.available.title')} onClose={dismissUpdate}>
      <p data-ui="AppUpdate.available" className="text-read text-secondary">{t(isAndroidApp() ? 'update.available.body.android' : 'update.available.body', { version })}</p>
      <div className="mt-area flex justify-end gap-item">
        <button type="button" className={buttonClass('secondary')} onClick={dismissUpdate}>{t('update.later')}</button>
        <button type="button" className={buttonClass('primary')} onClick={openAppStore}>{t(isAndroidApp() ? 'update.openStore.android' : 'update.openStore')}</button>
      </div>
    </AppModal>
  );
}
