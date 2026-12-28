'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState, type ReactNode } from 'react';
import { useStatsSolves } from '@/hooks/useStatsSolves';
import { useT } from '@/hooks/useT';
import { byCase, casesMet, caseTimes, inRange, stagedSolves, type CaseKind, type CaseTime, type StageRange } from '@/lib/solve/solve-analysis';
import { solveRecordPath } from '@/lib/solve/solve-pages';
import { formatSplit } from '@/lib/solve/solve-stats';
import { stageCaseHref, stageCaseName } from '@/lib/solve/stage-case';
import { caseSolvesIn, caseSolvesPath, fromCaseSolves, rangeIn, type CaseSolvesPage } from '@/lib/stats-pages';
import { CasePicture } from './CasePicture';
import { caseOf, CaseRows } from './CaseRows';
import { Figure, Figures } from './Figure';
import { HeaderPageLink } from './HeaderPageLink';
import { SampleSwitch } from './SampleSwitch';
import { SolveRow } from './SolveRecords';
import { StageMark, STAGE_LABEL } from './SolveStages';
import { buttonClass, CARD, GUIDE, LinkChip, LoaderArea, RECOGNITION_MORE_TEXT } from './ui';

const PAGE = 50;

/** Which solves the figures are of, as chosen on Stats. */
function RangeNote({ range }: { range: StageRange }) {
  const { t } = useT();
  return (
    <p data-ui="StatsCases.range" className="flex flex-wrap items-baseline gap-x-2 text-note text-faint">
      {t('stats.range')}
      <span className="font-medium text-body">{range === 'all' ? t('stats.all') : t('stats.lastN', { count: range })}</span>
    </p>
  );
}

/** The pages' frame: a card once every solve's cases are read, a loader until then. */
function Frame({ ui, waiting, children }: { ui: string; waiting: boolean; children: ReactNode }) {
  return (
    <div data-ui={ui} className="mx-auto w-full max-w-2xl">
      <HeaderPageLink label="" icon={null} href="/" show={false} lead={<SampleSwitch />} />
      {waiting ? <LoaderArea page loader="size-6 text-[#43bd89]" delayed /> : <section className={`${CARD} p-4`}>{children}</section>}
    </div>
  );
}

function Nothing() {
  const { t } = useT();
  return <p className={`py-12 text-center ${GUIDE}`}>{t('stats.cases.none')}</p>;
}

function Cases({ kind }: { kind: CaseKind }) {
  const { t } = useT();
  const asked = rangeIn(useSearchParams());
  const { solves, level, loading } = useStatsSolves();
  const { range, cases } = useMemo(() => {
    const shown = inRange(stagedSolves(solves), asked);
    return { range: shown.range, cases: byCase(shown.solves.flatMap((solve) => casesMet(solve, kind))) };
  }, [solves, asked, kind]);
  return (
    <Frame ui="StatsCases" waiting={loading || level < 1}>
      <RangeNote range={range} />
      {cases.length === 0 ? <Nothing /> : (
        <div className="mt-3">
          <CaseRows kind={kind} cases={cases} slowest={cases[0].ms} label={t('stats.slowestFirst')}
            hrefOf={(id) => caseSolvesPath({ kind, id, range, fromCases: true })} />
        </div>
      )}
    </Frame>
  );
}

// Every case of a kind met (/stats/oll?range=100), from the Stats page's
// Stages, which list the five slowest: the same rows, on the same scale.
export function StatsCasesPage({ kind }: { kind: CaseKind }) {
  return <Suspense fallback={null}><Cases kind={kind} /></Suspense>;
}

