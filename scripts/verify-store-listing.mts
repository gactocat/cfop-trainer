// Run with Node 24: node scripts/verify-store-listing.mts
//
// The App Store listing's texts (docs/app-store/metadata/<App Store locale>):
// every file is there, within App Store Connect's limits, with no trademark of
// the cube, no other platform (guideline 2.3.10), the pages of its own language,
// and in Japanese no ソルブ but in What's New.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '../docs/app-store/metadata');
/** The locale's folder on cfop.app; en-US and ja keep the pages Apple approved. */
const FOLDERS: Record<string, string> = { 'en-US': '', ja: '', 'de-DE': 'de/', 'es-MX': 'es/', 'fr-FR': 'fr/', vi: 'vi/', th: 'th/', 'zh-Hans': 'zh-hans/', 'zh-Hant': 'zh-hant/' };
/** In characters. App Store Connect took ja's keywords, over 100 bytes; the later ones stay within the 100 bytes its help states. */
const LIMITS = { name: 30, subtitle: 30, promotional_text: 170, description: 4000, release_notes: 4000, keywords: 100 } as const;
const TRADEMARK = /rubik|rubic|รูบิ[คก]|zauberwürfel|ルービック|鲁比克|魯比克/i;
/** Not a common word: a newcomer reads タイム or タイマー (docs/i18n.md). What's New is read by those who have the app. */
const JARGON = /ソルブ/;
const PLATFORM = /android|google play|chrome|windows/i;

assert.deepEqual(readdirSync(ROOT).sort(), Object.keys(FOLDERS).sort());
const faults: string[] = [];
for (const [locale, folder] of Object.entries(FOLDERS)) {
  const read = (name: string) => readFileSync(join(ROOT, locale, `${name}.txt`), 'utf8').replace(/\n$/, '');
  const need = (ok: boolean, fault: string) => { if (!ok) faults.push(`${locale}: ${fault}`); };
  const lengths = Object.entries(LIMITS).map(([name, limit]) => {
    const text = read(name);
    const { length } = [...text];
    need(length > 0 && length <= limit, `${name} has ${length} characters of ${limit}`);
    need(text === text.trim(), `${name} has space around it`);
    need(!TRADEMARK.test(text), `${name} names the cube's trademark`);
    need(!PLATFORM.test(text), `${name} names another platform`);
    need(locale !== 'ja' || name === 'release_notes' || !JARGON.test(text), `${name} says ソルブ, not タイム or タイマー`);
    return `${name} ${length}`;
  });
  const words = read('keywords').split(',');
  const bytes = Buffer.byteLength(read('keywords'));
  need(locale === 'ja' || bytes <= 100, `keywords take ${bytes} bytes of 100`);
  need(words.every((word) => word && word === word.trim()) && new Set(words).size === words.length, 'a keyword is empty, spaced or there twice');
  for (const page of ['privacy', 'support']) need(read(`${page}_url`) === `https://cfop.app/${folder}${page}`, `${page}_url is not its language's page`);
  need(['description', 'release_notes'].every((name) => read(name).split('\n').filter((line) => /^[•・]/.test(line)).length === readFileSync(join(ROOT, 'en-US', `${name}.txt`), 'utf8').split('\n').filter((line) => line.startsWith('•')).length), 'has more or fewer points than en-US');
  if (locale === 'fr-FR') need(!/ [:;?!»]|« /.test(read('description') + read('release_notes')), 'a plain space where French has a no-break one');
  console.log(`${locale.padEnd(8)}${lengths.join('  ')} (${bytes} bytes)`);
}
if (JARGON.test(readFileSync(join(ROOT, '../promo-text/ja.json'), 'utf8'))) faults.push('ja: the promotional images say ソルブ, not タイム or タイマー');
assert.deepEqual(faults, []);
console.log('verify-store-listing: ok');
