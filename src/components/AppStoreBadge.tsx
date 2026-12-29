'use client';

import Image from 'next/image';
import { useCallback, useState } from 'react';
import { useLocale } from '@/hooks/useLocale';
import { useT } from '@/hooks/useT';
import type { Locale } from '@/i18n/locales';
import { APP_STORE_URL } from '@/lib/site-metadata';
import { LINK, TOUCH_TARGET } from './ui';

/** The least height Apple allows on a screen, and how it draws the badge. */
const HEIGHT = 40;
/** Each badge's width at that height, as in its file (public/app-store-badge). */
const WIDTH: Record<Locale, number> = {
  en: 119.66407, de: 119.66407, es: 119.66407, fr: 126.50751, vi: 119.66407, th: 119.66407,
  ja: 108.85157, 'zh-Hans': 108.85157, 'zh-Hant': 108.85157,
};
/** How far below the window its picture is fetched. */
const AHEAD = '300px';

/**
 * The way to the iOS app's App Store page: Apple's own badge in the language
 * shown, as Apple gives it (docs/app-store/website.md: never drawn over,
 * recoloured or moved, and 10 px clear on every side). Its picture is fetched
 * once it is near the window, in a place of its size. One that does not come
 * (offline, before it was ever seen) leaves its name as a link in that place;
 * `picture` off is that state, for the component catalog. On the website only:
 * the app draws nothing and has none of this code.
 */
export function AppStoreBadge({ picture = true }: { picture?: boolean }) {
  return process.env.NEXT_PUBLIC_NATIVE_APP === '1' ? null : <Badge picture={picture} />;
}

function Badge({ picture }: { picture: boolean }) {
  const { t } = useT();
  const { locale } = useLocale();
  const [near, setNear] = useState(false);
  const [failed, setFailed] = useState<Locale | null>(null);
  const place = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      setNear(true);
    }, { rootMargin: AHEAD });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const words = !picture || failed === locale;
  const size = { width: WIDTH[locale], height: HEIGHT };
  return (
    <div ref={place} data-ui="AppStoreBadge" className="flex items-center" style={{ minHeight: HEIGHT }}>
      <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" aria-label={t('appStore.badge')}
        className={words ? LINK : `${TOUCH_TARGET} press-dim block rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600`}
        style={words ? undefined : size}>
        {words ? t('appStore.badge')
          : near && <Image key={locale} src={`/app-store-badge/${locale}.svg`} alt="" {...size} loading="eager" className="max-w-none" style={size} onError={() => setFailed(locale)} />}
      </a>
    </div>
  );
}