/** What the case took in a solve, under the solve's own figures: which stage it was, and its time with the recognition and execution that make it. */
export function CasePart({ stage }: { stage: CaseTime['stage'] }) {
  const { t } = useT();
  const { time, recognition, execution } = formatSplit(stage);
  const figure = (name: string, value: string, tone: string, own?: string) => (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
      <span className="text-note text-faint">{name}</span>
      <span className={`font-mono text-note tabular-nums ${tone}`}>{own ? <span className={own}>{value}</span> : value}</span>
    </span>
  );
  return (
    <span data-ui="StatsCaseSolves.part" className="mt-1.5 flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5">
      <span className="mr-auto inline-flex items-center gap-1.5 text-note font-medium text-body"><StageMark stage={stage.stage} />{t(STAGE_LABEL[stage.stage])}</span>
      {figure(t('solve.time'), time, 'font-semibold text-body')}
      <span className="flex items-baseline gap-x-2">
        {figure(t('solve.stage.recognition'), recognition, 'text-faint', RECOGNITION_MORE_TEXT)}
        {figure(t('solve.stage.execution'), execution, 'text-faint')}
      </span>
    </span>
  );
}

// How many rows each list had shown, so a step back to it finds its place again.
const shownRows = new Map<string, number>();

function CaseSolves({ page }: { page: CaseSolvesPage }) {
  const { t } = useT();
  const { kind, id } = page;
  const { solves, level, loading } = useStatsSolves();
  const { range, times } = useMemo(() => {
    const asked = inRange(stagedSolves(solves), page.range);
    return { range: asked.range, times: caseTimes(asked.solves, kind, id) };
  }, [solves, page.range, kind, id]);
  const key = `${id} ${range}`;
  const [shown, setShown] = useState(() => shownRows.get(key) ?? PAGE);
  const met = caseOf(kind, id);
  const summary = byCase(times.map(({ stage }) => ({ id, stage })))[0];
  const means = summary && formatSplit(summary, '');
  return (
    <Frame ui="StatsCaseSolves" waiting={loading || level < 1}>
      <div className="flex items-center gap-3">
        <CasePicture kind={kind} id={id} size={64} />
        <div className="space-y-1.5">
          <LinkChip href={stageCaseHref(met)}>{stageCaseName(met)}</LinkChip>
          <RangeNote range={range} />
        </div>
      </div>
      {!means ? <Nothing /> : (
        <>
          <Figures fill className="mt-4">
            <Figure label={t('stats.count')} value={String(summary.count)} />
            <Figure label={t('solve.time')} value={means.time} />
            <Figure label={t('solve.stage.recognition')} value={<span className={RECOGNITION_MORE_TEXT}>{means.recognition}</span>} />
            <Figure label={t('solve.stage.execution')} value={means.execution} />
          </Figures>
          <ol className="mt-4 divide-y divide-zinc-100 border-t border-zinc-100 dark:divide-zinc-800 dark:border-zinc-800">
            {/* A row for each time it came, so there are as many as its count: a solve with two such pairs has two. */}
            {times.slice(0, shown).map(({ solve: { record }, stage }) => (
              <SolveRow key={`${record.id} ${stage.stage}`} record={record} href={fromCaseSolves(solveRecordPath('cfop', record.id), { ...page, range })} part={<CasePart stage={stage} />} />
            ))}
          </ol>
          {times.length > shown && (
            <button type="button" className={`${buttonClass('secondary')} mt-2`}
              onClick={() => { shownRows.set(key, shown + PAGE); setShown(shown + PAGE); }}>
              {t('solve.records.more', { count: Math.min(PAGE, times.length - shown) })}
            </button>
          )}
        </>
      )}
    </Frame>
  );
}

function CaseSolvesByQuery({ kind }: { kind: CaseKind }) {
  const page = caseSolvesIn(useSearchParams());
  if (!page || page.kind !== kind) return <Frame ui="StatsCaseSolves" waiting={false}><Nothing /></Frame>;
  return <CaseSolves key={`${page.id} ${page.range}`} page={page} />;
}

// The solves a case came up in (/stats/oll/solves?case=OLL-27&range=100),
// from its row on Stats or among all its kind's: the case with its means,
// then the solves, newest first, each with what the case took in it.
export function StatsCaseSolvesPage({ kind }: { kind: CaseKind }) {
  return <Suspense fallback={null}><CaseSolvesByQuery kind={kind} /></Suspense>;
}
