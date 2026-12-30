// The words the app has at hand. A visitor's browser fetches the language
// they read, and English where the page's HTML is in it: one file each
// (word-files.ts), not a part of any script. The head script knows the
// language before the first paint and begins the fetch (WORDS_GLOBAL,
// display-init-script.ts); hydration waits for the language of the HTML
// (WordsGate). A language wanted later (the settings, an account's) is
// fetched then, and the app stays in the one it shows until it is here
// (`shownLocale`), also when it does not come: it is asked for again after a
// while and once the connection is back.
//
// The server has every language (words-here.ts).
import { WORDS_HERE } from '#words-here';
import { LOCALES, WORDS_FOLDER, WORDS_GLOBAL, type Locale } from './locales';
import type { MessageKey, Messages } from './messages.en';

export interface LanguageWords {
  messages: Partial<Messages>;
  /** Each case's caption (case-captions.ts), by "pll/T". */
  captions: Record<string, string>;
}
/** The names of the files with a language's words, and with developer mode's text in it. */
export interface WordFiles { words: string; dev: string }

/** What the head script leaves (display-init-script.ts): the files' names, what their URLs end in, and the fetches it began. */
interface HeadWords {
  files: Partial<Record<Locale, WordFiles>>;
  query: string;
  here: Partial<Record<Locale, LanguageWords>>;
  coming: Partial<Record<Locale, Promise<LanguageWords>>>;
}

/** Between two tries for a language that did not come. */
const AGAIN_MS = [1000, 3000, 10_000, 30_000];

const browser = typeof window !== 'undefined';
// No head script ran on a page the server gave up on (a shared link that is
// not there), which React draws whole in the browser: the names again.
const head = (browser ? (window as unknown as Record<string, HeadWords | undefined>)[WORDS_GLOBAL] : undefined)
  ?? { files: JSON.parse(process.env.WORD_FILES ?? '{}') as HeadWords['files'], query: process.env.WORD_FILES_QUERY ?? '', here: {}, coming: {} };
const here: Partial<Record<Locale, LanguageWords>> = { ...WORDS_HERE };
const coming: Partial<Record<Locale, Promise<boolean>>> = {};
/** Asked for in vain, until it comes. */
const missing = new Set<Locale>();
const listeners = new Set<() => void>();
const lostListeners = new Set<() => void>();
/** The language the app was last drawn in. */
let shown: Locale | null = null;

const changed = () => listeners.forEach((listener) => listener());

export function subscribeWords(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
/** Goes up as another language is at hand (the developers' list of help texts shows them all). */
export const getLanguagesHere = () => LOCALES.filter(wordsHere).length;

/** Calls back when a language's file is not to be had though there is a connection: a deploy may have removed it (lib/deploy-watch.ts). */
export function onWordsLost(listener: () => void): () => void {
  lostListeners.add(listener);
  return () => { lostListeners.delete(listener); };
}

async function read(name: string | undefined): Promise<unknown> {
  if (!name) throw new Error('no such words');
  const response = await fetch(`${WORDS_FOLDER}${name}.json${head.query}`);
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return response.json();
}

async function fetchWords(locale: Locale): Promise<LanguageWords> {
  // `next dev` writes no files.
  if (process.env.NODE_ENV === 'development') return (await import('./word-contents')).wordsIn(locale);
  const begun = head.coming[locale];
  delete head.coming[locale];
  return begun ?? await read(head.files[locale]?.words) as LanguageWords;
}

/** One try for a language's words; false when they did not come. */
export function loadWords(locale: Locale): Promise<boolean> {
  if (wordsHere(locale)) {
    changed(); // The head script's fetch may have ended unheard.
    return Promise.resolve(true);
  }
  return coming[locale] ??= fetchWords(locale).then((words) => {
    here[locale] = words;
    missing.delete(locale);
    return true;
  }, (error: unknown) => {
    console.warn('The words of a language did not come', error);
    missing.add(locale);
    if (navigator.onLine) lostListeners.forEach((listener) => listener());
    return false;
  }).finally(() => {
    delete coming[locale];
    changed();
  });
}

/** Whether a language's words are at hand. */
export function wordsHere(locale: Locale): boolean {
  here[locale] ??= head.here[locale];
  return here[locale] !== undefined;
}
/** Asked for in vain, so nothing need wait for it. */
export const wordsMissing = (locale: Locale) => missing.has(locale);

/** Goes on asking for a language until it comes or the returned function is called. */
export function wantWords(locale: Locale): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let tries = 0;
  const ask = () => {
    clearTimeout(timer);
    void loadWords(locale).then((came) => {
      if (came || stopped) return;
      clearTimeout(timer);
      timer = setTimeout(ask, AGAIN_MS[Math.min(tries++, AGAIN_MS.length - 1)]);
    });
  };
  ask();
  window.addEventListener('online', ask);
  return () => {
    stopped = true;
    clearTimeout(timer);
    window.removeEventListener('online', ask);
  };
}

/** The language to show for the one wanted: that one, or the one shown until its words are here. */
export const shownLocale = (wanted: Locale): Locale => (wordsHere(wanted) || shown === null ? wanted : shown);
/** Notes the language the app is drawn in. */
export function noteShownLocale(locale: Locale): void {
  if (wordsHere(locale)) shown = locale;
}

/** A language's words; without them those of the language shown, or of any at hand (firstWords). */
export function wordsOf(locale: Locale): LanguageWords {
  if (wordsHere(locale)) return here[locale]!;
  const other = [shown, ...LOCALES].find((each) => each && wordsHere(each));
  return other ? here[other]! : { messages: {}, captions: {} };
}

let opening: Promise<void> | null = null;
/**
 * What hydration waits for (WordsGate): the words of the language the HTML is
 * in; null once they are here. When they do not come, the page is used in
 * another: the reader's own, else English.
 */
export function firstWords(locale: Locale): Promise<void> | null {
  if (shown !== null) return null;
  if (wordsHere(locale)) {
    shown = locale;
    return null;
  }
  return opening ??= new Promise((resolve) => {
    const wants = [wantWords(locale)];
    const look = () => {
      const other = LOCALES.find(wordsHere);
      if (!wordsHere(locale) && !(missing.has(locale) && other)) {
        if (missing.has(locale) && wants.length === 1 && locale !== 'en') wants.push(wantWords('en'));
        return;
      }
      shown = wordsHere(locale) ? locale : other!;
      unsubscribe();
      wants.forEach((stop) => stop());
      resolve();
    };
    const unsubscribe = subscribeWords(look);
  });
}

const dev: Partial<Record<Locale, Partial<Messages>>> = {};
const devAsked = new Set<Locale>();
let devVersion = 0;
/** Goes up as developer mode's text comes. */
export const getDevTextVersion = () => devVersion;
export const getServerDevTextVersion = () => 0;
/**
 * Developer mode's text, which only developers see and so only they fetch,
 * when it is first shown; empty until it is here, in the server's HTML too.
 */
export function devText(locale: Locale, key: MessageKey): string {
  if (browser && !dev[locale] && !devAsked.has(locale)) {
    devAsked.add(locale);
    const text = process.env.NODE_ENV === 'development' ? import('./word-contents').then(({ devTextIn }) => devTextIn(locale)) : read(head.files[locale]?.dev) as Promise<Partial<Messages>>;
    text.then((messages) => {
      dev[locale] = messages;
      devVersion += 1;
      changed();
    }, (error: unknown) => {
      console.warn('Developer mode\'s text did not come', error);
      setTimeout(() => { devAsked.delete(locale); }, AGAIN_MS[2]);
    });
  }
  return dev[locale]?.[key] ?? '';
}
