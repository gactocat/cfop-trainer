'use client';

import Link from '@/components/LocaleLink';
import { useMemo, useState, type ReactNode } from 'react';
import { useSolveRecordsView } from '@/hooks/useSolveRecordsView';
import { usePastSolves } from '@/hooks/usePastSolves';
import { useT } from '@/hooks/useT';
import type { SolveRecordsOrder } from '@/lib/solve-records-view-store';
import { declineSolveImport, importDeviceSolves, retrySolveSync } from '@/lib/solve-store';
import { solveTps } from '@/lib/solve/cfop-split';
import { shownCross } from '@/lib/solve/stage-colours';
import { modeMoveCount, modeRecordStages } from '@/lib/solve/mode-record';
import { recogExec } from '@/lib/solve/recog-exec';
import type { SolveEvent, SolveRecord } from '@/lib/solve/solve-record';
import { hasSolves } from '@/lib/solve/solve-library';
import { SOLVE_MODE, type SolveMode } from '@/lib/solve/solve-modes';
import { solveRecordPath } from '@/lib/solve/solve-pages';
import { fromCaseSolves, fromStats as fromStatsPage, statsPath, type CaseSolvesPage } from '@/lib/stats-pages';
import { useStatsMerged } from '@/hooks/useStatsMerged';
import { setSolveRecordsView } from '@/lib/solve-records-view-store';
import { countedMs, formatInspection, formatSolveTime, solveStats } from '@/lib/solve/solve-stats';
import { CrossColourMark } from './CubeColourMark';
import { Figure, Figures } from './Figure';
import { HeaderPageLink } from './HeaderPageLink';
import { SampleSwitch } from './SampleSwitch';
import { StatsIcon } from './StatsIcon';
import { StatsSampleSwitch } from './StatsSampleSwitch';
import { FavoriteButton } from './SolvePenalty';
import { RecogShare, StageBar } from './SolveStages';
import { buttonClass, CARD, ChevronIcon, GUIDE, iconButtonClass, LoaderArea, NOTICE_TEXT, RECORD_ROW, Segmented, SmartCubeIcon, StarIcon, StopwatchIcon } from './ui';
import { formatTps } from '@/lib/shown-time';
import { selectionHaptic } from '@/lib/haptics';
import { RecordNeighbours, type NeighbourRecord } from './RecordNeighbours';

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
    <span data-ui="TimerBadge" role="img" aria-label={name} title={name} className="inline-flex shrink-0 text-faint">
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
  return t('smartCube.solve.summary', { moves, tps: formatTps(tps) });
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
    // The star's own box is the space before the date, which keeps its one line beside Share on a narrow phone.
    <div data-ui="RecordLead" className="flex items-center">
      <FavoriteButton record={record} />
      <div className="flex items-center gap-pair text-note text-faint">
        <span className="tabular-nums">{when}</span>
        <TimerBadge record={record} />
      </div>
    </div>
  );
}

/**
 * What a records row shows of a cube solve beyond its time: its stages (the
 * bar, of two stages or more), recognition's share (none for a DNF or a solve without recognition,
 * as the stages panel's head), the cross's colour (not for the last layer,
 * whose cross was there before, nor for Roux, which has none) as the solve's figures give it. Nothing of
 * a solve timed by hand.
 */
function useRowStages(record: SolveRecord) {
  return useMemo(() => {
    const stages = modeRecordStages(record);
    return {
      // A lone stage (a cross solve's) would fill the bar with one colour, saying nothing.
      stages: stages && stages.length > 1 ? stages : null,
      recog: stages && record.penalty !== 'dnf' ? recogExec(stages) : null,
      cross: shownCross(record),
    };
  }, [record]);
}

/** A row's figure after moves and TPS: its name muted, its value as the Recog share's. */
function RowFigure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-pair whitespace-nowrap">
      <span className="text-note text-faint">{label}</span>
      {children}
    </span>
  );
}

