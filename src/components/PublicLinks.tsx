'use client';

import Link from '@/components/LocaleLink';
import { usePathname } from '@/hooks/useAppNavigation';
import { useT } from '@/hooks/useT';
import { useLanguageLook } from '@/lib/language-links-sample';
import { INQUIRY_FORM_ON } from '@/lib/inquiry/send-inquiry';
import { hasLanguageLinks } from '@/lib/locale-path';
import { LanguageLinks } from './LanguageLinks';

export function PublicLinks({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useT();
  return <nav data-ui="PublicLinks" aria-label={t('legal.links')} className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-zinc-500 dark:text-zinc-400">
    <Link href="/privacy" onClick={onNavigate} className="press-dim underline underline-offset-4 hover:text-zinc-700 dark:hover:text-zinc-200">{t('privacy.title')}</Link>
    <Link href="/support" onClick={onNavigate} className="press-dim underline underline-offset-4 hover:text-zinc-700 dark:hover:text-zinc-200">{t('support.title')}</Link>
    {INQUIRY_FORM_ON && <Link href="/contact" onClick={onNavigate} className="press-dim underline underline-offset-4 hover:text-zinc-700 dark:hover:text-zinc-200">{t('legal.contact')}</Link>}
  </nav>;
}

// The top page (and /account, which shows it) ends with the privacy policy,
// support and (with the inquiry form on) contact links; no other page has them.
const TOP_PAGES = new Set(['/', '/account']);

/** How wide a page's own column is, padding included, so its foot's left edge is the page's. */
const columnOf = (path: string) => (path === '/' ? 'max-w-[calc(56rem+2rem)]'
  : /^\/(privacy|support)$/.test(path) ? 'max-w-[calc(42rem+2rem)]'
  : /^\/(pll|oll|f2l)\/./.test(path) ? 'max-w-[calc(48rem+2rem)]' : 'max-w-6xl');

export function AppFooter() {
  // The app's static export for iOS adds a trailing slash.
  const path = (usePathname() ?? '/').replace(/\/+$/, '') || '/';
  const look = useLanguageLook();
  const top = TOP_PAGES.has(path);
  // The public pages' languages, on the website only.
  const languages = hasLanguageLinks(path) && look !== 'before';
  if (!top && !languages) return null;
  return (
    <footer data-ui="AppFooter" className={`mx-auto w-full ${columnOf(path)} ${languages
      ? 'flex flex-col items-start gap-3 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]'
      : 'px-4'} pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]`}>
      {top && <PublicLinks />}
      {languages && <LanguageLinks look={look} />}
    </footer>
  );
}
