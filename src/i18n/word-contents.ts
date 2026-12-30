// What a language's words are: those for everybody who reads it, and
// developer mode's text. The server takes them from here (words-here.ts), the
// build writes them into files (word-files.ts), and under `next dev`, which
// writes none, the browser takes them from here too (words.ts). So nothing
// here or in what it imports may need Node: a browser's module that does
// leaves every page of `next dev` an error, though the build is fine.
import { F2L_IDS } from '../types/f2l';
import { OLL_IDS } from '../types/oll';
import { PLL_IDS } from '../types/pll';
import { caseCaption } from './case-captions';
import type { Locale } from './locales';
import { MESSAGES } from './messages';
import { isDevText, type Messages } from './messages.en';
import type { LanguageWords } from './words';

const PRACTICES = [['pll', PLL_IDS], ['oll', OLL_IDS], ['f2l', F2L_IDS]] as const;

function captionsIn(locale: Locale): LanguageWords['captions'] {
  return Object.fromEntries(PRACTICES.flatMap(([practice, ids]) => ids.map((id) => [`${practice}/${id}`, caseCaption(practice, id, locale) ?? ''])));
}

const partOf = (locale: Locale, dev: boolean) => Object.fromEntries(Object.entries(MESSAGES[locale]).filter(([key]) => isDevText(key) === dev));

/** What everybody who reads a language gets. */
export const wordsIn = (locale: Locale): LanguageWords => ({ messages: partOf(locale, false), captions: captionsIn(locale) });
/** Developer mode's text, in English where a language has none of its own. */
export const devTextIn = (locale: Locale): Partial<Messages> => partOf(locale, true);
