// UI strings. `en` defines the key set; every other locale must provide the
// same keys (enforced by the `Messages` type). Placeholders are `{name}`.
// Plural forms use a `_one` / `_other` suffix pair and are picked by `tn`.
//
// Explanations (tooltips, help text) are complete sentences ending in a
// period: first what the thing is, then what happens when you use it. Use
// the same vocabulary everywhere: case, algorithm (アルゴリズム), starred algorithm
// (スター付きアルゴリズム), setup (セットアップ手順), time (タイム), Random (the
// selected cases at random, from a list's header: ランダム, apart from a
// case's own practice, 練習), start / stop (スタート / ストップ), stages (段階).
// Japanese uses です/ます.
//
// Which words are translated is one rule for every language, with no
// exception for one language:
// - Translated: sentences and setting text, section and panel headers (the
//   top page's groups, a case page's, Scramble, Stages, the Stats panels...,
//   also on the share image), buttons (Random, Try again...) and screen
//   titles (PLL Random, Stats...).
// - English in every language: the names of measured values and the column
//   heads of measurement tables (Time, Moves, Inspection, Recog, Exec, TPS,
//   Best, Mean, Single, Total, Count, Solve, Solves, Recog %...), units in figures
//   (moves · TPS, 4m 11s), result tags and marks (Best, Fast, Slow, Wasted,
//   Stuck, Skip), the solve kinds (Full Solve, Cross Solve..., and the top
//   page's lowercase captions), stage and method names, notation and case
//   names (Cross, F2L1, OLL, PLL, LBL1, M2L1, AUF, ao5, PB, T Perm).
// A string is one or the other as a whole: a measured name is not half
// translated (Mean Time, not 平均 Time), a button is not half English.
// Where a translated header, button or title does not fit, shorten the
// translation in that language; do not fall back to English.
//
// German, Spanish, French, Vietnamese, Thai, Simplified and Traditional
// Chinese (messages.<locale>.ts) follow the same rule. They leave out developer-mode text, which only the developers see: it is
// shown in English.

//
// Everything here is for the server, the build and the scripts: the browser
// fetches the words of one language (words.ts, word-files.ts), so nothing
// that runs there may import a value from this file (eslint.config.mjs).

import type { Locale } from './locales';
import { en, withDevText, type Messages } from './messages.en';
import { de } from './messages.de';
import { es } from './messages.es';
import { fr } from './messages.fr';
import { ja } from './messages.ja';
import { th } from './messages.th';
import { vi } from './messages.vi';
import { zhHans } from './messages.zh-hans';
import { zhHant } from './messages.zh-hant';

export type { Locale } from './locales';
export type { MessageKey, Messages } from './messages.en';

export const MESSAGES: Record<Locale, Messages> = {
  en, ja, de: withDevText(de), es: withDevText(es), 'zh-Hans': withDevText(zhHans), 'zh-Hant': withDevText(zhHant), vi: withDevText(vi), fr: withDevText(fr), th: withDevText(th),
};
