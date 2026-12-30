// Google's sign-in on the web returns to /auth/google on this site, so
// Google's page says it goes on to cfop.app (docs/auth/google-apple-setup.md).
// The ID token comes after the address's '#'. A script in the head takes it
// out of the address before any other script reads it, so nothing that reads the
// address (analytics, recordings, error reports) ever finds it there.

import { pageRenamed } from '@/lib/page-motion';

/** Where Google returns to: in no language's folder, never cached (public/sw.js). */
export const GOOGLE_RETURN_PATH = '/auth/google';
/** The page after it: the top page with the account dialog, as for every other return. */
export const SIGNED_IN_PATH = '/account';
/** Back from Google without a connection, the service worker opens the top page with this (public/sw.js). */
export const RETURN_OFFLINE_HASH = '#sign-in-offline';
const ANSWER = '__googleAnswer';

const native = process.env.NEXT_PUBLIC_NATIVE_APP === '1';

export const isGoogleReturn = (pathname: string) => pathname === GOOGLE_RETURN_PATH || pathname === `${GOOGLE_RETURN_PATH}/`;

/** Before all in <head> that reads the address (app/layout.tsx); does nothing on any other page. */
export const GOOGLE_RETURN_SCRIPT = `(function () {
  if (!/^${GOOGLE_RETURN_PATH.replaceAll('/', '\\/')}\\/?$/.test(location.pathname)) return;
  window[${JSON.stringify(ANSWER)}] = location.hash.slice(1) || location.search.slice(1);
  if (location.hash || location.search) history.replaceState(null, '', location.pathname);
})();`;

/** What Google answered, once; empty when the page was opened without an answer. */
export function takeGoogleAnswer(): URLSearchParams {
  const page = window as unknown as Record<string, unknown>;
  const answer = page[ANSWER];
  delete page[ANSWER];
  return new URLSearchParams(typeof answer === 'string' ? answer : '');
}

/** Whether the page shown is Google's return, still to be dealt with. */
export const atGoogleReturn = () => !native && isGoogleReturn(window.location.pathname);

let arrived: () => void = () => {};
const arrival = new Promise<void>((resolve) => { arrived = resolve; });
/** The page shows the top page now (components/GoogleReturn.tsx), and the account dialog with it. */
export const noteSignedInPage = () => arrived();

/**
 * Goes on to /account in place: the same history entry, so "back" never
 * leads to /auth/google, and no request, so it works without a connection.
 * Done once the page shows it: the account dialog has to be open before the
 * account is, to close itself when it is ready (lib/app-dialog.ts).
 */
export async function leaveGoogleReturn(): Promise<void> {
  pageRenamed(new URL(SIGNED_IN_PATH, window.location.href).href);
  window.history.replaceState(null, '', SIGNED_IN_PATH);
  await arrival;
}
