// The share image's words in its language. Pure; the server draws with
// them, and scripts/share-image-fonts.py keeps the Japanese and Chinese
// characters they can have (cjkText). Its Thai font has the whole script.

import { MESSAGES, type Locale, type MessageKey } from '@/i18n/messages';
import { thaiMarks } from './thai-marks';

const KEYS = [
  'solve.scramble.section', 'solve.stage.section',
  'solve.time', 'solve.moves', 'solve.stage.recognition', 'solve.stage.execution', 'solve.inspection',
  'solve.stage.cross', 'solve.stage.f2l1', 'solve.stage.f2l2', 'solve.stage.f2l3', 'solve.stage.f2l4',
  'solve.stage.lbl1', 'solve.stage.lbl2', 'solve.stage.m2l1', 'solve.stage.m2l2', 'solve.stage.lbl', 'solve.stage.m2l',
  'solve.stage.oll', 'solve.stage.pll', 'solve.stage.fb', 'solve.stage.sb', 'solve.stage.cmll', 'solve.stage.lse', 'solve.stage.skip',
  'practice.result.algorithm', 'trainer.cube.recognition',
] as const satisfies readonly MessageKey[];
export type ShareTextKey = (typeof KEYS)[number];

/** The image's words in `locale`. */
export const shareText = (locale: Locale): Record<ShareTextKey, string> =>
  Object.fromEntries(KEYS.map((key) => [key, locale === 'th' ? thaiMarks(MESSAGES.th[key]) : MESSAGES[locale][key]])) as Record<ShareTextKey, string>;

/** Every character outside Latin-1 that the Japanese and Chinese images can have. */
export function cjkText(): string {
  const chars = new Set<string>();
  for (const locale of ['ja', 'zh-Hans', 'zh-Hant'] as const) {
    for (const ch of Object.values(shareText(locale)).join('')) if (ch.codePointAt(0)! > 0x2000) chars.add(ch);
  }
  return [...chars].sort().join('');
}
