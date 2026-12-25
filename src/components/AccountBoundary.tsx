'use client';
import { Fragment, useEffect, type ReactNode } from 'react';
import { usePersistence } from '@/hooks/usePersistence';
import { useT } from '@/hooks/useT';
import { startAccountSession } from '@/lib/account-session';
import { holdAccountChanges, isWritable, reloadAccount } from '@/lib/persistence';
import { practicePageOf } from '@/lib/practice-pages';
import { isSharedPage } from '@/lib/share-link/share-link';
import { openAccountDialog } from '@/lib/app-dialog';
import { usePathname } from '@/hooks/useAppNavigation';
import { BusyLabel, buttonClass, LoaderArea } from './ui';
import { PREVIEW_ATTRIBUTE, PREVIEW_LOADER_ATTRIBUTE } from '@/lib/display-hint';

export function AccountSession() {
  const pathname = usePathname();
  // Where something is timed, another device's changes wait until it is left.
  const timed = pathname.startsWith('/solve/') || pathname.startsWith('/drills/') || practicePageOf(pathname) !== null;
  useEffect(() => (timed ? holdAccountChanges() : undefined), [timed]);
  useEffect(() => { void startAccountSession(); }, []);
  return null;
}
// Problems with the account. Loading says nothing here (a page waiting for
// it shows the Loader in its place), and neither does saving: it runs in
// the background and retries by itself, and only saves failing for a while
// are mentioned. Over a page it floats at the bottom (`floating`), so coming
// and going it moves nothing; in the account dialog it is in line, and there
// says too when changes are waiting on this device: nothing is wrong then,
// and practice goes on, so over a page nothing is said.
export function StorageStatus({ floating = false }: { floating?: boolean }) {
  const { t } = useT();
  const state = usePersistence();
  const message = state.error ? `account.error.${state.error}` as const
    : state.mode === 'boot' || state.mode === 'loading' || state.mode === 'guest' ? null
    : state.stalled && state.online ? (!state.kept || state.mode === 'choice' ? 'account.stalled' : floating ? null : 'account.stalled.kept')
    : state.mode === 'choice' ? 'account.choose'
    : state.online ? null
      // Storage stopped answering: for now this page alone holds what was changed.
      : state.stuck ? (state.dirty ? 'account.stalled' : null) : !state.kept ? 'account.offline' : floating ? null : 'account.offline.kept';
  if (!message) return null;
  return (
    <div data-ui="StorageStatus" role={state.error ? 'alert' : 'status'} className={`rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 ${floating
      ? 'fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 mx-auto max-w-md shadow-lg'
      : ''}`}>
      <p>{t(message)}</p>
      {state.error === 'load' && (
        <button disabled={!state.online || state.refreshing} onClick={() => { void reloadAccount(); }} className={`${buttonClass('secondary', 'sm')} mt-2`}><BusyLabel busy={state.refreshing}>{t('account.reload')}</BusyLabel></button>
      )}
    </div>
  );
}
export function WritableArea({ children, preview = false }: { children: ReactNode; preview?: boolean }) {
  const state = usePersistence();
  const disabled = !isWritable(state);
  // A preview looks as the page will (nothing dimmed); clicks still wait.
  return <fieldset disabled={disabled && !preview} {...{ [PREVIEW_ATTRIBUTE]: preview ? '' : undefined }} className="min-w-0 contents" onClickCapture={(event) => {
    // Custom trainer surfaces use divs; fieldset only disables native inputs.
    if (disabled && !(event.target as HTMLElement).closest('a, [data-readonly-allowed]')) {
      event.preventDefault(); event.stopPropagation();
    }
  }}>{children}</fieldset>;
}
const NATIVE = process.env.NEXT_PUBLIC_NATIVE_APP === '1';
/** Only a build with the video reader has its pages. */
const READER = process.env.NEXT_PUBLIC_VIDEO_READER === '1';
// /pll/T, /oll/OLL-23, /f2l/F2L-20; not the random practice.
const CASE_PAGE = /^\/(pll|oll|f2l)\/(?!random\/?$)[^/]+\/?$/;
// /pll, /oll, /f2l.
const LIST_PAGE = /^\/(pll|oll|f2l)\/?$/;

export function AccountBoundary({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  // Public pages remain available even when account access fails. /account is
  // the top page with the account dialog open. Solves from a scramble keep
  // their records on the device, so they never wait for the account either.
  // One in front of the camera is as those from a scramble.
  // A shared link's page waits by itself (SharedSolvePage), so the server
  // reaches the page and can answer 404 for a link that is not there.
  if (['/', '/account', '/account/', '/privacy', '/privacy/', '/support', '/support/', '/contact', '/contact/'].includes(pathname) || pathname.startsWith('/solve/') || (READER && pathname.startsWith('/camera-solve')) || isSharedPage(pathname)) return children;
  return <AccountGate>{children}</AccountGate>;
}

/** What waits until the session is known and the account has loaded. */
export function AccountGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const state = usePersistence();
  const { t } = useT();
  const ready = state.mode === 'guest' || state.mode === 'account';
  // Before the session is known (the prerendered page, and every reload) or
  // while the account loads, the page waits with the Loader, shown only
  // after a moment; the sign-in link is for an account that needs attention.
  const pending = !state.error && (state.mode === 'boot' || state.mode === 'loading');
  // A case's page is drawn before the session is known, as a new list shows
  // it (CaseDetail), so its algorithms are in the prerendered HTML. The head
  // script hides it, and shows the Loader instead, on a device with data of
  // its own (display-init-script.ts). A list is drawn the same way, every
  // case as a new list shows it, so its cards and links are in the HTML too.
  // The first session keeps the same tree (no remount, so nothing is drawn
  // again); the iOS app waits as before.
  const preview = !NATIVE && pending && state.mode === 'boot' && (CASE_PAGE.test(pathname) || LIST_PAGE.test(pathname));
  // A solve is read from a video, and kept, offline too (VideoSolve).
  const offlineToo = READER && pathname.startsWith('/video-solve');
  return <>
    <StorageStatus floating />
    <Fragment key={Math.max(state.generation, 1)}>
      {preview && <div {...{ [PREVIEW_LOADER_ATTRIBUTE]: '' }}><LoaderArea page loader="size-6 text-[#43bd89]" delayed /></div>}
      {ready && offlineToo ? children : ready || preview ? <WritableArea preview={preview}>{children}</WritableArea> : pending ? (
        <LoaderArea page loader="size-6 text-[#43bd89]" delayed />
      ) : (
        <button className={buttonClass('secondary')} onClick={openAccountDialog}>{t('account.open')}</button>
      )}
    </Fragment>
  </>;
}
