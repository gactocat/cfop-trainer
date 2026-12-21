'use client';

import { useSyncExternalStore } from 'react';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import {
  getSampleDataServerSnapshot, getSampleDataSnapshot, SAMPLE_DATA, setSampleData, subscribeSampleData, type SampleData,
} from '@/lib/dev-mode/dev-mode-settings';

const LABEL: Record<SampleData, MessageKey> = {
  none: 'sampleData.none',
  'no-cube': 'sampleData.noCube',
};

/** Developer mode's sample data as a choice: the one chosen and all of them, named. The admin console and the screens' SampleSwitch share it. */
export function useSampleChoice() {
  const { t } = useT();
  const sample = useSyncExternalStore(subscribeSampleData, getSampleDataSnapshot, getSampleDataServerSnapshot);
  return { sample, setSample: setSampleData, options: SAMPLE_DATA.map((value) => ({ value, label: t(LABEL[value]) })) };
}
