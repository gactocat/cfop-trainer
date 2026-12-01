'use client';

import { useLocale } from '@/hooks/useLocale';
import { useMounted } from '@/hooks/useMounted';
import { useT } from '@/hooks/useT';
import { LOCALES, LOCALE_LABELS } from '@/i18n/messages';
import { Select } from './ui';

/** The app's language, each named in itself, from a list that stays one row however many there are. */
export function LocaleSelect() {
  const { locale, setLocale } = useLocale();
  const { t } = useT();
  const mounted = useMounted();
  return (
    <Select
      label={t('settings.language.title')}
      value={mounted ? locale : null}
      onChange={setLocale}
      options={LOCALES.map((value) => ({ value, label: LOCALE_LABELS[value], lang: value }))}
    />
  );
}
