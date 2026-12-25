'use client';

import { useSyncExternalStore } from 'react';
import type { Locale } from '@/i18n/messages';
import { useLocale } from '@/hooks/useLocale';
import { getLinkLocaleSnapshot, getServerLinkLocaleSnapshot, subscribe } from '@/lib/locale-store';

/** The language the app's links and moves lead to: the one shown, but the one they led to before without a connection (locale-store.ts). */
export function useLinkLocale(): Locale {
  const { locale } = useLocale();
  return useSyncExternalStore(subscribe, getLinkLocaleSnapshot, getServerLinkLocaleSnapshot) ?? locale;
}
