import type { Locale } from '@/i18n/messages';
import { isPathLocale, PATH_LOCALES, PATH_SEGMENTS, segmentLocale, type PathLocale } from '@/i18n/path-locales';
import { indexedPaths } from '@/lib/site-pages';
import { SOLVE_MODE, SOLVE_MODES } from '@/lib/solve/solve-modes';

// The public pages (lib/site-pages.ts) also have a copy in each language of
// PATH_LOCALES, under its folder (/ja/pll, /zh-hans/pll), prerendered in it
// so search engines find it (app/[locale]/, docs/i18n.md). So do the pages a
// public page keeps its screen behind (a solve's records and one solve of
// them, KeptScreen), unlisted and noindex, so a solve read in Japanese stays
// as it was behind them. Every other page, and every other language, has the
// one URL. Inside the app a page's path is always the English one
// (`appPath`); links and moves add the language for whoever reads the app in
// one of these (`localizeHref`). The iOS export has none of these pages, so
// nothing there is ever localized.

const native = process.env.NEXT_PUBLIC_NATIVE_APP === '1';

/** The pages with a copy in each language that search engines are not shown. */
export const UNLISTED_LOCALE_PATHS: readonly string[] = SOLVE_MODES.flatMap((mode) => [`${SOLVE_MODE[mode].href}/records`, `${SOLVE_MODE[mode].href}/records/detail`]);

let variants: Set<string> | null = null;

/** The path without a trailing slash (the iOS export adds one), decoded. */
function normalize(path: string): string {
  const trimmed = path.length > 1 ? path.replace(/\/+$/, '') : path;
  try { return decodeURIComponent(trimmed) || '/'; } catch { return trimmed || '/'; }
}

const PREFIXED = new RegExp(`^/(${PATH_LOCALES.map((locale) => PATH_SEGMENTS[locale]).join('|')})(?=/|$)`);

/** The language a path is in: 'ja' under /ja, else null (English, or the reader's). */
export function pathLocale(pathname: string | null | undefined): PathLocale | null {
  return segmentLocale((pathname && PREFIXED.exec(pathname)?.[1]) || '') ?? null;
}

/** A path as the app knows its page: /ja/pll/T is /pll/T. */
export function appPath(pathname: string): string {
  return pathname.replace(PREFIXED, '') || '/';
}

/** Whether a page (its app path, no query) has a copy in each language with pages of its own. */
export function hasLocalePages(path: string): boolean {
  variants ??= new Set([...indexedPaths(), ...UNLISTED_LOCALE_PATHS].map(normalize));
  return variants.has(normalize(path));
}

/** Whether a page ends with links to itself in each language (LanguageLinks): the public ones, but where a solve is timed. */
export function hasLanguageLinks(path: string): boolean {
  return !native && hasLocalePages(path) && !path.startsWith('/solve/');
}

/** A page's path in a language: under its folder where it has pages of its own and this is one of them. */
export function localePath(path: string, locale: Locale): string {
  const app = appPath(path);
  if (native || !isPathLocale(locale) || !hasLocalePages(app)) return app;
  return `/${PATH_SEGMENTS[locale]}${app === '/' ? '' : app}`;
}

/**
 * A link's href for a reader in `locale`: a path on this site, with its query
 * and hash, moved to that language's copy or out of another's. Anything else
 * is left as it is.
 */
export function localizeHref(href: string, locale: Locale): string {
  if (!href.startsWith('/') || href.startsWith('//')) return href;
  const cut = href.search(/[?#]/);
  const path = cut < 0 ? href : href.slice(0, cut);
  const rest = cut < 0 ? '' : href.slice(cut);
  const moved = localePath(path, locale);
  return moved === path ? href : `${moved}${rest}`;
}
