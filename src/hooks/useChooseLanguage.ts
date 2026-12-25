'use client';

import { useCallback } from 'react';
import { useLocale } from '@/hooks/useLocale';
import type { Locale } from '@/i18n/messages';
import { track } from '@/lib/analytics';

/** Chooses the app's language, the same from the settings and from a page's language links: kept as the setting, and LocaleUrl moves a public page to its URL. */
export function useChooseLanguage(): (next: Locale) => void {
  const { locale, setLocale } = useLocale();
  return useCallback((next) => {
    if (next !== locale) track('language_changed', { language: next });
    setLocale(next);
  }, [locale, setLocale]);
}
