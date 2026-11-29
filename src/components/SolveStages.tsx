'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { FACE_COLOUR } from '@/lib/smart-cube/holding';
import type { CfopStage } from '@/lib/solve/cfop-split';
import { modeRecordStages, readModeRecord } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatTimerTime } from '@/lib/solve/solve-stats';
import { CubeColourMark } from './CubeColourMark';
import { ChevronIcon, Note } from './ui';

export const STAGE_LABEL: Record<CfopStage, MessageKey> = {
  cross: 'solve.stage.cross',
  f2l1: 'solve.stage.f2l1',
  f2l2: 'solve.stage.f2l2',
  f2l3: 'solve.stage.f2l3',
  f2l4: 'solve.stage.f2l4',
  oll: 'solve.stage.oll',
  pll: 'solve.stage.pll',
};

/** The table's columns: the stage, its time, recognition, execution, moves and TPS, then the chevron's room. */
const COLUMNS = 'grid grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.75fr)_minmax(0,0.8fr)_0.875rem] items-center gap-x-1.5';
const HEAD = 'text-[11px] font-medium text-zinc-500 dark:text-zinc-400';
const CELL = 'font-mono text-xs tabular-nums text-right';

// A cube solve stage by stage, the stages of its kind (CFOP: the cross, each
// F2L pair, OLL and PLL; a part on its own: its own stages), as a table:
// its time, recognition (from the stage before to its first turn) and
// execution, to the thousandth as the timer shows the solve's (so they add
// up to it), moves and TPS. Beside Cross, the colour the solve was built
// on. Each row opens the stage's page (`href`), with its moves and the cube
// turning through them; stages that ended on the same turn as the one
// before are marked as skipped and open nothing. The same on a result and
// on the solve's page in the records.
export function SolveStages({ record, href, className = '' }: {
  record: SolveRecord;
  href: (stage: CfopStage) => string;
  className?: string;
}) {
  const { t } = useT();
  const reading = useMemo(() => readModeRecord(record), [record]);
  const stages = useMemo(() => modeRecordStages(record) ?? [], [record]);
  if (!reading || stages.length === 0) return null;
  const crossColour = FACE_COLOUR[reading.split.cross];
  return (
    <div data-ui="SolveStages" role="table" aria-label={t('solve.stage.title')} className={`w-full ${className}`}>
      <div role="row" className={`${COLUMNS} border-b border-zinc-200 px-1 pb-1 dark:border-zinc-800`}>
        <span role="columnheader" className={HEAD}>{t('solve.stage.title')}</span>
        <span role="columnheader" className={`${HEAD} text-right`}>{t('solve.time')}</span>
        <span role="columnheader" className={`${HEAD} text-right`}>{t('solve.stage.recognition')}</span>
        <span role="columnheader" className={`${HEAD} text-right`}>{t('solve.stage.execution')}</span>
        <span role="columnheader" className={`${HEAD} text-right`}>{t('solve.moves')}</span>
        <span role="columnheader" className={`${HEAD} text-right`}>TPS</span>
        <span aria-hidden />
      </div>
      <div role="rowgroup" className="divide-y divide-zinc-100 dark:divide-zinc-800">
        {stages.map((stage) => {
          const cells = (
            <>
              <span role="rowheader" className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-sm font-medium">
                {t(STAGE_LABEL[stage.stage])}
                {stage.stage === 'cross' && <CubeColourMark colour={crossColour} />}
                {stage.skipped && <Note>{t('solve.stage.skip')}</Note>}
              </span>
              <span role="cell" className={`${CELL} text-[13px] font-semibold`}>{formatTimerTime(stage.ms)}</span>
              <span role="cell" className={CELL}>{stage.skipped ? '-' : formatTimerTime(stage.recognitionMs)}</span>
              <span role="cell" className={CELL}>{stage.skipped ? '-' : formatTimerTime(stage.executionMs)}</span>
              <span role="cell" className={CELL}>{stage.skipped ? '-' : stage.moves}</span>
              <span role="cell" className={CELL}>{stage.skipped || stage.tps === null ? '-' : stage.tps.toFixed(2)}</span>
            </>
          );
          const row = `${COLUMNS} min-h-10 px-1 py-1.5`;
          return stage.skipped ? (
            <div key={stage.stage} role="row" className={`${row} text-zinc-400 dark:text-zinc-500`}>
              {cells}
              <span aria-hidden />
            </div>
          ) : (
            <Link key={stage.stage} role="row" href={href(stage.stage)}
              className={`${row} -mx-1 rounded-lg px-2 text-zinc-800 transition-colors hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-zinc-100 dark:hover:bg-zinc-800/60`}>
              {cells}
              <ChevronIcon className="size-3.5 text-zinc-400 dark:text-zinc-500" />
            </Link>
          );
        })}
      </div>
    </div>
  );
}
