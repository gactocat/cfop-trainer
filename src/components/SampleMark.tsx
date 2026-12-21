'use client';

import { useT } from '@/hooks/useT';
import { MarkChip } from './ui';

/** Beside a page's title while it shows developer mode's sample data (usePastSolves), not the viewer's own records. */
export function SampleMark() {
  const { t } = useT();
  return <span data-ui="SampleMark" className="inline-flex shrink-0"><MarkChip>{t('sampleData.mark')}</MarkChip></span>;
}
