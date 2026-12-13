'use client';

import Image from 'next/image';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useT } from '@/hooks/useT';
import { dismissUpdate, getAppUpdateServerSnapshot, getAppUpdateSnapshot, openAppStore, subscribeAppUpdate } from '@/lib/app-update-store';
import { AppModal } from './AppModal';
import { buttonClass } from './ui';

// The iOS app's update check (app-update-store.ts): a version too old to be
// used is closed off by a full screen with a way to the App Store; a newer
// version is told once, in a dialog that closes. Nothing on the website.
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
    return () => element.close();
  }, []);
  return (
    <dialog ref={dialog} tabIndex={-1} data-ui="AppUpdate.required" aria-labelledby="app-update-title" data-app-overlay
      onCancel={(event) => event.preventDefault()}
      className="m-0 h-dvh max-h-none outline-none w-screen max-w-none bg-zinc-50 p-0 text-zinc-900 backdrop:bg-zinc-50 dark:bg-zinc-950 dark:text-zinc-100 dark:backdrop:bg-zinc-950">
      <div className="flex h-full flex-col items-center justify-center gap-5 px-[max(1.5rem,env(safe-area-inset-left),env(safe-area-inset-right))] pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-center">
        <Image src="/logo.svg" alt="" width={72} height={71} className="h-[71px] w-auto" />
        <div className="max-w-sm space-y-2">
          <h1 id="app-update-title" className="text-xl font-semibold">{t('update.required.title')}</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">{t('update.required.body')}</p>
        </div>
        <button type="button" data-ui="AppUpdate.openStore" className={buttonClass('primary', 'lg')} onClick={openAppStore}>
          {t('update.openStore')}
        </button>
      </div>
    </dialog>
  );
}

function UpdateAvailable({ version }: { version: string }) {
  const { t } = useT();
  return (
    <AppModal title={t('update.available.title')} onClose={dismissUpdate}>
      <p data-ui="AppUpdate.available" className="text-sm text-zinc-600 dark:text-zinc-300">{t('update.available.body', { version })}</p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={buttonClass('secondary')} onClick={dismissUpdate}>{t('update.later')}</button>
        <button type="button" className={buttonClass('primary')} onClick={openAppStore}>{t('update.openStore')}</button>
      </div>
    </AppModal>
  );
}
