// Each language's words as the browser fetches them (words.ts): one file for
// everybody who reads it, one with developer mode's text. Written into the
// build by next.config.ts, once its files are compiled, and named by their
// content, so a file kept from an earlier build is right or not asked for.
// Node only: what is in them is in word-contents.ts, for the browser too.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOCALES, type Locale } from './locales';
import { devTextIn, wordsIn } from './word-contents';
import type { WordFiles } from './words';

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
