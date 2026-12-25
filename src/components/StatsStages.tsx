'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import { isRouxStage, type StageResult } from '@/lib/solve/cfop-split';
import { recognitionSeries, stageStatsOf, type CaseSummary, type Period, type Solve, type StageStats } from '@/lib/solve/solve-analysis';
import { stageCaseHref, stageCaseName, type PagedCase } from '@/lib/solve/stage-case';
import { formatSolveTime, formatStageTime } from '@/lib/solve/solve-stats';
import { OLL_IDS } from '@/types/oll';
import { PLL_IDS } from '@/types/pll';
import type { F2LId } from '@/types/f2l';
import type { OLLId } from '@/types/oll';
import type { PllId } from '@/types/pll';
import { CrossColourMark } from './CubeColourMark';
import { Figure, Figures, FIGURE_LABEL } from './Figure';
import { ProgressChart, usePeriodOptions, windowed } from './StatsCharts';
import { RecogShare, StageBar, StageMark, STAGE_LABEL, STAGES_TABLE, useStagesFit } from './SolveStages';
import { CARD, Icon, LinkChip, Loader, Panel, Segmented } from './ui';
import { formatTps } from '@/lib/shown-time';

const { BOX, TABLE, ROW, HEAD, NAME, NAME_ROOM, TIME, NUM, LAST, MUTED, MOVES, NOTATION } = STAGES_TABLE;
const STAGES_ICON = <Icon><path d="M4 7h16M4 12h11M4 17h6" /></Icon>;

type Range = 'all' | '100' | '12';
/** A share in whole percent; one above none but under half a percent is "<1%", not 0 %. */
const pct = (share: number) => (share > 0 && share < 0.005 ? '<1%' : `${Math.round(share * 100)}%`);

/** A loader in a figure's place while it is worked out (the fewest moves), as tall as the value. */
const Waiting = () => <Loader className="my-0.5 size-4 text-[#43bd89]" />;

