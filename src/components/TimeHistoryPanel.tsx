'use client';

import { useMemo } from 'react';
import { useAufDisplay } from '@/hooks/usePracticeSettings';
import { useT } from '@/hooks/useT';
import type { CaseAlgorithm } from '@/lib/algorithm-presets';
import { prefixAuf } from '@/lib/f2l-auf';
import { averageOfN, bestSeconds, formatSeconds } from '@/lib/stats';
import type { Practice } from '@/types/practice';
import { Figure, Figures } from './Figure';
import { RecordsIcon } from './SolveRecordsButton';
import { CloseIcon, iconButtonClass, Panel } from './ui';

function formatRecordedAt(iso: string, intl: string): string {
  try {
    return new Date(iso).toLocaleString(intl, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

/**
 * A case's times, every algorithm's together, the page under the case's:
 * its figures (best, ao5, how many) and the times, newest first, each with
 * when it was recorded and a way to delete it. Each time names its
 * algorithm when more than one algorithm has times. The times come from
 * the algorithms' practice.
 */
export function TimeHistoryPanel<R extends CaseAlgorithm>({ practice, ready, records, onRemove }: {
  practice: Practice;
  ready: boolean;
  records: R[];
  onRemove: (id: string, timeId: string) => void;
}) {
  const { t, intl } = useT();
  const { aufDisplay } = useAufDisplay(practice);
  const times = useMemo(() => records
    .flatMap((record) => record.times.map((time) => ({ ...time, record })))
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)), [records]);
  const named = records.filter((r) => r.times.length > 0).length > 1;

  return (
    <div data-ui="TimeHistoryPanel" className="mx-auto w-full max-w-3xl">
      <Panel title={t('detail.times')} icon={<RecordsIcon />}>
        {ready && (times.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">{t('detail.noTimes')}</p>
        ) : (
          <div className="mx-auto max-w-xl space-y-3">
            <Figures>
              <Figure label={t('solve.records.best')} value={formatSeconds(bestSeconds(times))} />
              <Figure label="ao5" value={formatSeconds(averageOfN(times, 5))} />
              <Figure label={t('detail.solves')} value={times.length} />
            </Figures>
            <ol data-ui="TimeHistoryPanel.times" className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {times.map((time, i) => (
                <li key={time.id} className="flex items-center gap-3 py-0.5">
                  <span className="w-6 shrink-0 text-right font-mono text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500">{times.length - i}</span>
                  <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">{time.seconds.toFixed(3)}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                    {named && (aufDisplay === 'cube' ? time.record.algorithm : prefixAuf(time.record.auf, time.record.algorithm))}
                  </span>
                  <span className="shrink-0 text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">{formatRecordedAt(time.recordedAt, intl)}</span>
                  <button type="button" onClick={() => onRemove(time.record.id, time.id)} aria-label={t('times.deleteEntry')} title={t('times.deleteEntry')}
                    className={iconButtonClass('ghost', false, 'sm')}>
                    <CloseIcon />
                  </button>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </Panel>
    </div>
  );
}
