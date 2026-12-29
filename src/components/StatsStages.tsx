'use client';

import Link from '@/components/LocaleLink';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import { isRouxStage, type StageResult } from '@/lib/solve/cfop-split';
import { inRange, recognitionSeries, stagedSolves, stageRanges, stageStatsOf, type CaseKind, type CaseSummary, type Period, type Solve, type StageRange, type StageStats } from '@/lib/solve/solve-analysis';
import { caseSolvesPath, rangeIn, STATS_FROM_PARAM, statsCasesPath, statsPath } from '@/lib/stats-pages';
import { pageRenamed } from '@/lib/page-motion';
import { formatSolveTime, formatSplit, formatStageTime } from '@/lib/solve/solve-stats';
import { OLL_IDS } from '@/types/oll';
import { PLL_IDS } from '@/types/pll';
import { CaseRows } from './CaseRows';
import { CrossColourMark } from './CubeColourMark';
import { Figure, Figures } from './Figure';
import { ProgressChart, usePeriodOptions, windowed } from './StatsCharts';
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

/**
 * The cross's figures: its row of the table, in the same order, then the
 * cross's own. In a wide card one row of equal columns (1 + 4 + 2); in a
 * narrow one Time by itself, as the lead, then the rest of the table's row,
 * then the cross's own.
 */
function CrossFigures({ cross, fewest }: { cross: NonNullable<StageStats['cross']>; fewest: boolean }) {
  const { t } = useT();
  const { ms, recognitionMs, moves, tps } = cross.means;
  const split = ms === null || recognitionMs === null ? null : formatSplit({ ms, recognitionMs }, '');
  const over = !fewest || cross.overFewest !== null;
  return (
    <div className="@container">
      <div className={`grid gap-part @min-[30rem]:gap-0 ${over ? '@min-[30rem]:grid-cols-[1fr_4fr_2fr]' : '@min-[30rem]:grid-cols-[1fr_4fr_1fr]'}`}>
        <Figures fill>
          <Figure label={t('solve.time')} value={split?.time ?? NONE} />
        </Figures>
        <Figures fill>
          <Figure label={t('solve.moves')} value={moves === null ? NONE : moves.toFixed(1)} />
          <Figure label="TPS" value={formatTps(tps, NONE)} />
          <Figure label={t('solve.stage.recognition')} value={split?.recognition ?? NONE} />
          <Figure label={t('solve.stage.execution')} value={split?.execution ?? NONE} />
        </Figures>
        <Figures fill>
          {over && <Figure label={t('stats.overFewest')} value={fewest ? `+${cross.overFewest!.toFixed(1)}` : <Waiting />} />}
          <Figure label={t('stats.withinEight')} value={cross.withinEight === null ? NONE : pct(cross.withinEight)} />
        </Figures>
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
// then the cross (its colours, its moves against the fewest, how often in
// 8 or fewer), F2L (a pair's moves against the fewest, LBL and M2L), and
// OLL and PLL (skips, cases not met yet), each of the last three with its
// slowest cases (CaseRows), which open the solves they came up in, and the
// way to every case met (StatsCases). Each part only where the kind of solve
// has its stages; the cases and the fewest moves show a loader in their
// place until they are read.
export function StatsStages({ solves, level, className = '', crossChart }: {
  solves: readonly Solve[];
  level: number;
  className?: string;
  /** Under the cross's figures: how its moves and times are spread (the mock-up's, CrossSpread). */
  crossChart?: (cross: NonNullable<StageStats['cross']>) => ReactNode;
}) {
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

  // With its chart the cross is as wide as both columns, its figures beside the chart: in one it would leave the other's foot empty.
  const crossCard = stats.cross && (
    <StageCard ui="StatsStages.cross" title={t('solve.stage.cross')} mark="cross" className={crossChart ? 'min-w-0 lg:col-span-2' : ''}>
      <div className={crossChart ? 'space-y-part lg:grid lg:grid-cols-2 lg:gap-area lg:space-y-0' : 'space-y-part'}>
        <div className="space-y-part">
          <div className="flex flex-wrap gap-x-part gap-y-pair">
            {stats.cross.colours.map(({ colour, share }) => (
              <span key={colour} className="inline-flex items-center gap-pair font-mono text-note tabular-nums text-body">
                <CrossColourMark colour={colour} />{pct(share)}
              </span>
            ))}
          </div>
          <CrossFigures cross={stats.cross} fewest={fewest} />
        </div>
        {crossChart?.(stats.cross)}
      </div>
    </StageCard>
  );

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
          {!crossChart && crossCard}
        </div>
        {crossChart && crossCard}
        {/* The kinds with cases: side by side where each has the room for its rows, else one under the other. */}
        <div className="grid gap-area empty:hidden lg:col-span-2 lg:grid-cols-3">
          {stats.f2l && (
            <StageCard ui="StatsStages.f2l" title="F2L" mark="f2l1">
              <Figures fill>
                <Figure label={t('stats.pairMoves')} value={stats.f2l.pairMoves.toFixed(1)} />
                {(!fewest || stats.f2l.overFewest !== null) && (
                  <Figure label={t('stats.overFewest')} value={fewest ? `+${stats.f2l.overFewest!.toFixed(1)}` : <Waiting />} />
                )}
                {stats.f2l.lbl > 0 && <Figure label={t('solve.stage.lbl')} value={pct(stats.f2l.lbl)} />}
                {stats.f2l.m2l > 0 && <Figure label={t('solve.stage.m2l')} value={pct(stats.f2l.m2l)} />}
              </Figures>
              {cases ? <SlowestCases kind="f2l" cases={stats.f2l.cases} range={range} /> : <CasesWaiting />}
            </StageCard>
          )}
          {stats.oll && (
            <StageCard ui="StatsStages.oll" title="OLL" mark="oll">
              <Figures fill>
                <Figure label={t('solve.stage.skip')} value={pct(stats.oll.skips / stats.oll.met)} />
                {cases ? <Figure label={t('stats.unseen')} value={String(OLL_IDS.length - stats.oll.seen)} /> : <Figure label={t('stats.unseen')} value={<Waiting />} />}
              </Figures>
              {cases ? <SlowestCases kind="oll" cases={stats.oll.cases} range={range} /> : <CasesWaiting />}
            </StageCard>
          )}
          {stats.pll && (
            <StageCard ui="StatsStages.pll" title="PLL" mark="pll">
              <Figures fill>
                <Figure label={t('solve.stage.skip')} value={pct(stats.pll.skips / stats.pll.met)} />
                {cases ? <Figure label={t('stats.unseen')} value={String(PLL_IDS.length - stats.pll.seen)} /> : <Figure label={t('stats.unseen')} value={<Waiting />} />}
              </Figures>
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
