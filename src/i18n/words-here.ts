import type { Locale } from './locales';
import { LOCALES } from './locales';
import { wordsIn } from './word-contents';
import type { LanguageWords } from './words';

/** The server renders every language, so it has all words (package.json, `imports`; the browser: words-here.browser.ts). */
export const WORDS_HERE: Partial<Record<Locale, LanguageWords>> = Object.fromEntries(LOCALES.map((locale) => [locale, wordsIn(locale)]));
