'use client';

import Link from '@/components/LocaleLink';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import { isRouxStage, type StageResult } from '@/lib/solve/cfop-split';
import { inRange, recognitionSeries, stagedSolves, stageRanges, stageStatsOf, type CaseKind, type CaseSummary, type Period, type Solve, type StageMeans, type StageRange, type StageStats } from '@/lib/solve/solve-analysis';
import { caseSolvesPath, rangeIn, STATS_FROM_PARAM, statsCasesPath, statsPath } from '@/lib/stats-pages';
import { pageRenamed } from '@/lib/page-motion';
import { formatSolveTime, formatSplit, formatStageTime } from '@/lib/solve/solve-stats';
import { OLL_IDS } from '@/types/oll';
import { PLL_IDS } from '@/types/pll';
import { CaseRows } from './CaseRows';
import { CrossColourMark } from './CubeColourMark';
import { Figure, Figures } from './Figure';
import { CrossChart, ProgressChart, usePeriodOptions, windowed } from './StatsCharts';
import { RecogShare, StageBar, StageMark, STAGE_LABEL, STAGES_TABLE, useStagesFit } from './SolveStages';
import { buttonClass, CARD, Icon, Loader, Panel, Segmented } from './ui';
import { formatTps } from '@/lib/shown-time';

const { BOX, TABLE, ROW, HEAD, NAME, NAME_ROOM, TIME, NUM, LAST, MUTED, MOVES, NOTATION } = STAGES_TABLE;
const STAGES_ICON = <Icon><path d="M4 7h16M4 12h11M4 17h6" /></Icon>;

/** A share in whole percent; one above none but under half a percent is "<1%", not 0 %. */
const pct = (share: number) => (share > 0 && share < 0.005 ? '<1%' : `${Math.round(share * 100)}%`);

/** A loader in a figure's place while it is worked out (the fewest moves), as tall as the value. */
const Waiting = () => <Loader className="my-pair size-4 text-[#43bd89]" />;

/** A part of the stages (the cross, F2L, OLL...) as a card, its stage's colour before its name. */
function StageCard({ title, mark, children, ui, className = '' }: { title: ReactNode; mark: Parameters<typeof StageMark>[0]['stage']; children: ReactNode; ui: string; className?: string }) {
  return (
    <section data-ui={ui} className={`${CARD} p-surface ${className}`}>
      <h3 lang="en" className="mb-part flex items-center gap-pair text-read font-semibold text-body">
        <StageMark stage={mark} />
        {title}
      </h3>
      <div className="space-y-part">{children}</div>
    </section>
  );
}

/** How many of a kind's cases are listed here; the rest are on a page of their own. */
const LISTED = 5;

/** The slowest cases met of a kind, and the way to every one of them. */
function SlowestCases({ kind, cases, range }: { kind: CaseKind; cases: readonly CaseSummary[]; range: StageRange }) {
  const { t } = useT();
  if (cases.length === 0) return null;
  return (
    <div data-ui="StatsStages.cases">
      <CaseRows kind={kind} cases={cases.slice(0, LISTED)} slowest={cases[0].ms} label={t('stats.slowest')} hrefOf={(id) => caseSolvesPath({ kind, id, range, fromCases: false })} />
      {cases.length > LISTED && (
        <Link data-ui="StatsStages.allCases" href={statsCasesPath(kind, range)} className={`${buttonClass('secondary', 'row')} mt-item w-full`}>
          {t('stats.cases.all', { count: cases.length })}
        </Link>
      )}
    </div>
  );
}

/** A mean with no stage to take it of (every one a skip), as the solve's table shows a TPS without one. */
const NONE = '-';
const stageTime = (ms: number | null) => (ms === null ? NONE : formatStageTime(ms));

/**
 * The stages' means as the stages table lays them out: time, moves, TPS,
 * recognition, execution, of the stages that were no skip (nor an XCross or
 * a ZBLL, whose share is under the stage's as a skip's is); the share
 * beside the name (skips in, so the shares make the whole), the best and
 * skips under.
 */
