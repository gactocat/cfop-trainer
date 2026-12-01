// The share image's words in its language, and when the solve was made as
// that language writes it. Pure; the server draws with them, and
// scripts/share-image-fonts.py keeps the Japanese and Chinese characters
// they can have (cjkText).

import { MESSAGES, type Locale, type MessageKey } from '@/i18n/messages';

const KEYS = [
  'solve.timer.cube', 'solve.timer.hand', 'solve.scramble.section', 'solve.stage.section',
  'solve.time', 'solve.moves', 'solve.stage.recognition', 'solve.stage.execution', 'solve.inspection',
  'solve.stage.cross', 'solve.stage.f2l1', 'solve.stage.f2l2', 'solve.stage.f2l3', 'solve.stage.f2l4',
  'solve.stage.oll', 'solve.stage.pll', 'solve.stage.skip',
] as const satisfies readonly MessageKey[];
export type ShareTextKey = (typeof KEYS)[number];

/** The image's words in `locale`. */
export const shareText = (locale: Locale): Record<ShareTextKey, string> =>
  Object.fromEntries(KEYS.map((key) => [key, MESSAGES[locale][key]])) as Record<ShareTextKey, string>;

// As useT's: the tag each language formats dates with.
const INTL: Record<Locale, string> = { en: 'en-US', ja: 'ja-JP', es: 'es', 'zh-Hans': 'zh-CN' };

/** When it was solved, from the device's clock as sent, as the records write it long (dateStyle medium, timeStyle short). */
export function shareWhen([year, month, day, hour, minute]: readonly number[], locale: Locale): string {
  const at = new Date(Date.UTC(year, month - 1, day, hour, minute));
  return new Intl.DateTimeFormat(INTL[locale], { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(at);
}

/** Every character outside Latin-1 that the Japanese and Chinese images can have. */
export function cjkText(): string {
  const chars = new Set<string>();
  for (const locale of ['ja', 'zh-Hans'] as const) {
    const texts = [...Object.values(shareText(locale))];
    for (let month = 1; month <= 12; month++) {
      for (const hour of [0, 9, 12, 13, 23]) texts.push(shareWhen([2026, month, 28, hour, 5], locale));
    }
    for (const ch of texts.join('')) if (ch.codePointAt(0)! > 0x2000) chars.add(ch);
  }
  return [...chars].sort().join('');
}
