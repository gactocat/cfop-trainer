'use client';

import Link from '@/components/LocaleLink';
import { useMemo } from 'react';
import { useCaseAttempts, type CaseAttempt } from '@/hooks/useCaseAttempts';
import { useAufDisplay } from '@/hooks/usePracticeSettings';
import { useT } from '@/hooks/useT';
import type { CaseAlgorithm } from '@/lib/algorithm-presets';
import { prefixAuf } from '@/lib/f2l-auf';
import { caseTimePath } from '@/lib/practice-pages';
import { cubeFigures } from '@/lib/practice-solve';
import { averageOfN, bestSeconds, formatSeconds } from '@/lib/stats';
import type { Practice } from '@/types/practice';
import { Figure, Figures } from './Figure';
import { TimerBadge } from './SolveRecords';
import { RecordsIcon } from './SolveRecordsButton';
import { ChevronIcon, LoaderArea, Panel } from './ui';
import { formatTps } from '@/lib/shown-time';

function formatRecordedAt(iso: string, intl: string): string {
  try {
    return new Date(iso).toLocaleString(intl, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

/**
 * A case's times, every algorithm's together, the page under the case's:
 * its figures (best, ao5, how many) and the times, newest first, as a
 * solve's records lists its solves: the time (with moves and TPS when a
 * smart cube timed it), how it was timed and when, and the algorithm when
 * more than one algorithm has times. Each row opens the time's own page
 * (CaseTimePage), where it can be deleted. The times come from the
 * algorithms' practice.
 */
export function TimeHistoryPanel<R extends CaseAlgorithm>({ practice, caseId, ready, records }: {
  practice: Practice;
  caseId: string;
  ready: boolean;
  records: R[];
}) {
  const { t } = useT();
  const attempts = useCaseAttempts(practice, caseId, ready, records);
  const named = records.filter((r) => r.times.length > 0).length > 1;
  const times = attempts?.map((a) => a.time) ?? [];

  return (
    <div data-ui="TimeHistoryPanel" className="mx-auto w-full max-w-3xl">
      <Panel title={t('detail.times')} icon={<RecordsIcon />}>
        {attempts === null ? (
          <LoaderArea page loader="size-6 text-[#43bd89]" delayed />
        ) : attempts.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">{t('detail.noTimes')}</p>
        ) : (
          <div className="mx-auto max-w-xl space-y-3">
            <Figures>
              <Figure label={t('solve.records.best')} value={formatSeconds(bestSeconds(times))} />
              <Figure label="ao5" value={formatSeconds(averageOfN(times, 5))} />
              <Figure label={t('detail.solves')} value={times.length} />
            </Figures>
            <ol data-ui="TimeHistoryPanel.times" className="divide-y divide-zinc-100 border-t border-zinc-100 dark:divide-zinc-800 dark:border-zinc-800">
              {attempts.map((attempt) => (
                <TimeRow key={attempt.time.id} attempt={attempt} named={named}
                  href={caseTimePath(practice, caseId, attempt.time.id)} practice={practice} />
              ))}
            </ol>
          </div>
        )}
      </Panel>
    </div>
  );
}

// One time, as a solve's row (SolveRow): the time, with moves and TPS when
// a smart cube timed it, and the algorithm when the case has times of more
// than one; how it was timed over when; the whole row opens its page.
function TimeRow({ attempt, named, href, practice }: { attempt: CaseAttempt; named: boolean; href: string; practice: Practice }) {
  const { t, intl } = useT();
  const { aufDisplay } = useAufDisplay(practice);
  const { time, record, cube } = attempt;
  const summary = useMemo(() => {
    if (!cube) return null;
    const { moveCount, tps } = cubeFigures(cube);
    return t('smartCube.solve.summary', { moves: moveCount, tps: formatTps(tps) });
  }, [cube, t]);
  const algorithm = named ? (aufDisplay === 'cube' ? record.algorithm : prefixAuf(record.auf, record.algorithm)) : null;
  return (
    <li data-ui="TimeRow">
      <Link href={href} className="press-shrink -mx-2 flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:hover:bg-zinc-800/60">
        <span className="min-w-0 flex-1">
          <span className="block font-mono text-base font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">{formatSeconds(time.seconds)}</span>
          {summary && <span className="block font-mono text-[11px] text-zinc-500 dark:text-zinc-400">{summary}</span>}
          {algorithm && <span className="block truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">{algorithm}</span>}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
          {formatRecordedAt(time.recordedAt, intl)}
          <TimerBadge record={{ timer: cube ? 'cube' : 'hand' }} />
        </span>
        <ChevronIcon className="size-4 text-zinc-400 dark:text-zinc-500" />
      </Link>
    </li>
  );
}
