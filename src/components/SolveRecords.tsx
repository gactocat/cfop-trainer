'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useSolves } from '@/hooks/useSolves';
import { useT } from '@/hooks/useT';
import { declineSolveImport, importDeviceSolves, retrySolveSync } from '@/lib/solve-store';
import { solveTps } from '@/lib/solve/cfop-split';
import { modeMoveCount } from '@/lib/solve/mode-record';
import type { SolveEvent, SolveRecord } from '@/lib/solve/solve-record';
import { SOLVE_MODE, type SolveMode } from '@/lib/solve/solve-modes';
import { solveRecordPath } from '@/lib/solve/solve-pages';
import { countedMs, formatRecordTime, formatSolveTime, solveStats } from '@/lib/solve/solve-stats';
import { Figure, Figures } from './Figure';
import { FavoriteButton } from './SolvePenalty';
import { buttonClass, CARD, ChevronIcon, CubeIcon, LINK, LoaderArea, Note, StarIcon, StopwatchIcon } from './ui';

const PAGE = 50;

/** How the solve was timed, as a note: by the smart cube, or with the on-screen timer. */
export function TimerBadge({ record }: { record: SolveRecord }) {
  const { t } = useT();
  return record.timer === 'cube'
    ? <Note icon={<CubeIcon className="size-3.5" />}>{t('solve.timer.cube')}</Note>
    : <Note icon={<StopwatchIcon className="size-3.5" />}>{t('solve.timer.hand')}</Note>;
}

/** Moves and TPS of a cube solve, e.g. "54 moves · 4.38 TPS"; null for a hand-timed one. */
export function useMovesSummary(record: SolveRecord): string | null {
  const { t } = useT();
  const moves = useMemo(() => modeMoveCount(record), [record]);
  if (moves === undefined) return null;
  const tps = solveTps(moves, record.ms);
  return t('smartCube.solve.summary', { moves, tps: tps === null ? '-' : tps.toFixed(2) });
}

