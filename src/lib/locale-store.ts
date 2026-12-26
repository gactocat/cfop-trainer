import { canWriteData, getPersistenceSnapshot, readStoredValue, subscribeData, writeStoredValue } from '@/lib/persistence';
import { readDisplayHint } from '@/lib/display-hint';
import { LOCALES, type Locale } from '@/i18n/locales';
import type { PathLocale } from '@/i18n/path-locales';

// UI language. Defaults to the browser language on first visit (one the app
// has, else English) and is then persisted.
const STORAGE_KEY = 'pll-app:locale:v1';
const DEFAULT_LOCALE: Locale = 'en';

let cached: Locale | null = null;
// The language chosen in the settings, null when none is (undefined: not read yet).
let chosen: Locale | null | undefined;
// The language of the last page in this tab that comes in more than one
// (a public page: /pll or /ja/pll), null for English; a page with no copy
// of its own reads in it when nothing is chosen. In memory only.
let pageLocale: PathLocale | null = null;
// The public page shown whose URL only follows a chosen language. Once
// nothing is chosen (the account whose choice it was signed out), that URL
// says nothing of the reader's language. In memory only.
let followingPath: string | null = null;
// The language the links led to when the connection was last there. In memory only.
let linkLocale: Locale | null = null;
const listeners = new Set<() => void>();

function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/**
 * The app's language for a BCP 47 tag. Chinese is Traditional for zh-Hant,
 * zh-TW, zh-HK and zh-MO, and Simplified for zh-Hans (zh-Hans-HK too), zh-CN,
 * zh-SG and a plain zh. Keep in step with display-init-script.ts.
 */
export function localeForLanguage(tag: string | undefined): Locale {
  const lang = (tag ?? '').toLowerCase();
  if (lang.startsWith('ja')) return 'ja';
  if (lang.startsWith('es')) return 'es';
  if (lang.startsWith('vi')) return 'vi';
  if (lang.startsWith('fr')) return 'fr';
  if (/^th(-|$)/.test(lang)) return 'th';
  if (/^de(-|$)/.test(lang)) return 'de';
  if (lang === 'zh' || lang.startsWith('zh-')) {
    if (/-hans\b/.test(lang)) return 'zh-Hans';
    if (/-(hant|tw|hk|mo)\b/.test(lang)) return 'zh-Hant';
    return 'zh-Hans';
  }
  return DEFAULT_LOCALE;
}

function fromNavigator(): Locale {
  if (typeof navigator === 'undefined') return DEFAULT_LOCALE;
  return localeForLanguage(navigator.language);
}

// Until the settings are loaded (account sign-in, the iOS app's storage),
// the language last shown on this device stands in for the stored one, so
// the page does not switch to the browser language and back.
function fallback(): Locale {
  const { mode } = getPersistenceSnapshot();
  if (mode !== 'guest' && mode !== 'account') {
    const { locale } = readDisplayHint();
    if (locale) return locale;
  }
  return fromNavigator();
}

function readFromStorage(): Locale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE;
  try {
    const raw = readStoredValue(STORAGE_KEY);
    return isLocale(raw) ? raw : fallback();
  } catch {
    return fallback();
  }
}

function readChosen(): Locale | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = readStoredValue(STORAGE_KEY);
    return isLocale(raw) ? raw : null;
  } catch {
    return null;
  }
}

function writeToStorage(locale: Locale): void {
  if (typeof window === 'undefined') return;
  writeStoredValue(STORAGE_KEY, locale);
}

export function getSnapshot(): Locale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE;
  if (cached === null) cached = readFromStorage();
  return cached;
}

// The server renders English (under /ja and the others, that language: useLocale); the client
// switches right after hydration (see useMounted for why the two must differ
// this way). For another language, the head script keeps the prerendered
// text hidden until then (display-init-script.ts).
export function getServerSnapshot(): Locale {
  return DEFAULT_LOCALE;
}

/** The language chosen in the settings, or null: the URL's or the browser's is shown then. */
export function getChosenSnapshot(): Locale | null {
  if (typeof window === 'undefined') return null;
  if (chosen === undefined) chosen = readChosen();
  return chosen;
}

export function getServerChosenSnapshot(): Locale | null {
  return null;
}

export const getPageLocaleSnapshot = (): PathLocale | null => pageLocale;
export const getServerPageLocaleSnapshot = (): PathLocale | null => null;

export const getFollowingPathSnapshot = (): string | null => followingPath;
export const getServerFollowingPathSnapshot = (): string | null => null;

/** Notes the public page shown (LocaleUrl): its language, or only that its URL follows a choice. */
export function notePublicPage(pathname: string, locale: PathLocale | null): void {
  const following = getChosenSnapshot() !== null;
  // The choice is gone, and its page still shown: as noted then.
  if (!following && followingPath === pathname) return;
  const [nextLocale, nextPath] = following ? [null, pathname] : [locale, null];
  if (nextLocale === pageLocale && nextPath === followingPath) return;
  pageLocale = nextLocale;
  followingPath = nextPath;
  listeners.forEach((l) => l());
}

/**
 * Without a connection, the language the links lead to, or null: the one
 * shown. The pages they lead to are on the device in the language they were
 * in when the connection ended (Next.js fetches a link's page ahead), so a
 * language chosen since changes the words, not the links.
 */
export const getLinkLocaleSnapshot = (): Locale | null => (navigator.onLine ? null : linkLocale);
export const getServerLinkLocaleSnapshot = (): Locale | null => null;

/** Notes the language the links lead to, while there is a connection (LocaleUrl). */
export function noteLinkLocale(locale: Locale): void {
  if (navigator.onLine) linkLocale = locale;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Chooses the language in the settings (useLocale leaves out the one shown). */
export function setLocale(locale: Locale): void {
  if (!canWriteData() || locale === getChosenSnapshot()) return;
  writeToStorage(locale);
  cached = locale;
  chosen = locale;
  listeners.forEach((l) => l());
}

subscribeData(() => {
  cached = null;
  chosen = undefined;
  listeners.forEach((listener) => listener());
});

// The links and the URL go by the connection too.
if (typeof window !== 'undefined') {
  for (const change of ['online', 'offline']) window.addEventListener?.(change, () => { listeners.forEach((listener) => listener()); });
}
