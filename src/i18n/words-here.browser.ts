import type { Locale } from './locales';
import type { LanguageWords } from './words';

/** The browser begins with no words: words.ts fetches those of the language read. */
export const WORDS_HERE: Partial<Record<Locale, LanguageWords>> = {};