// One solve in the list, the whole row opening its page. Its time (a +2's
// + after it, as the result puts it after the time; a DNF's own time beside
// it, smaller), when and how
// it was timed (a small star before it for a favourite); under them, moves
// and TPS with a cube, and at the right the inspection (whole seconds) and
// the cross's colour; then with a cube, the stages as a bar across the row
// (StageBar) and recognition's share at its end (RecogShare), its place
// kept when there is none so every bar ends at one place. Only what is
// known is shown, its line left out when nothing of it is: a solve timed by
// hand has two lines, or one without inspection. `part` goes under them: what a
// list is about in each solve (a case's time in it, StatsCases).
export function SolveRow({ record, href, part }: { record: SolveRecord; href: string; part?: ReactNode }) {
  const { t } = useT();
  const time = (ms: number) => formatSolveTime(ms);
  const summary = useMovesSummary(record);
  const when = useRecordedAt(record);
  const { stages, recog, cross } = useRowStages(record);
  const inspection = record.inspectionMs;
  const figures = (inspection !== undefined || cross) && (
    <span className="ml-auto flex shrink-0 items-center gap-item">
      {inspection !== undefined && (
        <RowFigure label={t('solve.inspection')}>
          <span className="font-mono text-note font-semibold tabular-nums text-body">{formatInspection(inspection)}</span>
        </RowFigure>
      )}
      {cross && <RowFigure label={t('solve.stage.cross')}><CrossColourMark colour={cross} /></RowFigure>}
    </span>
  );
  return (
    <li data-ui="SolveRow">
      <Link href={href} className={`${RECORD_ROW} -mx-item py-item`}>
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-part">
            <span className="flex items-baseline font-mono tabular-nums">
              <span className="text-lead font-semibold text-body">{time(countedMs(record))}</span>
              {record.penalty === 'plus2' && <span className="text-lead font-semibold text-body">+</span>}
              {record.penalty === 'dnf' && (
                <span className="ml-pair text-note text-faint">({time(record.ms)})</span>
              )}
            </span>
            <span className="inline-flex shrink-0 items-center gap-pair text-note tabular-nums text-faint">
              {record.favorite && (
                <span role="img" aria-label={t('solve.favorite.mark')} title={t('solve.favorite.mark')} className="text-amber-500 dark:text-amber-400">
                  <StarIcon filled className="size-3" />
                </span>
              )}
              {when}
              <TimerBadge record={record} />
            </span>
          </span>
          {(summary || figures) && (
            // Never cut: where both do not fit on a line, the figures go under the moves and TPS, at the right as ever.
            <span className="mt-pair flex flex-wrap items-center justify-between gap-x-item gap-y-pair">
              {summary ? <span className="whitespace-nowrap font-mono text-note text-faint">{summary}</span> : <span />}
              {figures}
            </span>
          )}
          {stages && (
            <span className="mt-pair flex h-5 items-center gap-part">
              <StageBar stages={stages} of={record.penalty === 'dnf' ? record.ms : 0} className="flex-1" />
              <span className="flex w-[5.25rem] shrink-0 justify-end">{recog && <RecogShare split={recog} ring="size-4" className="" />}</span>
            </span>
          )}
          {part}
        </span>
        <ChevronIcon className="size-4 shrink-0 text-faint" />
      </Link>
    </li>
  );
}

// Shown only when the account's solves could not be loaded, with a retry.
// Where the solves are kept is not said: saving to the account runs in the
// background and retries by itself.
export function LoadFailed({ event, className = 'mt-part' }: { event: SolveEvent; className?: string }) {
  const { t } = useT();
  return (
    <div data-ui="LoadFailed" role="alert" className={className}>
      <p className={`text-read ${NOTICE_TEXT}`}>{t('solve.records.loadFailed')}</p>
      <button type="button" onClick={() => retrySolveSync(event)} className={`${buttonClass('secondary')} mt-item`}>{t('solve.records.reload')}</button>
    </div>
  );
}

