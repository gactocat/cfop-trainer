'use client';

import { useMemo } from 'react';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import { f2lTotal, isF2lStage, type CfopStage, type StageResult } from '@/lib/solve/cfop-split';
import { getOLLDefinition } from '@/data/oll-definitions';
import { PLL_DEFINITIONS } from '@/data/pll-definitions';
import { recordLastLayerCases, type LastLayerCase } from '@/lib/solve/last-layer-case';
import { recordStageColours } from '@/lib/solve/stage-colours';
import type { CubeColour } from '@/lib/smart-cube/holding';
import { modeRecordStages } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatStageTime } from '@/lib/solve/solve-stats';
import { CubeColourMark } from './CubeColourMark';
import { Badge, Chip, Icon, iconButtonClass, Panel, PlayIcon, StopIcon } from './ui';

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
 * One table for every row: the stage's name as wide as the longest (Cross),
 * then the case or colours beside it, starting at one place in every row;
 * the number columns at least as wide as their widest figure (a stage over
 * 10 s or a minute included) and never closer than the gap (a little less
 * on a phone, so a long case such as Gb Perm still fits), the case's
 * column taking what is left. From 24rem across (@sm, a panel wider than a phone's) the
 * room is shared out instead, two parts to the case's column and one to
 * each figure's, so the figures stand evenly apart rather than packed at
 * the right, and they are a size larger. (Below that the table is as wide
 * as its content allows; shared out there, every figure's column would
 * grow to the widest's and push the table past a phone's width.) Each
 * row lines up with it (subgrid). On a phone that leaves the name room for stages up to a minute
 * and more; a table wider still (long times in three columns) scrolls
 * rather than squeezing the names.
 */
const TABLE = 'grid min-w-max grid-cols-[auto_minmax(0,1fr)_repeat(5,auto)] @sm:min-w-0 @sm:grid-cols-[auto_minmax(0,2fr)_repeat(5,minmax(max-content,1fr))] items-center gap-x-1.5 sm:gap-x-2';
const ROW = 'col-span-full grid grid-cols-subgrid items-center';
const HEAD = 'text-[11px] font-medium text-right @sm:text-xs';
const CELL = 'font-mono tabular-nums text-right';
/** A stage's time, the table's main figure: in the row's own colour, a size over the rest and bold. */
const TIME = `${CELL} text-[13px] font-semibold sm:text-sm @sm:text-base`;
/** The figures beside it, smaller and muted (smaller still on a phone, where the columns are tight). */
const NUM = `${CELL} text-[11px] text-zinc-500 sm:text-xs @sm:text-[13px] dark:text-zinc-400`;
const MUTED = 'text-zinc-500 dark:text-zinc-400';
/**
 * A stage's moves, the row's second line across the table: quiet, in the
 * moves' own face, wrapping within the table's width (it adds none of its
 * own, so a long F2L does not widen the columns).
 */
const NOTATION = `col-span-full pt-0.5 [contain:inline-size] font-mono text-[11px] leading-4 break-words sm:text-xs ${MUTED}`;
/**
 * A stage's play, before its moves: drawn over the line's own height (the
 * margins take back what the button adds), so the row is as tall as without
 * it, and over the row's press (stretched over the row) so it is its own.
 * On a touch screen it reaches up into its row and to the sides, not down
 * past the row's foot into the next row.
 */
const PLAY = `${iconButtonClass('ghostAccent', false, 'sm')} relative z-[1] -my-1.5 -ml-1.5 pointer-coarse:after:bottom-0`;
const STAGES_ICON = <Icon><path d="M4 7h16M4 12h11M4 17h6" /></Icon>;

/**
 * The OLL or PLL case the solve met, as a badge beside the stage's name: its
 * name as the app's lists give it, leading to its page, or the skip.
 */
function CaseBadge({ met }: { met: LastLayerCase }) {
  const { t } = useT();
  // Over the name's press, which is stretched over the row.
  const place = 'relative z-[1]';
  if ('skip' in met) return <Badge className={place}>{t('solve.stage.skip')}</Badge>;
  return met.stage === 'oll'
    ? <Badge href={`/oll/${met.id}`} className={place}>{getOLLDefinition(met.id)?.name}</Badge>
    : <Badge href={`/pll/${met.id}`} className={place}>{PLL_DEFINITIONS[met.id].name}</Badge>;
}

/**
 * The colours a stage was built in, beside its name where OLL and PLL have
 * their case: the cross's, or the two of the slot an F2L pair went into
 * (left, right, with the cross at the bottom), as one rounded shape about
 * as tall as the name's letters, a pair's two colours joined in it with a
 * straight edge between them.
 */
function StageColours({ colours }: { colours: readonly CubeColour[] }) {
  return (
    <span data-ui="SolveStages.colours" className="relative z-[1] flex w-fit overflow-hidden rounded-[3px] ring-1 ring-zinc-300 dark:ring-zinc-600">
      {colours.map((colour, i) => <CubeColourMark key={i} colour={colour} bare className="size-3.5" />)}
    </span>
  );
}

/** A row of the stages table: a stage, or F2L, its pairs together. */
export type StageRowKey = CfopStage | 'f2l';

type StageRow =
  | { kind: 'stage'; stage: StageResult; child: boolean }
  | { kind: 'group'; total: NonNullable<ReturnType<typeof f2lTotal>> };

/**
 * The table's rows: each stage, and in a CFOP solve an F2L row before the
 * pairs it reached, their figures summed, the pairs set under it. A solve
 * of F2L alone has no such row: its pairs are the whole solve.
 */
function stageRows(record: SolveRecord, stages: readonly StageResult[]): StageRow[] {
  const total = record.event === 'cfop' ? f2lTotal(stages) : null;
  const rows: StageRow[] = [];
  for (const stage of stages) {
    const child = total !== null && isF2lStage(stage.stage);
    if (child && !rows.some((row) => row.kind === 'group')) rows.push({ kind: 'group', total });
    rows.push({ kind: 'stage', stage, child });
  }
  return rows;
}

// A cube solve stage by stage, the stages of its kind (CFOP: the cross, each
// F2L pair, OLL and PLL; a part on its own: its own stages), in a panel of
// their own as the top page's groups are: a thin bar of their shares of the
// solve, then a table of each stage's time (the main figure, in the row's
// colour and bold, the rest muted), moves, recognition (from the stage
// before to its first turn), execution and TPS, the times in seconds to the
// tenth ("4.4s", cut as the timer is), and under each stage's figures, a
// second line, the moves it was solved with. Each stage is
// marked in its colour, as in the bar; stages that ended on the same turn as
// the one before show a SKIP chip in place of their figures. With `onPick`
// (a cube to step through above), each row, a skipped one too, takes the
// cube to where its stage began, and `current`, the stage the cube is in,
// has its row marked (the stage's name takes the press, stretched over the
// row). OLL and PLL have a badge beside their names with the case the solve
// met (last-layer-case.ts); the cross and each F2L pair, the colours they
// were built in (stage-colours.ts). With `onPlay`, a play button before each
// stage's moves plays them on the cube from where the stage began, and
// stops it while that stage (`playing`) plays. In a CFOP solve an F2L row
// comes before the pairs (stageRows), their figures summed, the pairs set a
// step in under it; it is pressed and played as a stage is (from F2L1's
// start to the last pair's end), its play beside its name. The same on a
// result and on the solve's page in the records (the share image draws
// the stages a row each, without the F2L row, lib/share-image/card.tsx);
// nothing without a cube.
export function SolveStages({ record, current = null, onPick, playing = null, onPlay, className = '' }: {
  record: SolveRecord;
  current?: StageRowKey | null;
  onPick?: (stage: StageRowKey) => void;
  playing?: StageRowKey | null;
  onPlay?: (stage: StageRowKey) => void;
  className?: string;
}) {
  const { t } = useT();
  const stages = useMemo(() => modeRecordStages(record) ?? [], [record]);
  const cases = useMemo(() => recordLastLayerCases(record), [record]);
  const colours = useMemo(() => recordStageColours(record), [record]);
  const rows = useMemo(() => stageRows(record, stages), [record, stages]);
  if (stages.length === 0) return null;
  return (
    <Panel title={t('solve.stage.section')} icon={STAGES_ICON} className={`w-full ${className}`}>
      <StageBar stages={stages} />
      {/*
        A wide table scrolls sideways, never up and down: a box that scrolls
        one way scrolls the other too, and a vertical range, however small
        (the last row's play reaching past it on a touch screen), takes a
        finger's vertical drag from the page on iOS. The room below holds
        that reach, and the hidden overflow keeps the box from ever having one.
      */}
      <div className="@container -mx-2 -mb-2 overflow-x-auto overflow-y-hidden px-2 pb-2">
        <div data-ui="SolveStages" role="table" aria-label={t('solve.stage.section')} className={TABLE}>
          <div role="row" className={`${ROW} -mx-2 border-b border-zinc-200 px-2 pb-1 dark:border-zinc-800`}>
            {/* The panel's name says what the rows are; the column keeps its name for screen readers. */}
            <span role="columnheader" className="col-span-2"><span className="sr-only">{t('solve.stage.title')}</span></span>
            <span role="columnheader" className={`${HEAD} text-zinc-800 dark:text-zinc-100`}>{t('solve.time')}</span>
            <span role="columnheader" className={`${HEAD} ${MUTED}`}>{t('solve.moves')}</span>
            <span role="columnheader" className={`${HEAD} ${MUTED}`}>{t('solve.stage.recognition')}</span>
            <span role="columnheader" className={`${HEAD} ${MUTED}`}>{t('solve.stage.execution')}</span>
            <span role="columnheader" className={`${HEAD} ${MUTED}`}>TPS</span>
          </div>
          {/* Straight rules between the rows, as long and in the same colour as the head's. */}
          <div role="rowgroup" className={`${ROW} divide-y divide-zinc-200 dark:divide-zinc-800`}>
            {rows.map((row) => {
              const key = row.kind === 'group' ? 'f2l' : row.stage.stage;
              const figures = row.kind === 'group' ? row.total : row.stage;
              const stage = row.kind === 'stage' ? row.stage : null;
              const tone = figures.skipped ? 'text-zinc-400 dark:text-zinc-500' : 'text-zinc-800 dark:text-zinc-100';
              // The stage the cube is in has the fill a row has under the pointer.
              const marked = !!onPick && key === current;
              const name = t(row.kind === 'group' ? 'solve.stage.f2l' : STAGE_LABEL[row.stage.stage]);
              const met = stage && (stage.stage === 'oll' || stage.stage === 'pll') ? cases[stage.stage] : undefined;
              const play = onPlay && (
                <button type="button" data-ui="SolveStages.play" onClick={() => onPlay(key)} aria-pressed={key === playing}
                  aria-label={`${t(key === playing ? 'solve.stage.stop' : 'solve.stage.play')}: ${name}`}
                  title={t(key === playing ? 'solve.stage.stop' : 'solve.stage.play')} className={PLAY}>
                  {key === playing ? <StopIcon className="size-3.5" /> : <PlayIcon className="size-3.5" />}
                </button>
              );
              return (
                <div key={key} role="row" data-ui={row.kind === 'group' ? 'SolveStages.f2l' : undefined}
                  className={`${ROW} relative -mx-2 min-h-10 px-2 py-1.5 text-left ${tone} ${onPick ? 'transition-colors hover:bg-white active:bg-white dark:hover:bg-zinc-800/60 dark:active:bg-zinc-800/60' : ''} ${marked ? 'bg-white dark:bg-zinc-800/60' : ''}`}>
                  {/* The name and what goes beside it in columns of their own, so every badge starts at one place. */}
                  <span role="rowheader" className={`col-span-2 grid grid-cols-subgrid items-center text-sm ${row.kind === 'group' ? 'font-semibold' : 'font-medium'}`}>
                    {/* A pair under F2L is set in a step, within the name's column. */}
                    <span className="flex items-center pl-0.5">
                      {/* The stage's colour in the row's margin, so the name has the column to itself; F2L has its pairs'. */}
                      {stage && (
                        <span className="relative self-center">
                          <StageMark stage={stage.stage} faint={stage.skipped} className="absolute -left-2.5 top-1/2 -translate-y-1/2" />
                        </span>
                      )}
                      {onPick ? (
                        // The name takes the press for the whole row (stretched over it), so the badge beside it can be pressed on its own.
                        <button type="button" aria-current={marked || undefined} onClick={() => onPick(key)}
                          className={`text-left outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-emerald-600 ${row.kind === 'stage' && row.child ? 'ml-3' : ''}`}>
                          {name}
                        </button>
                      ) : <span className={row.kind === 'stage' && row.child ? 'ml-3' : ''}>{name}</span>}
                    </span>
                    {/* A stage skipped in the table has its SKIP chip already. F2L has its play here, having no moves of its own. */}
                    <span className="flex min-w-0 items-center">
                      {met && !figures.skipped && <CaseBadge met={met} />}
                      {stage && !stage.skipped && colours[stage.stage] && <StageColours colours={colours[stage.stage]!} />}
                      {row.kind === 'group' && !figures.skipped && play}
                    </span>
                  </span>
                  {figures.skipped ? (
                    // One chip where the figures start, in place of them all.
                    <span role="cell" aria-colspan={5} className="col-span-5 flex">
                      <Chip>{t('solve.stage.skip')}</Chip>
                    </span>
                  ) : (
                    <>
                      <span role="cell" className={TIME}>{formatStageTime(figures.ms)}</span>
                      <span role="cell" className={NUM}>{figures.moves}</span>
                      <span role="cell" className={NUM}>{formatStageTime(figures.recognitionMs)}</span>
                      <span role="cell" className={NUM}>{formatStageTime(figures.executionMs)}</span>
                      <span role="cell" className={NUM}>{figures.tps === null ? '-' : figures.tps.toFixed(2)}</span>
                      {stage?.notation && (
                        <span data-ui="SolveStages.moves" role="cell" aria-colspan={6} className={`${NOTATION} ${play ? 'flex items-start gap-1' : ''}`}>
                          {play}
                          <span className="min-w-0">{stage.notation}</span>
                        </span>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </Panel>
  );
}
