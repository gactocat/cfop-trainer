'use client';

import NextLink from 'next/link';
import { useCallback, useEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import { usePathname } from '@/hooks/useAppNavigation';
import { useChooseLanguage } from '@/hooks/useChooseLanguage';
import { useDismiss } from '@/hooks/useFloating';
import { useLocale } from '@/hooks/useLocale';
import { usePersistence } from '@/hooks/usePersistence';
import { useT } from '@/hooks/useT';
import { LOCALES, LOCALE_LABELS, type Locale } from '@/i18n/messages';
import { localePath } from '@/lib/locale-path';
import { buttonClass, CheckIcon, ChevronIcon, LanguageIcon, TOUCH_TARGET } from './ui';

/**
 * A public page's foot: the page in each language, each named in itself, in
 * the settings' order. Real links in the first HTML (next/link: LocaleLink
 * would turn them back to the language shown), for search engines and
 * without scripts. Pressed, a language is chosen as in the settings, and
 * LocaleUrl moves the page to its URL in place; opened in a new tab, it is
 * chosen there (openedByLanguageLink). The one shown is no link.
 */
export function LanguageLinks({ look }: { look: 'a' | 'b' }) {
  return look === 'a' ? <LanguageMenu /> : <LanguageRow />;
}

/** Chooses a language pressed, once the settings are known. */
function usePick(): (to: Locale) => void {
  const choose = useChooseLanguage();
  const { mode } = usePersistence();
  const loaded = mode === 'guest' || mode === 'account';
  // Pressed before that: the last one waits.
  const waiting = useRef<Locale | null>(null);
  useEffect(() => {
    if (!loaded || !waiting.current) return;
    choose(waiting.current);
    waiting.current = null;
  }, [loaded, choose]);
  return (to) => { if (loaded) choose(to); else waiting.current = to; };
}

/** A: a small button with the language shown, which opens the list over it (<details>, so it opens without scripts too). */
function LanguageMenu() {
  const { t } = useT();
  const { locale } = useLocale();
  const box = useRef<HTMLDetailsElement>(null);
  const button = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const pick = usePick();
  const hide = useCallback(() => { if (box.current) box.current.open = false; }, []);
  // It stands on the page, so it may scroll with it. A press outside only closes it.
  useDismiss(open, [box], button, hide, () => true, false);
  // Safari does not focus a pressed link: only a focus that goes elsewhere closes it.
  const onBlur = (event: FocusEvent) => {
    if (event.relatedTarget && !box.current?.contains(event.relatedTarget)) hide();
  };
  return (
    <details ref={box} data-ui="LanguageLinks" className="group relative" onBlur={onBlur} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary ref={button} className={`${buttonClass('secondary', 'sm')} cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden`}>
        <LanguageIcon className="size-3.5 text-zinc-500 dark:text-zinc-400" />
        <span className="sr-only">{t('settings.language.title')}: </span>
        <span lang={locale}>{LOCALE_LABELS[locale]}</span>
        <ChevronIcon className="-mr-0.5 size-3.5 -rotate-90 text-zinc-500 group-open:rotate-90 dark:text-zinc-400" />
      </summary>
      <nav aria-label={t('settings.language.title')}
        className="absolute bottom-full left-0 z-20 mb-1.5 w-max min-w-full rounded-lg border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-800">
        <ul>
          {LOCALES.map((to) => (
            <li key={to}>
              <Language to={to} onPick={() => { pick(to); hide(); button.current?.focus({ preventScroll: true }); }}
                className="flex h-8 items-center justify-between gap-4 rounded-md px-2.5 text-[13px] font-medium text-zinc-700 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600 pointer-coarse:h-11 dark:text-zinc-200"
                link="hover:bg-zinc-100 dark:hover:bg-zinc-700">
                {to === locale && <CheckIcon className="size-3.5 text-zinc-500 dark:text-zinc-400" />}
              </Language>
            </li>
          ))}
        </ul>
      </nav>
    </details>
  );
}

/** B: every name in a row, as the top page's foot has its links. */
function LanguageRow() {
  const { t } = useT();
  const { locale } = useLocale();
  const pick = usePick();
  const row = useRef<HTMLElement>(null);
  // The link pressed is no link any more: the focus stays on its name.
  const picked = useRef(false);
  useEffect(() => {
    if (picked.current) row.current?.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true });
    picked.current = false;
  }, [locale]);
  return (
    <nav ref={row} data-ui="LanguageLinks" aria-label={t('settings.language.title')}>
      {/* On a touch screen the lines stand as far apart as each name reaches. */}
      <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-zinc-500 pointer-coarse:gap-y-7 dark:text-zinc-400">
        {LOCALES.map((to) => (
          <li key={to}>
            <Language to={to} onPick={() => { picked.current = true; pick(to); }}
              className={`${TOUCH_TARGET} block whitespace-nowrap rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600`}
              link="press-dim underline underline-offset-4 hover:text-zinc-700 dark:hover:text-zinc-200" />
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Language({ to, className, link, onPick, children }: {
  to: Locale;
  className: string;
  /** Its look as a link. */
  link: string;
  onPick: () => void;
  children?: ReactNode;
}) {
  const path = usePathname();
  const { locale } = useLocale();
  if (to === locale) return <span lang={to} tabIndex={-1} aria-current="true" className={className}>{LOCALE_LABELS[to]}{children}</span>;
  return (
    <NextLink href={localePath(path, to)} hrefLang={to} lang={to} prefetch={false} data-nav="stay" className={`${className} ${link}`}
      onClick={(event) => {
        // A new tab or window: the browser's to open.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onPick();
      }}>
      {LOCALE_LABELS[to]}{children}
    </NextLink>
  );
}
