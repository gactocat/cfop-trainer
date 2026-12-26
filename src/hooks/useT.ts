'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { useLocale } from '@/hooks/useLocale';
import type { Locale, MessageKey } from '@/i18n/messages';
import { devText, getDevTextVersion, getServerDevTextVersion, subscribeWords, wordsOf } from '@/i18n/words';
import { getShownScales, getShownScalesServer, subscribeShownScales, type ShownScales } from '@/lib/shown-time';

type Params = Record<string, string | number>;

// Keys that come in `_one` / `_other` pairs, addressed by their stem.
type PluralStem = MessageKey extends infer K
  ? K extends `${infer S}_one`
    ? S
    : never
  : never;

function interpolate(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

export interface Translator {
  locale: Locale;
  // Intl tag for date formatting.
  intl: string;
  t: (key: MessageKey, params?: Params) => string;
  // Plural-aware lookup: `tn('common.solves', 3)` -> "3 solves".
  tn: (stem: PluralStem, count: number, params?: Params) => string;
  /** The scales times are shown at (shown-time.ts); 1 and 1 but in developer mode. */
  scales?: ShownScales;
  /** Goes up as developer mode's text comes, so what is memoized on the translator is made again. */
  version?: number;
}

// Thai dates in the Common Era: the years of competitions and of the privacy policy, not the Buddhist calendar's.
const INTL: Record<Locale, string> = { en: 'en-US', ja: 'ja-JP', de: 'de-DE', es: 'es', 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW', vi: 'vi-VN', fr: 'fr-FR', th: 'th-TH-u-ca-gregory' };

export function makeTranslator(locale: Locale): Translator {
  const { messages } = wordsOf(locale);
  const text = (key: MessageKey) => messages[key] ?? devText(locale, key);
  const t: Translator['t'] = (key, params) => interpolate(text(key), params);
  const tn: Translator['tn'] = (stem, count, params) => {
    const key = `${stem}_${count === 1 ? 'one' : 'other'}` as MessageKey;
    return interpolate(text(key), { count, ...params });
  };
  return { locale, intl: INTL[locale], t, tn };
}

/**
 * The translator for the app's language. It also follows the scale times are
 * shown at (shown-time.ts), so whatever writes a time with it renders again
 * (and memos on `t` recompute) when developer mode changes the scale.
 */
export function useT(): Translator {
  const { locale } = useLocale();
  const scales = useSyncExternalStore(subscribeShownScales, getShownScales, getShownScalesServer);
  // Developer mode's text comes when it is first shown (words.ts).
  const version = useSyncExternalStore(subscribeWords, getDevTextVersion, getServerDevTextVersion);
  return useMemo(() => ({ ...makeTranslator(locale), scales, version }), [locale, scales, version]);
}
