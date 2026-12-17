'use client';

import { useT } from '@/hooks/useT';
import { formatSeconds } from '@/lib/stats';

/**
 * A case card's own figures, Best and ao5, on one line under the case, each
 * as the same label and number. Plain text with no fill: nothing here is pressed.
 * Nothing until there is a time; ao5 once there are five.
 */
export function CaseCardStats({ best, ao5 }: { best: number | null; ao5: number | null }) {
  const { t } = useT();
  if (best === null) return null;
  return (
    <div data-ui="CaseCardStats" className="mt-auto flex flex-wrap justify-center gap-x-3 pt-2 font-mono text-xs tabular-nums">
      <Stat label={t('stats.bestShort')} value={best} />
      {ao5 !== null && <Stat label={t('common.ao5')} value={ao5} />}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <span className="whitespace-nowrap">
      <span className="text-zinc-500 dark:text-zinc-400">{label}</span>{' '}
      <span translate="no" className="font-semibold text-zinc-700 dark:text-zinc-200">{formatSeconds(value)}</span>
    </span>
  );
}