function MeansTable({ stats }: { stats: StageStats }) {
  const { t } = useT();
  const fit = useStagesFit(stats);
  return (
    <div ref={fit} className={BOX}>
      <div data-ui="StatsStages.table" role="table" aria-label={t('solve.stage.section')} className={TABLE}>
        <div role="row" className={`${ROW} -mx-item border-b border-zinc-200 px-item pb-pair dark:border-zinc-800`}>
          <span role="columnheader" className="col-span-2"><span className="sr-only">{t('solve.stage.title')}</span></span>
          <span role="columnheader" className={`${HEAD} text-body`}>{t('solve.time')}</span>
          <span role="columnheader" className={`${HEAD} ${MUTED} ${MOVES}`}>{t('solve.moves')}</span>
          <span role="columnheader" className={`${HEAD} ${MUTED}`}>TPS</span>
          <span role="columnheader" className={`${HEAD} ${MUTED}`}>{t('solve.stage.recognition')}</span>
          <span role="columnheader" className={`${HEAD} ${MUTED} ${LAST}`}>{t('solve.stage.execution')}</span>
        </div>
        <div role="rowgroup" className={`${ROW} divide-y divide-zinc-200 dark:divide-zinc-800`}>
          {stats.stages.map((s) => {
            const notes = [
              s.bestMs !== null && `${t('solve.records.best')} ${formatStageTime(s.bestMs)}`,
              s.apart > 0 && `${s.stage === 'cross' ? 'XCross' : 'ZBLL'} ${pct(s.apart / s.count)}`,
              s.skips > 0 && `${t('solve.stage.skip')} ${pct(s.skips / s.count)}`,
            ].filter(Boolean).join(' · ');
            return (
              <div key={s.stage} role="row" className={`${ROW} relative -mx-item min-h-10 px-item py-pair text-body`}>
                <StageMark stage={s.stage} tall className="absolute inset-y-1.5 left-0" />
                <span role="rowheader" className={`col-span-2 grid grid-cols-subgrid items-center ${NAME}`}>
                  <span className={NAME_ROOM}>{t(STAGE_LABEL[s.stage])}</span>
                  {/* Its share of the mean solve. */}
                  <span className={`${NUM} text-left`}>{stats.totalMs > 0 ? pct(s.share / s.wholeMs) : ''}</span>
                </span>
                <span role="cell" className={TIME}>{stageTime(s.ms)}</span>
                <span role="cell" className={`${NUM} ${MOVES}`}>{s.moves === null ? NONE : s.moves.toFixed(1)}</span>
                <span role="cell" className={NUM}>{formatTps(s.tps, NONE)}</span>
                <span role="cell" className={NUM}>{stageTime(s.recognitionMs)}</span>
                <span role="cell" className={`${NUM} ${LAST}`}>{stageTime(s.executionMs)}</span>
                {notes && <span role="cell" aria-colspan={6} className={NOTATION}>{notes}</span>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** A stage's mean times as its card writes them: to the thousandth, Recog and Exec adding up to Time. */
const splitOf = ({ ms, recognitionMs }: StageMeans) => (ms === null || recognitionMs === null ? null : formatSplit({ ms, recognitionMs }, ''));

/** The length of the longest time written of `cards`: of Recog and Exec, or with Time. */
const longest = (cards: readonly StageMeans[], withTime: boolean) => Math.max(0, ...cards.flatMap((means) => {
  const split = splitOf(means);
  return split ? [split.recognition, split.execution, ...(withTime ? [split.time] : [])].map((text) => text.length) : [];
}));

/** Moves, TPS, Recog and Exec two by two where four in a row have no room for a time of 10 s ("12.345"), or of a minute. */
const pairedUnder = (length: number) => (length <= 5 ? ''
  : length <= 6 ? '@max-[17rem]:grid-flow-row @max-[17rem]:grid-cols-2 @max-[17rem]:gap-y-part'
  : '@max-[22rem]:grid-flow-row @max-[22rem]:grid-cols-2 @max-[22rem]:gap-y-part');

/** Every figure in one row of equal columns, by how many the card has of its own: from the width that holds a time under a minute, or a longer one. */
const ONE_ROW = {
  under: { 1: '@min-[30rem]:gap-0 @min-[30rem]:grid-cols-[1fr_4fr_1fr]', 2: '@min-[30rem]:gap-0 @min-[30rem]:grid-cols-[1fr_4fr_2fr]' },
  over: { 1: '@min-[39rem]:gap-0 @min-[39rem]:grid-cols-[1fr_4fr_1fr]', 2: '@min-[39rem]:gap-0 @min-[39rem]:grid-cols-[1fr_4fr_2fr]' },
};

/**
 * A stage's figures on its card: its means in the table's order, then the
 * card's `own` (one, or more). In a wide card one row of equal columns
 * (1 + 4 + 2; not with more than two of its own); in a narrow one Time by
 * itself, as the lead, then the rest of the means, then its own. `beside`:
 * the means of the cards next to it, so all of them take the same rows.
 */
function StageFigures({ means, own, beside = [means] }: { means: StageMeans; own: ReactNode[]; beside?: readonly StageMeans[] }) {
  const { t } = useT();
  const split = splitOf(means);
  const oneRow = own.length === 1 || own.length === 2 ? ONE_ROW[longest(beside, true) <= 6 ? 'under' : 'over'][own.length] : '';
  return (
    <div className="@container">
      <div className={`grid gap-part ${oneRow}`}>
        <Figures fill>
          <Figure label={t('solve.time')} value={split?.time ?? NONE} />
        </Figures>
        <Figures fill className={pairedUnder(longest(beside, false))}>
          <Figure label={t('solve.moves')} value={means.moves === null ? NONE : means.moves.toFixed(1)} />
          <Figure label="TPS" value={formatTps(means.tps, NONE)} />
          <Figure label={t('solve.stage.recognition')} value={split?.recognition ?? NONE} />
          <Figure label={t('solve.stage.execution')} value={split?.execution ?? NONE} />
        </Figures>
        <Figures fill>{own}</Figures>
      </div>
    </div>
  );
}

/** Recognition's share period by period: is the look-ahead getting better. */
function RecogTrend({ solves }: { solves: readonly Solve[] }) {
  const { t } = useT();
  const periods = usePeriodOptions();
  const [period, setPeriod] = useState<Period>('week');
  const [today] = useState(() => new Date());
  const points = useMemo(() => windowed(recognitionSeries(solves, period), period, today), [solves, period, today]);
  if (points.length === 0) return null;
  return (
    <section data-ui="StatsStages.recog" className={`${CARD} p-surface`}>
      <div className="mb-part flex flex-wrap items-center justify-between gap-item">
        <h3 lang="en" className="text-read font-semibold text-body">{t('stats.recogShare')}</h3>
        <Segmented label={t('stats.period')} value={period} onChange={setPeriod} options={periods} />
      </div>
      <ProgressChart key={period} points={points} better="low" period={period} label={t('stats.recogShare')} format={(v) => `${Math.round(v)}%`} axis={(v) => `${Math.round(v)}%`} />
    </section>
  );
}

// The stages of the solves a smart cube timed (DNFs left out), all of them
// or the latest 100 or 12: the mean solve stage by stage (a bar, and the
// stages table's figures as means, with each stage's share, best and
// skips), recognition's share and how it went over time, the inspection,
// then the cross, F2L (the four pairs together), OLL and PLL, each with its
// means and then its own: the cross's colours, its moves against the fewest
// and how often in 8 or fewer, and each one by its moves and time
// (CrossChart), a pair's moves against the fewest, LBL and
// M2L, skips and cases not met yet; each of the last three with its
// slowest cases (CaseRows), which open the solves they came up in, and the
// way to every case met (StatsCases). Each part only where the kind of solve
// has its stages; the cases and the fewest moves show a loader in their
// place until they are read.
export function StatsStages({ solves, level, className = '' }: { solves: readonly Solve[]; level: number; className?: string }) {
  const { t } = useT();
  const query = useSearchParams();
  const asked = rangeIn(query);
  const staged = useMemo(() => stagedSolves(solves), [solves]);
  const { range, solves: timed } = useMemo(() => inRange(staged, asked), [staged, asked]);
  // The range is the query's, so a step back, a load and the cases' pages have it: the history entry is replaced in place (as ReportsHome's tab).
  const setRange = (next: StageRange) => {
    if (next === range) return;
    const to = statsPath(query.get(STATS_FROM_PARAM) === 'records' ? 'records' : undefined, next);
    pageRenamed(new URL(to, location.href).href);
    window.history.replaceState(null, '', to);
  };
  const stats = useMemo(() => stageStatsOf(timed), [timed]);
  if (!stats) return null;
  const cases = level >= 1;
  const fewest = level >= 2;
  // A bar for each method's mean solve: CFOP's (with the layers), then Roux's.
  const bars = [false, true].map((roux) => stats.stages.filter((s) => isRouxStage(s.stage) === roux).map((s): StageResult => ({ stage: s.stage, ms: s.share, recognitionMs: 0, executionMs: 0, moves: 0, tps: null, skipped: false, notation: '' }))).filter((bar) => bar.length > 0);
  const ranges = stageRanges(staged.length).map((value) => (value === 'all' ? { value, label: t('stats.all') } : { value, label: t('stats.lastN', { count: value }) }));
  const figures = [
    <Figure key="solves" label={t('stats.solves')} value={String(stats.solves)} />,
    stats.stages.length > 1 && <Figure key="mean" label={t('stats.meanTime')} value={formatSolveTime(stats.totalMs, { average: true })} />,
    stats.inspectionMs !== null && <Figure key="inspection" label={t('solve.inspection')} value={`${formatSolveTime(stats.inspectionMs, { average: true, asIs: true })}s`} />,
  ].filter(Boolean);
  /** Moves over the fewest: its loader while they are looked for, none where no fewest is known. */
  const over = (mean: number | null) => (!fewest || mean !== null) && <Figure key="over" label={t('stats.overFewest')} value={fewest ? `+${mean!.toFixed(1)}` : <Waiting />} />;
  const beside = [stats.f2l, stats.oll, stats.pll].flatMap((kind) => (kind ? [kind.means] : []));

  return (
    <Panel title={t('solve.stage.section')} info="stats.stages" icon={STAGES_ICON} className={`min-w-0 ${className}`} wrapAction
      action={ranges.length > 1 && <Segmented label={t('stats.range')} value={range} onChange={setRange} options={ranges} />}>
      <div data-ui="StatsStages" className="grid gap-area lg:grid-cols-2">
        <div className="min-w-0 space-y-area">
          <Figures fill>{figures}</Figures>
          {stats.stages.length > 1 && (
            <div className="flex h-5 items-center gap-part">
              <div className="flex min-w-0 flex-1 flex-col gap-pair">
                {bars.map((bar) => <StageBar key={bar[0].stage} stages={bar} className="!h-2" />)}
              </div>
              {stats.recognitionPct !== null && (
                <span className="flex w-[5.25rem] shrink-0 justify-end">
                  <RecogShare split={{ recognitionMs: 0, executionMs: 0, recognitionPct: stats.recognitionPct }} ring="size-4" className="" />
                </span>
              )}
            </div>
          )}
          {stats.stages.length > 1 && <MeansTable stats={stats} />}
        </div>
        <div className="min-w-0 space-y-area empty:hidden">
          {stats.recognitionPct !== null && <RecogTrend solves={timed} />}
        </div>
        {/* As wide as both columns: in one it would leave the other's foot empty. On a wide screen its figures are as wide
            as F2L's under it, in the same rows, and its chart as OLL and PLL together. */}
        {stats.cross && (
          <StageCard ui="StatsStages.cross" title={t('solve.stage.cross')} mark="cross" className="min-w-0 lg:col-span-2">
            <div className="space-y-part lg:grid lg:grid-cols-[calc((100%-2*var(--spacing-area)-4*var(--spacing-surface))/3)_minmax(0,1fr)] lg:gap-group lg:space-y-0">
              <div className="space-y-part">
                <div className="flex flex-wrap gap-x-part gap-y-pair">
                  {stats.cross.colours.map(({ colour, share }) => (
                    <span key={colour} className="inline-flex items-center gap-pair font-mono text-note tabular-nums text-body">
                      <CrossColourMark colour={colour} />{pct(share)}
                    </span>
                  ))}
                </div>
                <StageFigures means={stats.cross.means} own={[
                  over(stats.cross.overFewest),
                  <Figure key="eight" label={t('stats.withinEight')} value={stats.cross.withinEight === null ? NONE : pct(stats.cross.withinEight)} />,
                ].filter(Boolean)} />
              </div>
              <div className="border-t border-zinc-200 pt-part lg:border-t-0 lg:pt-0 dark:border-zinc-800">
                <CrossChart made={stats.cross.made} means={stats.cross.means} />
              </div>
            </div>
          </StageCard>
        )}
        {/* The kinds with cases: side by side where each has the room for its rows, else one under the other. */}
        <div className="grid gap-area empty:hidden lg:col-span-2 lg:grid-cols-3">
          {stats.f2l && (
            <StageCard ui="StatsStages.f2l" title="F2L" mark="f2l1">
              <StageFigures means={stats.f2l.means} beside={beside} own={[
                <Figure key="pair" label={t('stats.pairMoves')} value={stats.f2l.pairMoves?.toFixed(1) ?? NONE} />,
                over(stats.f2l.overFewest),
                stats.f2l.lbl > 0 && <Figure key="lbl" label={t('solve.stage.lbl')} value={pct(stats.f2l.lbl)} />,
                stats.f2l.m2l > 0 && <Figure key="m2l" label={t('solve.stage.m2l')} value={pct(stats.f2l.m2l)} />,
              ].filter(Boolean)} />
              {cases ? <SlowestCases kind="f2l" cases={stats.f2l.cases} range={range} /> : <CasesWaiting />}
            </StageCard>
          )}
          {stats.oll && (
            <StageCard ui="StatsStages.oll" title="OLL" mark="oll">
              <StageFigures means={stats.oll.means} beside={beside} own={[
                <Figure key="skip" label={t('solve.stage.skip')} value={pct(stats.oll.skips / stats.oll.met)} />,
                <Figure key="unseen" label={t('stats.unseen')} value={cases ? String(OLL_IDS.length - stats.oll.seen) : <Waiting />} />,
              ]} />
              {cases ? <SlowestCases kind="oll" cases={stats.oll.cases} range={range} /> : <CasesWaiting />}
            </StageCard>
          )}
          {stats.pll && (
            <StageCard ui="StatsStages.pll" title="PLL" mark="pll">
              <StageFigures means={stats.pll.means} beside={beside} own={[
                <Figure key="skip" label={t('solve.stage.skip')} value={pct(stats.pll.skips / stats.pll.met)} />,
                <Figure key="unseen" label={t('stats.unseen')} value={cases ? String(PLL_IDS.length - stats.pll.seen) : <Waiting />} />,
              ]} />
              {cases ? <SlowestCases kind="pll" cases={stats.pll.cases} range={range} /> : <CasesWaiting />}
            </StageCard>
          )}
        </div>
      </div>
    </Panel>
  );
}

/** The cases' place while they are read: about as tall as five rows. */
const CasesWaiting = () => <div className="flex h-[22rem] items-center justify-center"><Loader className="size-5 text-[#43bd89]" /></div>;
