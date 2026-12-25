'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useSyncExternalStore } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { usePersistence } from '@/hooks/usePersistence';
import { MESSAGES } from '@/i18n/messages';
import { LOCALE_OFFER_ATTRIBUTE, LOCALE_OFFER_CLOSED_KEY } from '@/lib/display-hint';
import { pathLocale } from '@/lib/locale-path';
import { getChosenSnapshot, getServerChosenSnapshot, localeForLanguage, setLocale, subscribe } from '@/lib/locale-store';
import { buttonClass, CloseIcon, iconButtonClass } from './ui';

const closedListeners = new Set<() => void>();
const subscribeClosed = (listener: () => void) => { closedListeners.add(listener); return () => { closedListeners.delete(listener); }; };
function readClosed(): boolean {
  try { return localStorage.getItem(LOCALE_OFFER_CLOSED_KEY) !== null; } catch { return false; }
}

/**
 * One line atop a page under /ja, /vi... (app/[locale]/layout.web.tsx) for a browser in
 * another language, nothing chosen in the settings: "View in English" in
 * that language (English for one the app lacks). Pressed, that language is
 * chosen, as in the settings, and LocaleUrl moves to its URL; closed,
 * it is not shown in this browser again (a key on the device only). The head
 * script keeps its place from the first paint (display-init-script.ts), so
 * nothing moves; it steps aside while timing.
 */
export function LocaleOffer() {
  const mounted = useMounted();
  const { mode } = usePersistence();
  const loaded = mode === 'guest' || mode === 'account';
  const chosen = useSyncExternalStore(subscribe, getChosenSnapshot, getServerChosenSnapshot);
  const closed = useSyncExternalStore(subscribeClosed, readClosed, () => true);
  const browser = mounted ? localeForLanguage(navigator.language) : null;
  const page = pathLocale(usePathname());
  const show = browser !== null && browser !== page && !closed && chosen === null;
  useEffect(() => {
    if (!mounted) return;
    if (show) document.documentElement.setAttribute(LOCALE_OFFER_ATTRIBUTE, '');
    else document.documentElement.removeAttribute(LOCALE_OFFER_ATTRIBUTE);
  }, [mounted, show]);
  const close = () => {
    try { localStorage.setItem(LOCALE_OFFER_CLOSED_KEY, '1'); } catch { /* Private mode: shown again next time. */ }
    closedListeners.forEach((listener) => listener());
  };
  const words = browser ? MESSAGES[browser] : null;
  return (
    <div data-ui="LocaleOffer" data-timer-hide="" lang={browser ?? undefined} className="locale-offer -mt-3 mb-3 h-8 items-center justify-end gap-1">
      {show && words && (
        <>
          <button type="button" disabled={!loaded} onClick={() => setLocale(browser)} className={buttonClass('secondary', 'sm')}>
            {words['settings.language.viewIn']}
          </button>
          <button type="button" onClick={close} aria-label={words['common.close']} title={words['common.close']} className={iconButtonClass('ghost', false, 'sm')}>
            <CloseIcon />
          </button>
        </>
      )}
    </div>
  );
}