/** A part of the stages (the cross, F2L, OLL...) as a card, its stage's colour before its name. */
function StageCard({ title, mark, children, ui }: { title: ReactNode; mark?: Parameters<typeof StageMark>[0]['stage']; children: ReactNode; ui: string }) {
  return (
    <section data-ui={ui} className={`${CARD} p-3`}>
      <h3 lang="en" className="mb-2.5 flex items-center gap-1.5 text-sm font-semibold text-zinc-700 dark:text-zinc-200">
        {mark && <StageMark stage={mark} />}
        {title}
      </h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/** The slowest cases met, slowest first: the case (to its page), how often, its mean time and recognition. */
function CaseList({ cases, caseOf, limit = 5 }: { cases: readonly CaseSummary[]; caseOf: (id: string) => PagedCase; limit?: number }) {
  const { t } = useT();
  const shown = cases.slice(0, limit);
  if (shown.length === 0) return null;
  const head = `${FIGURE_LABEL} px-0 text-right`;
  return (
    <div data-ui="StatsStages.cases" role="table" aria-label={t('stats.slowest')} className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-x-3">
      <div role="row" className="col-span-full grid grid-cols-subgrid">
        <span role="columnheader" className={`${FIGURE_LABEL} px-0 text-left`}>{t('stats.slowest')}</span>
        <span role="columnheader" className={head}>{t('stats.count')}</span>
        <span role="columnheader" className={head}>{t('solve.time')}</span>
        <span role="columnheader" className={head}>{t('solve.stage.recognition')}</span>
      </div>
      {shown.map((c) => {
        const met = caseOf(c.id);
        return (
          <div key={c.id} role="row" className="col-span-full grid grid-cols-subgrid items-center py-1">
            <span role="rowheader" className="min-w-0"><LinkChip href={stageCaseHref(met)}>{stageCaseName(met)}</LinkChip></span>
            <span role="cell" className={`${NUM} text-right`}>{c.count}</span>
            <span role="cell" className={`${CELL_TIME} text-right`}>{caseTime(c.ms)}</span>
            <span role="cell" className={`${NUM} text-right`}>{caseTime(c.recognitionMs)}</span>
          </div>
        );
      })}
    </div>
  );
}
/** A case's mean time to the thousandth, with its unit as the stages table's times have theirs. */
const caseTime = (ms: number) => `${formatSolveTime(ms, { average: true })}s`;
const CELL_TIME = 'font-mono tabular-nums text-[13px] font-semibold text-zinc-800 dark:text-zinc-100';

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
        <div role="row" className={`${ROW} -mx-2 border-b border-zinc-200 px-2 pb-1 dark:border-zinc-800`}>
          <span role="columnheader" className="col-span-2"><span className="sr-only">{t('solve.stage.title')}</span></span>
          <span role="columnheader" className={`${HEAD} text-zinc-800 dark:text-zinc-100`}>{t('solve.time')}</span>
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
              <div key={s.stage} role="row" className={`${ROW} relative -mx-2 min-h-10 px-2 py-1.5 text-zinc-800 dark:text-zinc-100`}>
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

/** Recognition's share period by period: is the look-ahead getting better. */
function RecogTrend({ solves }: { solves: readonly Solve[] }) {
  const { t } = useT();
  const periods = usePeriodOptions();
  const [period, setPeriod] = useState<Period>('week');
  const [today] = useState(() => new Date());
  const points = useMemo(() => windowed(recognitionSeries(solves, period), period, today), [solves, period, today]);
  if (points.length === 0) return null;
  return (
    <section data-ui="StatsStages.recog" className={`${CARD} p-3`}>
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <h3 lang="en" className="text-sm font-semibold text-zinc-700 dark:text-zinc-200">{t('stats.recogShare')}</h3>
        <Segmented label={t('stats.period')} value={period} onChange={setPeriod} options={periods} />
      </div>
      <ProgressChart key={period} points={points} better="low" period={period} label={t('stats.recogShare')} format={(v) => `${Math.round(v)}%`} axis={(v) => `${Math.round(v)}%`} />
    </section>
  );
}

const f2lCase = (id: string) => ({ stage: 'f2l4', id: id as F2LId }) as const;
const ollCase = (id: string) => ({ stage: 'oll', id: id as OLLId }) as const;
const pllCase = (id: string) => ({ stage: 'pll', id: id as PllId }) as const;

// The stages of the solves a smart cube timed (DNFs left out), all of them
// or the latest 100 or 12: the mean solve stage by stage (a bar, and the
// stages table's figures as means, with each stage's share, best and
// skips), recognition's share and how it went over time, the inspection,
// then the cross (its colours, its moves against the fewest, how often in
// 8 or fewer), F2L (a pair's moves against the fewest, LBL and M2L, the
// slowest cases), OLL and PLL (skips, cases not met yet, the slowest
// cases) and the last layer as a whole. Each part only where the kind of
// solve has its stages; the cases and the fewest moves show a loader in
// their place until they are read.
export function StatsStages({ solves, level, className = '' }: { solves: readonly Solve[]; level: number; className?: string }) {
  const { t } = useT();
  const [range, setRange] = useState<Range>('all');
  const timed = useMemo(() => {
    const cube = solves.filter((s) => s.facts?.stages && s.record.penalty !== 'dnf');
    return range === 'all' ? cube : cube.slice(0, Number(range));
  }, [solves, range]);
  const stats = useMemo(() => stageStatsOf(timed), [timed]);
  if (!stats) return null;
  const cases = level >= 1;
  const fewest = level >= 2;
  // A bar for each method's mean solve: CFOP's (with the layers), then Roux's.
  const bars = [false, true].map((roux) => stats.stages.filter((s) => isRouxStage(s.stage) === roux).map((s): StageResult => ({ stage: s.stage, ms: s.share, recognitionMs: 0, executionMs: 0, moves: 0, tps: null, skipped: false, notation: '' }))).filter((bar) => bar.length > 0);
  const oll = stats.stages.find((s) => s.stage === 'oll');
  const pll = stats.stages.find((s) => s.stage === 'pll');
  const total = solves.filter((s) => s.facts?.stages && s.record.penalty !== 'dnf').length;
  const ranges = [
    { value: 'all' as const, label: t('stats.all') },
    ...(['100', '12'] as const).filter((n) => total > Number(n)).map((n) => ({ value: n, label: n, name: t('stats.lastN', { count: n }) })),
  ];
  const figures = [
    <Figure key="solves" size="sm" label={t('stats.solves')} value={String(stats.solves)} />,
    stats.stages.length > 1 && <Figure key="mean" size="sm" label={t('stats.meanTime')} value={formatSolveTime(stats.totalMs, { average: true })} />,
    stats.inspectionMs !== null && <Figure key="inspection" size="sm" label={t('solve.inspection')} value={`${formatSolveTime(stats.inspectionMs, { average: true, asIs: true })}s`} />,
  ].filter(Boolean);

  return (
    <Panel title={t('solve.stage.section')} info="stats.stages" icon={STAGES_ICON} className={`min-w-0 ${className}`}
      action={ranges.length > 1 && <Segmented label={t('stats.range')} value={range} onChange={setRange} options={ranges} />}>
      <div data-ui="StatsStages" className="grid gap-4 lg:grid-cols-2 lg:gap-5">
        <div className="min-w-0 space-y-4">
          <Figures fill>{figures}</Figures>
          {stats.stages.length > 1 && (
            <div className="flex h-5 items-center gap-3">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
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
          {stats.recognitionPct !== null && <RecogTrend solves={timed} />}
        </div>
        {/* The cards in two columns where there is room, each down its column (they differ in height). */}
        <div className="min-w-0 gap-4 sm:columns-2 lg:columns-1 xl:columns-2 [&>*]:mb-4 [&>*]:break-inside-avoid">
          {stats.cross && (
            <StageCard ui="StatsStages.cross" title={t('solve.stage.cross')} mark="cross">
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {stats.cross.colours.map(({ colour, share }) => (
                  <span key={colour} className="inline-flex items-center gap-1.5 font-mono text-xs tabular-nums text-zinc-700 dark:text-zinc-200">
                    <CrossColourMark colour={colour} />{pct(share)}
                  </span>
                ))}
              </div>
              <Figures fill>
                <Figure size="sm" label={t('solve.moves')} value={stats.cross.moves === null ? NONE : stats.cross.moves.toFixed(1)} />
                {(!fewest || stats.cross.overFewest !== null) && (
                  <Figure size="sm" label={t('stats.overFewest')} value={fewest ? `+${stats.cross.overFewest!.toFixed(1)}` : <Waiting />} />
                )}
                <Figure size="sm" label={t('stats.withinEight')} value={stats.cross.withinEight === null ? NONE : pct(stats.cross.withinEight)} />
              </Figures>
            </StageCard>
          )}
          {stats.f2l && (
            <StageCard ui="StatsStages.f2l" title="F2L" mark="f2l1">
              <Figures fill>
                <Figure size="sm" label={t('stats.pairMoves')} value={stats.f2l.pairMoves.toFixed(1)} />
                {(!fewest || stats.f2l.overFewest !== null) && (
                  <Figure size="sm" label={t('stats.overFewest')} value={fewest ? `+${stats.f2l.overFewest!.toFixed(1)}` : <Waiting />} />
                )}
                {stats.f2l.lbl > 0 && <Figure size="sm" label={t('solve.stage.lbl')} value={pct(stats.f2l.lbl)} />}
                {stats.f2l.m2l > 0 && <Figure size="sm" label={t('solve.stage.m2l')} value={pct(stats.f2l.m2l)} />}
              </Figures>
              {cases ? <CaseList cases={stats.f2l.cases} caseOf={f2lCase} /> : <CasesWaiting />}
            </StageCard>
          )}
          {oll && pll && (
            <StageCard ui="StatsStages.ll" title="LL">
              <Figures fill>
                <Figure size="sm" label={t('solve.time')} value={formatSolveTime(oll.share + pll.share, { average: true })} />
                <Figure size="sm" label={t('stats.share')} value={oll.wholeMs > 0 ? pct((oll.share + pll.share) / oll.wholeMs) : ''} />
              </Figures>
            </StageCard>
          )}
          {stats.oll && (
            <StageCard ui="StatsStages.oll" title="OLL" mark="oll">
              <Figures fill>
                <Figure size="sm" label={t('solve.stage.skip')} value={pct(stats.oll.skips / stats.oll.met)} />
                {cases ? <Figure size="sm" label={t('stats.unseen')} value={String(OLL_IDS.length - stats.oll.seen)} /> : <Figure size="sm" label={t('stats.unseen')} value={<Waiting />} />}
              </Figures>
              {cases ? <CaseList cases={stats.oll.cases} caseOf={ollCase} /> : <CasesWaiting />}
            </StageCard>
          )}
          {stats.pll && (
            <StageCard ui="StatsStages.pll" title="PLL" mark="pll">
              <Figures fill>
                <Figure size="sm" label={t('solve.stage.skip')} value={pct(stats.pll.skips / stats.pll.met)} />
                {cases ? <Figure size="sm" label={t('stats.unseen')} value={String(PLL_IDS.length - stats.pll.seen)} /> : <Figure size="sm" label={t('stats.unseen')} value={<Waiting />} />}
              </Figures>
              {cases ? <CaseList cases={stats.pll.cases} caseOf={pllCase} /> : <CasesWaiting />}
            </StageCard>
          )}
        </div>
      </div>
    </Panel>
  );
}

/** The cases' place while they are read: as tall as five rows. */
const CasesWaiting = () => <div className="flex h-[11.5rem] items-center justify-center"><Loader className="size-5 text-[#43bd89]" /></div>;
