// Run with Node 24, against a running app (npm run build && npm start):
// node --import ./scripts/register-src-alias.mjs scripts/verify-ja-phrases.mts [base URL, default http://localhost:3000]
//
// Japanese sentences wrap between phrases without the browser's own
// auto-phrase (lib/ja-phrases.ts, components/Phrases.tsx). First, without the
// app: in every sentence shown that way, the marks change no word, never fall
// inside one (Node's dictionary, Intl.Segmenter) and leave no phrase too long
// for a phone's line; other languages have none. Then in WebKit, on the top
// page and a case's: every line starts where a phrase does, nothing is wider
// than the page, no last line is a letter or two, and the copied text is the sentence.
import assert from 'node:assert/strict';
import { webkit } from 'playwright';
import { caseCaption } from '@/i18n/case-captions';
import { LOCALES, MESSAGES, type Locale } from '@/i18n/messages';
import { jaPhrases } from '@/lib/ja-phrases';
import { F2L_IDS } from '@/types/f2l';
import { OLL_IDS } from '@/types/oll';
import { PLL_IDS } from '@/types/pll';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
/** The messages rendered with Phrases: PageIntro, the guide bands' text. */
const SHOWN = /^(?:landing\.intro$|list\.intro\.|drillGuide\.|smartCube\.mac\.(?:guide\.pick|step\.|scan\.|auto\.|app\.))/;
const LONGEST = 17;
const plain = (text: string) => text.replace(/\u00a0/g, ' ');

function sentences(locale: Locale): string[] {
  const messages = Object.entries(MESSAGES[locale]).filter(([key]) => SHOWN.test(key)).flatMap(([, text]) => text.split('\n'));
  const captions = ([['pll', PLL_IDS], ['oll', OLL_IDS], ['f2l', F2L_IDS]] as const).flatMap(([practice, ids]) => ids.map((id) => caseCaption(practice, id, locale)!));
  return [...new Set([...messages, ...captions])];
}

const words = new Intl.Segmenter('ja', { granularity: 'word' });
const problems: string[] = [];
for (const text of sentences('ja')) {
  const phrases = jaPhrases(text);
  if (plain(phrases.join('')) !== plain(text)) problems.push(`changed: ${phrases.join('|')}`);
  const starts = new Set([...words.segment(plain(text))].map(({ index }) => index));
  let at = 0;
  for (const phrase of phrases) {
    if (!starts.has(at)) problems.push(`inside a word: ${text.slice(0, at)}|${text.slice(at)}`);
    if (phrase.split(' ').some((part) => part.length > LONGEST)) problems.push(`too long: ${phrase}`);
    at += phrase.length;
  }
}
for (const locale of LOCALES) if (locale !== 'ja') for (const text of sentences(locale)) if (jaPhrases(text)[0] !== text) problems.push(`${locale}: ${text}`);
assert.deepEqual(problems, []);
console.log(`ok: ${sentences('ja').length} sentences are marked between words`);

/** Each sentence's lines, read from where its letters are drawn. */
function drawnLines(): { lines: string[]; copied: string }[] {
  return [...document.querySelectorAll('.phrases')].filter((element) => element.getClientRects().length > 0).map((element) => {
    const lines: string[] = [];
    const range = document.createRange();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let top = -Infinity;
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      for (let i = 0; i < node.data.length; i++) {
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const box = [...range.getClientRects()].at(-1);
        if (!box?.width) continue;
        if (box.top > top + 8) { lines.push(''); top = box.top; }
        lines[lines.length - 1] += node.data[i];
      }
    }
    const selection = getSelection()!;
    selection.selectAllChildren(element);
    return { lines, copied: selection.toString() };
  });
}

const browser = await webkit.launch();
try {
  const page = await browser.newPage({ locale: 'ja-JP', viewport: { width: 382, height: 618 } });
  const errors: string[] = [];
  // React's own (a hydration that differs), not WebKit's word on a prefetch cut short by the next page.
  page.on('pageerror', (error) => { if (/React|hydrat/i.test(error.message)) errors.push(error.message); });
  for (const [path, texts] of [
    ['/ja', MESSAGES.ja['landing.intro'].split('\n')],
    ['/ja/f2l/F2L-35', [caseCaption('f2l', 'F2L-35', 'ja')!]],
  ] as const) {
    await page.goto(`${BASE}${path}`, { waitUntil: 'load' });
    for (const width of [320, 382, 669]) {
      await page.setViewportSize({ width, height: 618 });
      const drawn = await page.evaluate(drawnLines);
      assert.equal(drawn.length, texts.length, `${path}: its sentences are drawn`);
      drawn.forEach(({ lines, copied }, i) => {
        const where = `${path} at ${width}: ${lines.join(' / ')}`;
        assert.equal(plain(copied), plain(texts[i]), `${where}: copied as it is`);
        const starts = new Set<number>();
        let at = 0;
        for (const phrase of jaPhrases(texts[i])) {
          for (const { index } of phrase.matchAll(/(?:^| )/g)) starts.add(at + index);
          at += phrase.length;
        }
        at = 0;
        for (const line of lines) {
          // A space the line ended at has no width of its own.
          if (plain(texts[i])[at] === ' ' && !/^\s/.test(line)) at += 1;
          assert.ok(starts.has(at) || starts.has(at - 1), `${where}: a line starts inside a phrase (${line})`);
          at += line.length;
        }
        assert.ok(lines.length === 1 || lines.at(-1)!.length > 2, `${where}: a last line of a letter or two`);
      });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} at ${width}: wider than the page`);
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
console.log('ok: WebKit wraps them between phrases');
