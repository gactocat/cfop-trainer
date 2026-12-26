// Each language's words as the browser fetches them (words.ts): one file for
// everybody who reads it, one with developer mode's text. Written into the
// build by next.config.ts, once its files are compiled, and named by their
// content, so a file kept from an earlier build is right or not asked for.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { F2L_IDS } from '../types/f2l';
import { OLL_IDS } from '../types/oll';
import { PLL_IDS } from '../types/pll';
import { caseCaption } from './case-captions';
import { LOCALES, type Locale } from './locales';
import { MESSAGES } from './messages';
import { isDevText, type Messages } from './messages.en';
import type { LanguageWords, WordFiles } from './words';

const PRACTICES = [['pll', PLL_IDS], ['oll', OLL_IDS], ['f2l', F2L_IDS]] as const;

function captionsIn(locale: Locale): LanguageWords['captions'] {
  return Object.fromEntries(PRACTICES.flatMap(([practice, ids]) => ids.map((id) => [`${practice}/${id}`, caseCaption(practice, id, locale) ?? ''])));
}

const partOf = (locale: Locale, dev: boolean) => Object.fromEntries(Object.entries(MESSAGES[locale]).filter(([key]) => isDevText(key) === dev));

/** What everybody who reads a language gets. */
export const wordsIn = (locale: Locale): LanguageWords => ({ messages: partOf(locale, false), captions: captionsIn(locale) });
/** Developer mode's text, in English where a language has none of its own. */
export const devTextIn = (locale: Locale): Partial<Messages> => partOf(locale, true);

function contents(): { locale: Locale; part: keyof WordFiles; name: string; text: string }[] {
  return LOCALES.flatMap((locale) => ([['words', wordsIn(locale)], ['dev', devTextIn(locale)]] as const).map(([part, content]) => {
    const text = JSON.stringify(content);
    return { locale, part, name: `${part}.${locale}.${createHash('sha256').update(text).digest('hex').slice(0, 12)}`, text };
  }));
}

/** Their names, for the head script (display-init-script.ts); an address is WORDS_FOLDER, the name and `.json`. */
export function wordFiles(): Record<Locale, WordFiles> {
  const files = {} as Record<Locale, WordFiles>;
  for (const { locale, part, name } of contents()) files[locale] = { ...files[locale], [part]: name };
  return files;
}

export function writeWordFiles(distDir: string) {
  mkdirSync(join(distDir, 'static', 'media'), { recursive: true });
  for (const { name, text } of contents()) writeFileSync(join(distDir, 'static', 'media', `${name}.json`), text);
}
