'use client';

import { useT } from '@/hooks/useT';
import { averageOfN, bestSeconds, formatSeconds } from '@/lib/stats';
import type { TimeRecord } from '@/types/pll';
import { Figure, Figures } from './Figure';
import { CloseIcon, iconButtonClass } from './ui';

function formatRecordedAt(iso: string, intl: string): string {
  try {
    return new Date(iso).toLocaleString(intl, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

/**
 * An algorithm's times, opened under its row on the case page: its figures
 * (best, ao5, how many) and the times, newest first, each with when it was
 * recorded and a way to delete it. The times come from its practice.
 */
export function TimeHistoryPanel({ times, onRemove }: {
  times: TimeRecord[];
  onRemove: (timeId: string) => void;
}) {
  const { t, intl } = useT();
  return (
    <div data-ui="TimeHistoryPanel" className="mt-2 mb-1 border-t border-zinc-100 pt-3 sm:ml-9 dark:border-zinc-800">
      <div className="mx-auto max-w-md space-y-2">
        <Figures>
          <Figure size="sm" label={t('solve.records.best')} value={formatSeconds(bestSeconds(times))} />
          <Figure size="sm" label="ao5" value={formatSeconds(averageOfN(times, 5))} />
          <Figure size="sm" label={t('detail.solves')} value={times.length} />
        </Figures>
        <ol className="max-h-48 overflow-auto divide-y divide-zinc-100 dark:divide-zinc-800">
          {times.map((record, i) => (
            <li key={record.id} className="flex items-center gap-3 py-0.5">
              <span className="w-6 shrink-0 text-right font-mono text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500">{times.length - i}</span>
              <span className="flex-1 font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">{record.seconds.toFixed(3)}</span>
              <span className="text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">{formatRecordedAt(record.recordedAt, intl)}</span>
              <button type="button" onClick={() => onRemove(record.id)} aria-label={t('times.deleteEntry')} title={t('times.deleteEntry')}
                className={iconButtonClass('ghost', false, 'sm')}>
                <CloseIcon />
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