/** When a solve was recorded, short: month, day and time. */
export function useRecordedAt(record: SolveRecord, style: 'short' | 'long' = 'short'): string {
  const { intl } = useT();
  const options: Intl.DateTimeFormatOptions = style === 'short'
    ? { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { dateStyle: 'medium', timeStyle: 'short' };
  return new Intl.DateTimeFormat(intl, options).format(new Date(record.recordedAt));
}

/**
 * The top left of a solve's result and of its page: the star (a favourite
 * or not), then when it was recorded over how it was timed. The star is as
 * tall as the two lines, so the row is the same height either way.
 */
export function RecordLead({ record }: { record: SolveRecord }) {
  const when = useRecordedAt(record, 'long');
  return (
    <div data-ui="RecordLead" className="flex items-center gap-1.5">
      <FavoriteButton record={record} />
      <div className="flex flex-col items-start gap-1 text-xs text-zinc-500 dark:text-zinc-400">
        <span className="tabular-nums">{when}</span>
        <TimerBadge record={record} />
      </div>
    </div>
  );
}

// One solve in the list: its number, time (and moves and TPS with a cube),
// how it was timed and when (a small star before it for a favourite); the
// whole row opens its page.
function SolveRow({ number, record, href }: { number: number; record: SolveRecord; href: string }) {
  const { t } = useT();
  const summary = useMovesSummary(record);
  const when = useRecordedAt(record);
  return (
    <li data-ui="SolveRow">
      <Link href={href} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:hover:bg-zinc-800/60">
        <span className="w-8 shrink-0 text-right font-mono text-xs tabular-nums text-zinc-400 dark:text-zinc-500">{number}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-mono text-base font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
            {formatRecordTime(record)}
            {record.penalty === 'dnf' && <span className="ml-1.5 text-[11px] font-normal text-zinc-500 dark:text-zinc-400">({formatSolveTime(record.ms)})</span>}
          </span>
          {summary && <span className="block font-mono text-[11px] text-zinc-500 dark:text-zinc-400">{summary}</span>}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <TimerBadge record={record} />
          <span className="inline-flex items-center gap-1 text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
            {record.favorite && (
              <span role="img" aria-label={t('solve.favorite.mark')} title={t('solve.favorite.mark')} className="text-amber-500 dark:text-amber-400">
                <StarIcon filled className="size-3" />
              </span>
            )}
            {when}
          </span>
        </span>
        <ChevronIcon className="size-4 text-zinc-400 dark:text-zinc-500" />
      </Link>
    </li>
  );
}

// Shown only when the account's solves could not be loaded, with a retry.
// Where the solves are kept is not said: saving to the account runs in the
// background and retries by itself.
function LoadFailed({ event }: { event: SolveEvent }) {
  const { t } = useT();
  return (
    <p data-ui="LoadFailed" role="alert" className="mt-3 text-[11px] text-amber-800 dark:text-amber-200">
      {t('solve.records.loadFailed')}{' '}
      <button type="button" onClick={() => retrySolveSync(event)} className={LINK}>{t('solve.records.reload')}</button>
    </p>
  );
}

function ImportOffer({ event, count }: { event: SolveEvent; count: number }) {
  const { t } = useT();
  return (
    <div data-ui="ImportOffer" className="mt-3 rounded-xl border border-zinc-200 p-3 text-xs dark:border-zinc-800">
      <p className="text-zinc-700 dark:text-zinc-200">{t('solve.records.offer', { count })}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={() => void importDeviceSolves(event)} className={buttonClass('primary', 'sm')}>
          {t('solve.records.import')}
        </button>
        <button type="button" onClick={() => declineSolveImport(event)} className={buttonClass('secondary', 'sm')}>
          {t('solve.records.skipImport')}
        </button>
      </div>
    </div>
  );
}

// A kind of solve's records, a page under its solve: best single, the
// latest ao5 and ao12 (with the best of each), counting +2 and DNF as the
// WCA does, and every solve, newest first, each opening its own page
// (SolveRecordPage).
export function SolveRecords({ mode, className = '' }: { mode: SolveMode; className?: string }) {
  const event = SOLVE_MODE[mode].event;
  const snapshot = useSolves(mode);
  const { t } = useT();
  const { solves, status } = snapshot;
  const stats = useMemo(() => solveStats(solves.map(countedMs)), [solves]);
  const [shown, setShown] = useState(PAGE);
  const average = (ms: number | null) => formatSolveTime(ms, { average: true });
  return (
    <section data-ui="SolveRecords" aria-labelledby="solve-records" className={`${CARD} p-4 ${className}`}>
      {/* For screen readers: the header keeps the solve's title (CFOP). */}
      <h2 id="solve-records" className="sr-only">{t('solve.records.title')}</h2>
      <Figures>
        <Figure label={t('solve.records.best')} value={formatSolveTime(stats.best)} />
        <Figure label="ao5" value={average(stats.ao5)} />
        <Figure label="ao12" value={average(stats.ao12)} />
      </Figures>
      {(stats.bestAo5 !== null || stats.bestAo12 !== null) && (
        <p className="mt-2 text-center text-[11px] text-zinc-500 dark:text-zinc-400">
          {t('solve.records.bestAverages', { ao5: average(stats.bestAo5), ao12: average(stats.bestAo12) })}
        </p>
      )}
      {snapshot.offer > 0 && <ImportOffer event={event} count={snapshot.offer} />}
      {status === 'loading' ? (
        <LoaderArea page className="mt-4" loader="size-6 text-[#43bd89]" delayed />
      ) : solves.length === 0 ? (
        <p className="mt-4 text-xs text-zinc-500 dark:text-zinc-400">{t('solve.records.empty')}</p>
      ) : (
        <ol className="mt-3 divide-y divide-zinc-100 border-t border-zinc-100 dark:divide-zinc-800 dark:border-zinc-800">
          {solves.slice(0, shown).map((record, i) => (
            <SolveRow key={record.id} number={solves.length - i} record={record} href={solveRecordPath(mode, record.id)} />
          ))}
        </ol>
      )}
      {solves.length > shown && (
        <button
          type="button"
          onClick={() => setShown((n) => n + PAGE)}
          className={`${LINK} mt-2 text-xs`}
        >
          {t('solve.records.more', { count: Math.min(PAGE, solves.length - shown) })}
        </button>
      )}
      {status === 'error' && <LoadFailed event={event} />}
    </section>
  );
}
