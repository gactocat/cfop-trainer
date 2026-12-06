'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useSolveRecordsView } from '@/hooks/useSolveRecordsView';
import { useSolves } from '@/hooks/useSolves';
import { useT } from '@/hooks/useT';
import type { SolveRecordsOrder } from '@/lib/solve-records-view-store';
import { declineSolveImport, importDeviceSolves, retrySolveSync } from '@/lib/solve-store';
import { solveTps } from '@/lib/solve/cfop-split';
import { modeMoveCount } from '@/lib/solve/mode-record';
import type { SolveEvent, SolveRecord } from '@/lib/solve/solve-record';
import { SOLVE_MODE, type SolveMode } from '@/lib/solve/solve-modes';
import { solveRecordPath } from '@/lib/solve/solve-pages';
import { countedMs, formatRecordTime, formatSolveTime, solveStats } from '@/lib/solve/solve-stats';
import { Figure, Figures } from './Figure';
import { FavoriteButton } from './SolvePenalty';
import { SmartCubeIcon, buttonClass, CARD, ChevronIcon, iconButtonClass, LINK, LoaderArea, Segmented, StarIcon, StopwatchIcon } from './ui';

const PAGE = 50;

/**
 * How the solve was timed, as an icon beside its date: Bluetooth for the
 * smart cube, a stopwatch for the on-screen timer; its name only for screen
 * readers and on hover.
 */
export function TimerBadge({ record }: { record: Pick<SolveRecord, 'timer'> }) {
  const { t } = useT();
  const cube = record.timer === 'cube';
  const name = t(cube ? 'solve.timer.cube' : 'solve.timer.hand');
  return (
    <span data-ui="TimerBadge" role="img" aria-label={name} title={name} className="inline-flex shrink-0 text-zinc-500 dark:text-zinc-400">
      {cube ? <SmartCubeIcon className="size-3.5" /> : <StopwatchIcon className="size-3.5" />}
    </span>
  );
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
 * or not), then when it was recorded with how it was timed beside it.
 */
export function RecordLead({ record }: { record: SolveRecord }) {
  const when = useRecordedAt(record, 'long');
  return (
    <div data-ui="RecordLead" className="flex items-center gap-1.5">
      <FavoriteButton record={record} />
      <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
        <span className="tabular-nums">{when}</span>
        <TimerBadge record={record} />
      </div>
    </div>
  );
}

