// Run with Node 24: node scripts/verify-play-listing.mts
//
// Google Play's listing (docs/google-play/metadata/<Play Console language>):
// every file is there, within Google Play's limits and its metadata policy
// (docs/google-play/README.md): no emoji, no words in capitals but names, no
// ranks, prices or calls to download, the short text not said again in the full
// one. And our own: no trademark of the cube, no other platform, and in Japanese
// no ソルブ. What differs from the App Store's texts is what the app differs in.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '../docs/google-play/metadata');
const LANGUAGES = ['en-US', 'ja-JP', 'de-DE', 'es-419', 'fr-FR', 'th', 'vi', 'zh-CN', 'zh-TW'];
/** In characters, a wide one counted as one (Google's help says so). */
const LIMITS = { title: 30, short_description: 80, full_description: 4000 } as const;
/** The name in every language, which the App Store has too. */
const TITLE = 'CFOP Trainer App';
const TRADEMARK = /rubik|rubic|รูบิ[คก]|zauberwürfel|ルービック|鲁比克|魯比克/i;
const PLATFORM = /\b(ios|ipados|iphone|ipad|apple|app store|mac|macos|windows|web ?site)\b|アップル|苹果|蘋果/i;
const EMOJI = /\p{Extended_Pictographic}|[★☆]/u;
/** Ranks, prices and calls to download, in each language. A figure's label (Best, ao5) is none. */
const PROMOTION = /#1|№|\bfree\b|discount|\bsale\b|download|install|award|number one|the best|kostenlos|gratis|gratuit|herunterladen|installier|descarga|instala|téléchar|ฟรี|ดาวน์โหลด|ติดตั้ง|miễn phí|tải xuống|tải về|cài đặt ngay|無料|ダウンロード|インストール|最高|No\.? ?1|免费|免費|下载|下載|安装|安裝|最佳|最好|第一名/i;
/** Names of the method, its steps and of the makers, written so. */
const NAMES = new Set(['CFOP', 'F2L', 'OLL', 'PLL', 'LL', 'AUF', 'WCA', 'DNF', 'TPS', 'GAN', '3D', 'App', 'QiYi']);

assert.deepEqual(readdirSync(ROOT).sort(), [...LANGUAGES].sort());
const faults: string[] = [];
const points = (text: string) => text.split('\n').filter((line) => /^[•・]/.test(line)).length;
for (const language of LANGUAGES) {
  assert.deepEqual(readdirSync(join(ROOT, language)).sort(), Object.keys(LIMITS).map((name) => `${name}.txt`).sort());
  const read = (name: string, of = language) => readFileSync(join(ROOT, of, `${name}.txt`), 'utf8').replace(/\n$/, '');
  const need = (ok: boolean, fault: string) => { if (!ok) faults.push(`${language}: ${fault}`); };
  const lengths = Object.entries(LIMITS).map(([name, limit]) => {
    const text = read(name);
    const { length } = [...text];
    need(length > 0 && length <= limit, `${name} has ${length} characters of ${limit}`);
    need(text === text.trim() && !/ {2}|[!?.。！]{2}/.test(text), `${name} has space around it, or signs or spaces in a row`);
    for (const [what, wrong] of Object.entries({ "the cube's trademark": TRADEMARK, 'another platform': PLATFORM, 'an emoji': EMOJI, 'a rank, a price or a call to download': PROMOTION })) need(!wrong.test(text), `${name} has ${what}: ${text.match(wrong)?.[0]}`);
    need(language !== 'ja-JP' || !/ソルブ/.test(text), `${name} says ソルブ, not タイム or タイマー`);
    const loud = text.match(/\p{Lu}[\p{Lu}\d]{2,}/gu)?.filter((word) => !NAMES.has(word)) ?? [];
    need(loud.length === 0, `${name} has words in capitals: ${loud.join(', ')}`);
    return `${name} ${length}`;
  });
  need(read('title') === TITLE, `is called ${read('title')}, not ${TITLE}`);
  const short = read('short_description');
  need(!short.includes('\n') && !read('full_description').includes(short), 'the short text has two lines, or stands in the full one');
  // A sentence alone ends without a full stop.
  need(!/[.。]$/.test(short) || (short.match(/[.。](?= |$|\p{L})/gu)?.length ?? 0) > 1, 'the short text is one sentence and ends with a full stop');
  need(points(read('full_description')) === points(read('full_description', 'en-US')), 'has more or fewer points than en-US');
  if (language === 'fr-FR') need(!/ [:;?!»]|« /.test(read('full_description')), 'a plain space where French has a no-break one');
  console.log(`${language.padEnd(7)}${lengths.join('  ')}`);
}
assert.deepEqual(faults, []);
console.log('verify-play-listing: ok');
