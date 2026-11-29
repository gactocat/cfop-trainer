'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import type { CfopStage, StageResult } from '@/lib/solve/cfop-split';
import { modeRecordStages } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatTimerTime } from '@/lib/solve/solve-stats';
import { ChevronIcon, Icon, Note, Panel } from './ui';

export const STAGE_LABEL: Record<CfopStage, MessageKey> = {
  cross: 'solve.stage.cross',
  f2l1: 'solve.stage.f2l1',
  f2l2: 'solve.stage.f2l2',
  f2l3: 'solve.stage.f2l3',
  f2l4: 'solve.stage.f2l4',
  oll: 'solve.stage.oll',
  pll: 'solve.stage.pll',
};

/** Each stage's colour, from the app icon's cube in the order of a solve: the cross blue, the pairs green, OLL yellow, PLL red. */
export const STAGE_COLOUR: Record<CfopStage, string> = {
  cross: STICKER_COLOURS.blue,
  f2l1: STICKER_COLOURS.green,
  f2l2: STICKER_COLOURS.green,
  f2l3: STICKER_COLOURS.green,
  f2l4: STICKER_COLOURS.green,
  oll: STICKER_COLOURS.yellow,
  pll: STICKER_COLOURS.red,
};

/** A stage's colour as a short upright bar before its name. */
export function StageMark({ stage, faint = false, className = '' }: { stage: CfopStage; faint?: boolean; className?: string }) {
  return <span aria-hidden className={`h-3.5 w-1 shrink-0 rounded-full ${faint ? 'opacity-30' : ''} ${className}`} style={{ backgroundColor: STAGE_COLOUR[stage] }} />;
}

/**
 * The stages' times as one thin bar, each stage's share of the solve in its
 * colour; a skipped stage takes none. A picture of the table under it, so
 * hidden from screen readers.
 */
function StageBar({ stages }: { stages: readonly StageResult[] }) {
  return (
    <div data-ui="StageBar" aria-hidden className="mb-3 flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full">
      {stages.filter((stage) => !stage.skipped && stage.ms > 0).map((stage) => (
        <span key={stage.stage} className="h-full min-w-0.5 basis-0" style={{ flexGrow: stage.ms, backgroundColor: STAGE_COLOUR[stage.stage] }} />
      ))}
    </div>
  );
}

/**
 * One table for every row: the number columns as wide as their widest
 * figure (a stage over 10 s or a minute included) and never closer than the
 * gap, the stage's name taking what is left; each row lines up with it
 * (subgrid). On a phone that leaves the name room for stages up to a minute
 * and more; a table wider still (minutes in three columns) scrolls rather
 * than squeezing the names.
 */
const TABLE = 'grid min-w-max grid-cols-[minmax(2.5rem,1fr)_repeat(5,auto)_0.75rem] items-center gap-x-2';
const ROW = 'col-span-full grid grid-cols-subgrid items-center';
const HEAD = 'text-[11px] font-medium text-zinc-500 dark:text-zinc-400';
const CELL = 'font-mono tabular-nums text-right';
/** The figures beside a stage's time, a size under it (smaller on a phone, where the columns are tight). */
const NUM = `${CELL} text-[11px] sm:text-xs`;
const STAGES_ICON = <Icon><path d="M4 7h16M4 12h11M4 17h6" /></Icon>;

// A cube solve stage by stage, the stages of its kind (CFOP: the cross, each
// F2L pair, OLL and PLL; a part on its own: its own stages), in a panel of
// their own as the top page's groups are: a thin bar of their shares of the
// solve, then a table of each stage's time, recognition (from the stage
// before to its first turn) and execution, to the thousandth as the timer
// shows the solve's (so they add up to it), moves and TPS. Each stage is
// marked in its colour, as in the bar. Each row opens the stage's page
// (`href`), with its moves and the cube turning through them; stages that
// ended on the same turn as the one before are marked as skipped and open
// nothing. The same on a result and on the solve's page in the records;
// nothing without a cube.
export function SolveStages({ record, href, className = '' }: {
  record: SolveRecord;
  href: (stage: CfopStage) => string;
  className?: string;
}) {
  const { t } = useT();
  const stages = useMemo(() => modeRecordStages(record) ?? [], [record]);
  if (stages.length === 0) return null;
  return (
    <Panel title={t('solve.stage.section')} icon={STAGES_ICON} className={`w-full ${className}`}>
      <StageBar stages={stages} />
      <div className="-mx-2 overflow-x-auto px-2">
        <div data-ui="SolveStages" role="table" aria-label={t('solve.stage.section')} className={TABLE}>
          <div role="row" className={`${ROW} -mx-2 border-b border-zinc-200 px-2 pb-1 dark:border-zinc-800`}>
            {/* The panel's name says what the rows are; the column keeps its name for screen readers. */}
            <span role="columnheader"><span className="sr-only">{t('solve.stage.title')}</span></span>
            <span role="columnheader" className={`${HEAD} text-right`}>{t('solve.time')}</span>
            <span role="columnheader" className={`${HEAD} text-right`}>{t('solve.stage.recognition')}</span>
            <span role="columnheader" className={`${HEAD} text-right`}>{t('solve.stage.execution')}</span>
            <span role="columnheader" className={`${HEAD} text-right`}>{t('solve.moves')}</span>
            <span role="columnheader" className={`${HEAD} text-right`}>TPS</span>
            <span aria-hidden />
          </div>
          {/* Straight rules between the rows, as long and in the same colour as the head's. */}
          <div role="rowgroup" className={`${ROW} divide-y divide-zinc-200 dark:divide-zinc-800`}>
            {stages.map((stage) => {
              const cells = (
                <>
                  {/* The stage's colour in the row's margin, so the name has the column to itself. */}
                  <span role="rowheader" className="flex min-w-0 flex-col pl-0.5 text-sm font-medium">
                    <StageMark stage={stage.stage} faint={stage.skipped} className="absolute left-0 top-1/2 -translate-y-1/2" />
                    {t(STAGE_LABEL[stage.stage])}
                    {stage.skipped && <Note>{t('solve.stage.skip')}</Note>}
                  </span>
                  <span role="cell" className={`${CELL} text-xs font-semibold sm:text-[13px]`}>{formatTimerTime(stage.ms)}</span>
                  <span role="cell" className={NUM}>{stage.skipped ? '-' : formatTimerTime(stage.recognitionMs)}</span>
                  <span role="cell" className={NUM}>{stage.skipped ? '-' : formatTimerTime(stage.executionMs)}</span>
                  <span role="cell" className={NUM}>{stage.skipped ? '-' : stage.moves}</span>
                  <span role="cell" className={NUM}>{stage.skipped || stage.tps === null ? '-' : stage.tps.toFixed(2)}</span>
                </>
              );
              const row = `${ROW} relative -mx-2 min-h-10 px-2 py-1.5`;
              return stage.skipped ? (
                <div key={stage.stage} role="row" className={`${row} text-zinc-400 dark:text-zinc-500`}>
                  {cells}
                  <span aria-hidden />
                </div>
              ) : (
                <Link key={stage.stage} role="row" href={href(stage.stage)}
                  className={`${row} text-zinc-800 transition-colors hover:bg-white active:bg-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600 dark:text-zinc-100 dark:hover:bg-zinc-800/60 dark:active:bg-zinc-800/60`}>
                  {cells}
                  <ChevronIcon className="size-3 text-zinc-400 dark:text-zinc-500" />
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </Panel>
  );
}