// One solve in the list: its time (and moves and TPS with a cube),
// when and, beside it, how it was timed (a small star before it for a favourite); the
// whole row opens its page.
export function SolveRow({ record, href }: { record: SolveRecord; href: string }) {
  const { t } = useT();
  const summary = useMovesSummary(record);
  const when = useRecordedAt(record);
  return (
    <li data-ui="SolveRow">
      <Link href={href} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:hover:bg-zinc-800/60">
        <span className="min-w-0 flex-1">
          <span className="block font-mono text-base font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
            {formatRecordTime(record)}
            {record.penalty === 'dnf' && <span className="ml-1.5 text-[11px] font-normal text-zinc-500 dark:text-zinc-400">({formatSolveTime(record.ms)})</span>}
          </span>
          {summary && <span className="block font-mono text-[11px] text-zinc-500 dark:text-zinc-400">{summary}</span>}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
          {record.favorite && (
            <span role="img" aria-label={t('solve.favorite.mark')} title={t('solve.favorite.mark')} className="text-amber-500 dark:text-amber-400">
              <StarIcon filled className="size-3" />
            </span>
          )}
          {when}
          <TimerBadge record={record} />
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

/**
 * The value a list order sorts by, smallest first; null for a solve without
 * it (no moves when hand-timed, nothing counted for a DNF), listed last.
 */
function orderKey(record: SolveRecord, order: SolveRecordsOrder): number | null {
  if (order === 'time') return countedMs(record);
  if (record.penalty === 'dnf') return null;
  const moves = modeMoveCount(record);
  if (moves === undefined) return null;
  if (order === 'moves') return moves;
  const tps = solveTps(moves, record.ms);
  return tps === null ? null : -tps;
}

/**
 * The solves as the list shows them: newest first, fastest first (a +2
 * with its two seconds, DNFs last), fewest moves first or highest TPS first
 * (solves without moves and DNFs last), newest first among equals, all of
 * them or only the favourites.
 */
function listedSolves(solves: readonly SolveRecord[], order: SolveRecordsOrder, favoritesOnly: boolean): SolveRecord[] {
  const kept = favoritesOnly ? solves.filter((record) => record.favorite) : [...solves];
  if (order === 'date') return kept;
  // A stable sort keeps the newest first among equal values.
  const keys = new Map(kept.map((record) => [record, orderKey(record, order)]));
  return kept.sort((a, b) => {
    const [x, y] = [keys.get(a)!, keys.get(b)!];
    if (x === y) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return x - y;
  });
}

// A kind of solve's records, a page under its solve: best single, the
// latest ao5 and ao12 (with the best of each), counting +2 and DNF as the
// WCA does, all of them whatever the list shows, and every solve, newest
// first, fastest first, fewest moves first or highest TPS first (Date /
// Time / Moves / TPS) and all or only the favourites (the
// star beside them), kept for next time on this device; each row opens
// its own page (SolveRecordPage).
export function SolveRecords({ mode, className = '' }: { mode: SolveMode; className?: string }) {
  const event = SOLVE_MODE[mode].event;
  const snapshot = useSolves(mode);
  const { t } = useT();
  const { solves, status } = snapshot;
  const stats = useMemo(() => solveStats(solves.map(countedMs)), [solves]);
  const { order, favoritesOnly, setView } = useSolveRecordsView();
  const listed = useMemo(() => listedSolves(solves, order, favoritesOnly), [solves, order, favoritesOnly]);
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
        <>
          {/* The order and the favourites filter, quiet between the figures and the list. */}
          <div data-ui="SolveRecords.view" className="mt-3 flex items-center justify-between gap-3">
            <Segmented label={t('solve.records.sort')} value={order} onChange={(next) => setView({ order: next })}
              options={[
                { value: 'date', label: t('solve.records.sortDate') },
                { value: 'time', label: t('solve.time') },
                { value: 'moves', label: t('solve.moves') },
                { value: 'tps', label: 'TPS' },
              ]} />
            <button type="button" data-ui="SolveRecords.favorites" aria-pressed={favoritesOnly}
              aria-label={t('solve.records.favoritesOnly')} title={t('solve.records.favoritesOnly')}
              onClick={() => setView({ favoritesOnly: !favoritesOnly })}
              className={iconButtonClass(favoritesOnly ? 'ghostStarred' : 'ghost')}>
              <StarIcon filled={favoritesOnly} />
            </button>
          </div>
          {listed.length === 0 ? (
            // Only favourites, and none yet: where the list would start, saying how to make one.
            <p className="mt-3 border-t border-zinc-100 pt-3 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">{t('solve.records.noFavorites')}</p>
          ) : (
            <ol className="mt-3 divide-y divide-zinc-100 border-t border-zinc-100 dark:divide-zinc-800 dark:border-zinc-800">
              {listed.slice(0, shown).map((record) => (
                <SolveRow key={record.id} record={record} href={solveRecordPath(mode, record.id)} />
              ))}
            </ol>
          )}
        </>
      )}
      {listed.length > shown && (
        <button
          type="button"
          onClick={() => setShown((n) => n + PAGE)}
          className={`${LINK} mt-2 text-xs`}
        >
          {t('solve.records.more', { count: Math.min(PAGE, listed.length - shown) })}
        </button>
      )}
      {status === 'error' && <LoadFailed event={event} />}
    </section>
  );
}