export function ImportOffer({ event, count, className = 'mt-part' }: { event: SolveEvent; count: number; className?: string }) {
  const { t } = useT();
  return (
    <div data-ui="ImportOffer" className={`${className} rounded-surface border border-zinc-200 p-surface text-note dark:border-zinc-800`}>
      <p className="text-secondary">{t('solve.records.offer', { count })}</p>
      <div className="mt-item flex flex-wrap gap-item">
        <button type="button" onClick={() => void importDeviceSolves(event)} className={buttonClass('primary')}>
          {t('solve.records.import')}
        </button>
        <button type="button" onClick={() => declineSolveImport(event)} className={buttonClass('secondary')}>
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
export function listedSolves(solves: readonly SolveRecord[], order: SolveRecordsOrder, favoritesOnly: boolean): SolveRecord[] {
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

/**
 * The solves beside `id` in its kind's list (RecordNeighbours), in the list's order
 * and among what it shows (the favourites only, when this solve is one;
 * else every solve), the one under it at the left and the one over it at
 * the right (with the newest first, older and newer), no wrapping round.
 * `from`: the case's solves this one was opened from, which back still leads to;
 * `fromStats`: the order of Stats' card of solves it was opened from, theirs then too.
 */
export function SolveNeighbours({ mode, id, solves, from = null, fromStats = null }: { mode: SolveMode; id: string; solves: readonly SolveRecord[]; from?: CaseSolvesPage | null; fromStats?: SolveRecordsOrder | null }) {
  const view = useSolveRecordsView();
  const order = fromStats ?? view.order;
  const favoritesOnly = fromStats === null && view.favoritesOnly;
  const { intl } = useT();
  const listed = useMemo(() => {
    const shown = listedSolves(solves, order, favoritesOnly);
    return shown.some((r) => r.id === id) ? shown : listedSolves(solves, order, false);
  }, [solves, order, favoritesOnly, id]);
  const i = listed.findIndex((r) => r.id === id);
  if (i < 0) return null;
  const at = (record: SolveRecord | undefined): NeighbourRecord | null => record ? {
    href: fromStats ? fromStatsPage(solveRecordPath(mode, record.id), fromStats) : fromCaseSolves(solveRecordPath(mode, record.id), from),
    time: record.penalty === 'dnf' ? 'DNF' : `${formatSolveTime(countedMs(record))}s${record.penalty === 'plus2' ? '+' : ''}`,
    when: new Intl.DateTimeFormat(intl, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(record.recordedAt)),
  } : null;
  return <RecordNeighbours older={at(listed[i + 1])} newer={at(listed[i - 1])} />;
}

/** Best single, the latest ao5 and ao12 and the best of each, counting +2 and DNF as the WCA does, of every solve whatever the list shows. */
function RecordsFigures({ solves }: { solves: readonly SolveRecord[] }) {
  const { t } = useT();
  const stats = useMemo(() => solveStats(solves.map(countedMs)), [solves]);
  const average = (ms: number | null) => formatSolveTime(ms, { average: true });
  return (
    <>
      <Figures>
        <Figure label={t('solve.records.best')} value={formatSolveTime(stats.best)} />
        <Figure label="ao5" value={average(stats.ao5)} />
        <Figure label="ao12" value={average(stats.ao12)} />
      </Figures>
      {(stats.bestAo5 !== null || stats.bestAo12 !== null) && (
        <p className="mt-item text-center text-note text-faint">
          {t('solve.records.bestAverages', { ao5: average(stats.bestAo5), ao12: average(stats.bestAo12) })}
        </p>
      )}
    </>
  );
}

/** How many of Full Solve's rows were shown, so a step back to the list finds its place again. */
let rowsShown = PAGE;

/** Stats' button to every Full Solve: the list opens in `order`, with every solve, from its top. */
export function openFromStats(order: SolveRecordsOrder) {
  rowsShown = PAGE;
  setSolveRecordsView({ order, favoritesOnly: false });
}

// A kind of solve's records, a page under its solve: its figures
// (RecordsFigures; Full Solve's are on Stats, whose card of solves leads
// here) and every solve, newest
// first, fastest first, fewest moves first or highest TPS first (Date /
// Time / Moves / TPS) and all or only the favourites (the
// star beside them), kept for next time on this device; each row opens
// its own page (SolveRecordPage).
export function SolveRecords({ mode, className = '' }: { mode: SolveMode; className?: string }) {
  const event = SOLVE_MODE[mode].event;
  const snapshot = usePastSolves(mode);
  const { t } = useT();
  const { solves, status } = snapshot;
  const merged = useStatsMerged() && mode === 'cfop';
  const { order, favoritesOnly, setView } = useSolveRecordsView();
  const listed = useMemo(() => listedSolves(solves, order, favoritesOnly), [solves, order, favoritesOnly]);
  const [shown, setShown] = useState(() => (merged ? rowsShown : PAGE));
  const showMore = () => {
    if (merged) rowsShown = shown + PAGE;
    setShown(shown + PAGE);
  };
  return (
    <section data-ui="SolveRecords" aria-labelledby="solve-records" className={`${CARD} p-surface ${className}`}>
      {/* Full Solve's stats, behind a link at the right of the header, once there is a solve (the other kinds have none). */}
      <HeaderPageLink label={t('stats.title')} icon={<StatsIcon />} href={statsPath('records')} show={mode === 'cfop' && !merged && hasSolves(snapshot)}
        lead={mode === 'cfop' && <SampleSwitch />} action={mode === 'cfop' && <StatsSampleSwitch />} />
      {/* For screen readers: the header keeps the solve's title (CFOP). */}
      <h2 id="solve-records" className="sr-only">{t('solve.records.title')}</h2>
      {!merged && <RecordsFigures solves={solves} />}
      {snapshot.offer > 0 && <ImportOffer event={event} count={snapshot.offer} />}
      {status === 'loading' ? (
        <LoaderArea page className="mt-area" loader="size-6 text-[#43bd89]" delayed />
      ) : solves.length === 0 ? (
        <p className={`${merged ? 'py-item' : 'mt-area'} ${GUIDE}`}>{t('solve.records.empty')}</p>
      ) : (
        <>
          {/* The order and the favourites filter, quiet between the figures and the list. */}
          <div data-ui="SolveRecords.view" className={`${merged && snapshot.offer === 0 ? '' : 'mt-part'} flex items-center justify-between gap-part`}>
            <Segmented label={t('solve.records.sort')} value={order} onChange={(next) => setView({ order: next })}
              // Less at the options' sides on the narrowest phones, where German's four would take a second line.
              className="max-[359px]:[&_button]:px-pair"
              options={[
                { value: 'date', label: t('solve.records.sortDate') },
                { value: 'time', label: t('solve.time') },
                { value: 'moves', label: t('solve.moves') },
                { value: 'tps', label: 'TPS' },
              ]} />
            <button type="button" data-ui="SolveRecords.favorites" aria-pressed={favoritesOnly}
              aria-label={t('solve.records.favoritesOnly')} title={t('solve.records.favoritesOnly')}
              onClick={() => { selectionHaptic(); setView({ favoritesOnly: !favoritesOnly }); }}
              className={iconButtonClass(favoritesOnly ? 'starred' : 'plain')}>
              <StarIcon filled={favoritesOnly} />
            </button>
          </div>
          {listed.length === 0 ? (
            // Only favourites, and none yet: where the list would start, saying how to make one.
            <p className={`mt-part border-t border-zinc-100 pt-part dark:border-zinc-800 ${GUIDE}`}>{t('solve.records.noFavorites')}</p>
          ) : (
            <ol className="mt-part divide-y divide-zinc-100 border-t border-zinc-100 dark:divide-zinc-800 dark:border-zinc-800">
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
          onClick={showMore}
          className={`${buttonClass('secondary')} mt-item`}
        >
          {t('solve.records.more', { count: Math.min(PAGE, listed.length - shown) })}
        </button>
      )}
      {status === 'error' && <LoadFailed event={event} />}
    </section>
  );
}
