'use client';

import { useMounted } from '@/hooks/useMounted';
import { usePracticeSettings } from '@/hooks/usePracticeSettings';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { aufStartOf, aufStartPatch, type AufStart } from '@/lib/auf-start';
import { Segmented } from './ui';

export const AUF_START_LABEL: Record<AufStart, MessageKey> = {
  'pre-applied': 'practice.auf.preApplied',
  'in-algorithm': 'practice.auf.inAlgorithm',
  random: 'practice.auf.random',
};
const OPTIONS: AufStart[] = ['pre-applied', 'in-algorithm', 'random'];

// How each case is turned before it is shown (see AufStart).
export function AufStartToggle() {
  const { settings, update } = usePracticeSettings();
  const { t } = useT();
  const mounted = useMounted();
  return (
    <Segmented
      label={t('practice.auf.title')}
      value={mounted ? aufStartOf(settings) : null}
      onChange={(option) => update(aufStartPatch(option))}
      options={OPTIONS.map((option) => ({ value: option, label: t(AUF_START_LABEL[option]) }))}
    />
  );
}
