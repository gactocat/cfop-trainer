'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { useLocale } from '@/hooks/useLocale';
import { MESSAGES, type Locale, type MessageKey } from '@/i18n/messages';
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
}

const INTL: Record<Locale, string> = { en: 'en-US', ja: 'ja-JP', es: 'es', 'zh-Hans': 'zh-CN', vi: 'vi-VN', fr: 'fr-FR' };

export function makeTranslator(locale: Locale): Translator {
  const messages = MESSAGES[locale];
  const t: Translator['t'] = (key, params) => interpolate(messages[key], params);
  const tn: Translator['tn'] = (stem, count, params) => {
    const key = `${stem}_${count === 1 ? 'one' : 'other'}` as MessageKey;
    return interpolate(messages[key], { count, ...params });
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
  return useMemo(() => ({ ...makeTranslator(locale), scales }), [locale, scales]);
}
