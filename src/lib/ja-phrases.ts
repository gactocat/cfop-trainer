// Where a Japanese sentence may wrap: between its phrases (文節), for the
// browsers without `word-break: auto-phrase` (Safari, Firefox). A rule on the
// letters stands in for a dictionary, which would weigh far more than the
// text: a phrase ends in hiragana or 、。 and the next one starts with
// anything else (アルゴリズムを | 記憶・練習し、| ソルブの). A boundary between two hiragana is
// missed, which only leaves a longer phrase. Every sentence is checked
// against a dictionary by scripts/verify-ja-phrases.mts.

/**
 * A term in Latin letters or digits stays on one line with the CJK word
 * after it (F2L を, 1 拍, 15 秒): the space between them does not break, so
 * a line never starts with a particle or a counter.
 */
export const keepTerms = (text: string) => text.replace(/([A-Za-z0-9)%]) (?=[぀-ヿ㐀-鿿])/g, '$1\u00a0');

// No lookbehind: older Safari fails on the whole file. The first alternative
// passes over a word's middle (入れ替える, 持ち替え, もう一度), which is no boundary.
const BOUNDARY = /もう(?=一)|[いきしちりみびぎれけめえべ](?=[替直付取始終間方])|([ぁ-ゟ](?=[^ぁ-ゟ、。：」）)\s])|[、。：](?=[^、。：」）)\s]))/g;

/** A Japanese text's phrases, in order; any other text is one, as it is. */
export function jaPhrases(text: string): string[] {
  if (!/[ぁ-ゟ]/.test(text)) return [text];
  // 全 21 ケース: a number stays with the word before it too.
  const kept = keepTerms(text).replace(/([ァ-ヿ㐀-鿿]) (?=\d)/g, '$1\u00a0');
  return kept.replace(BOUNDARY, (all, end?: string) => (end ? `${end}\n` : all)).split('\n');
}
