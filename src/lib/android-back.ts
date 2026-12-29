// The Android app's back button and gesture, as Android users expect them:
// an open menu or dialog closes first, then the page before, and on the top
// page the app is left (it stays as it was behind the home screen). From a
// solve's inspection to its end, and while a finger holds to start, no page is
// left: a lost solve is worse than a back that does nothing. The header's own
// back button still leaves. (The keyboard and a choice's list are the system's to close.)

import { App } from '@capacitor/app';
import { backHeld, closeTopLayer } from '@/lib/back-stack';
import { appPath } from '@/lib/locale-path';

/** Goes to a page in place of this one; set by NativeShell, which has the router. */
let replacePage: ((href: string) => void) | null = null;
export function setBackRouter(replace: (href: string) => void): () => void {
  replacePage = replace;
  return () => { if (replacePage === replace) replacePage = null; };
}

/** The top page, `/account` with its dialog closed among it. */
const onTopPage = () => ['', '/account'].includes(appPath(window.location.pathname).replace(/\/+$/, ''));

function goUp() {
  // The app opened on this page, where it was left: up is where the header's back button leads.
  const up = document.querySelector<HTMLAnchorElement>('a[data-timer-leave][data-nav="back"]:not([data-ui="AppHeader.logo"])');
  // In place of this page: a new entry would have the next back lead here again.
  if (replacePage) replacePage(up ? `${appPath(up.pathname)}${up.search}` : '/');
}

export function pressBack(canGoBack: boolean) {
  const layer = closeTopLayer();
  if (layer === 'closed' || backHeld()) return;
  if (layer === 'leave' || onTopPage()) void App.minimizeApp().catch(() => {});
  else if (canGoBack) window.history.back();
  else goUp();
}

export async function startAndroidBack() {
  await App.addListener('backButton', ({ canGoBack }) => pressBack(canGoBack));
}
