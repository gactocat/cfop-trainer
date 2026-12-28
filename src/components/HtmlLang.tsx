'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { useLocale } from '@/hooks/useLocale';
import { useMounted } from '@/hooks/useMounted';
import { usePersistence } from '@/hooks/usePersistence';
import { isDataLoaded } from '@/lib/persistence';
import { noteShownLocale, subscribeWords, wantWords, wordsMissing } from '@/i18n/words';
import { LOCALE_PENDING_ATTRIBUTE, writeDisplayHint } from '@/lib/display-hint';

// Keeps <html lang> on the chosen language. The head script set it (and hid
// the prerendered English when another language was chosen) before the first
// paint; once the client has rendered in that language, the page is shown and
// the language is recorded for the next load's first paint, but for a page
// read in its URL's language alone (under /ja, say): the next English page is not.
// The language wanted is fetched here when its words are not at hand; until
// they come or fail to, a hidden page stays hidden.
export function HtmlLang(): null {
  const { locale, wanted, byPage } = useLocale();
  const coming = useSyncExternalStore(subscribeWords, () => wanted !== locale && !wordsMissing(wanted), () => false);
  const mounted = useMounted();
  const loaded = isDataLoaded(usePersistence());
  useEffect(() => { noteShownLocale(locale); }, [locale]);
  useEffect(() => (mounted && wanted !== locale ? wantWords(wanted) : undefined), [mounted, wanted, locale]);
  useEffect(() => {
    if (!mounted || coming) return;
    const html = document.documentElement;
    html.lang = locale;
    html.removeAttribute(LOCALE_PENDING_ATTRIBUTE);
  }, [mounted, locale, coming]);
  useEffect(() => {
    if (mounted && loaded && !byPage) writeDisplayHint({ locale: wanted });
  }, [mounted, wanted, loaded, byPage]);
  return null;
}
