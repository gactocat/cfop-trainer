'use client';

import { useSyncExternalStore } from 'react';
import { useLocale } from '@/hooks/useLocale';
import { useMounted } from '@/hooks/useMounted';
import { useT } from '@/hooks/useT';
import { LOCALES, LOCALE_LABELS } from '@/i18n/locales';
import { subscribeWords, wordsMissing } from '@/i18n/words';
import { track } from '@/lib/analytics';
import { Select } from './ui';

/** The app's language, each named in itself, from a list that stays one row however many there are. */
export function LocaleSelect() {
  // Its words may take a moment, or not come (i18n/words.ts).
  const { locale, wanted, setLocale } = useLocale();
  const failed = useSyncExternalStore(subscribeWords, () => wordsMissing(wanted), () => false);
  const chosen = failed ? locale : wanted;
  const { t } = useT();
  const mounted = useMounted();
  return (
    <Select
      label={t('settings.language.title')}
      value={mounted ? chosen : null}
      onChange={(next) => {
        if (next !== chosen) track('language_changed', { language: next });
        setLocale(next);
      }}
      options={LOCALES.map((value) => ({ value, label: LOCALE_LABELS[value], lang: value }))}
    />
  );
}
