'use client';

import { useMemo } from 'react';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import type { SolveStage, StageResult } from '@/lib/solve/cfop-split';
import { isCaseStage, recordStageCases, recordStuckPairs, stageCaseHref, stageCaseName, type StageCase } from '@/lib/solve/stage-case';
import { recordStageColours } from '@/lib/solve/stage-colours';
import type { CubeColour } from '@/lib/smart-cube/holding';
import { modeRecordStages } from '@/lib/solve/mode-record';
import { recogExec, type RecogExec } from '@/lib/solve/recog-exec';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatStageTime } from '@/lib/solve/solve-stats';
import { ColourUnderline } from './CubeColourMark';
import { Tokens } from './CubeSteps';
import { Badge, Chip, Icon, iconButtonClass, Loader, Panel, PlayIcon, StopIcon } from './ui';
import { formatTps } from '@/lib/shown-time';

export const STAGE_LABEL: Record<SolveStage, MessageKey> = {
  cross: 'solve.stage.cross',
  f2l1: 'solve.stage.f2l1',
  f2l2: 'solve.stage.f2l2',
  f2l3: 'solve.stage.f2l3',
  f2l4: 'solve.stage.f2l4',
  layer1: 'solve.stage.layer1',
  layer2: 'solve.stage.layer2',
  oll: 'solve.stage.oll',
  pll: 'solve.stage.pll',
};

/** Each stage's colour, from the app icon's cube in the order of a solve: the cross blue, the pairs (or the layers) green, OLL yellow, PLL red. */
export const STAGE_COLOUR: Record<SolveStage, string> = {
  cross: STICKER_COLOURS.blue,
  f2l1: STICKER_COLOURS.green,
  f2l2: STICKER_COLOURS.green,
  f2l3: STICKER_COLOURS.green,
  f2l4: STICKER_COLOURS.green,
  layer1: STICKER_COLOURS.green,
  layer2: STICKER_COLOURS.green,
  oll: STICKER_COLOURS.yellow,
  pll: STICKER_COLOURS.red,
};

/**
 * A stage's colour as a short upright bar before its name; `tall`, as tall
 * as its placing makes it (the table's: down a row's every line).
 */
export function StageMark({ stage, faint = false, tall = false, className = '' }: { stage: SolveStage; faint?: boolean; tall?: boolean; className?: string }) {
  return <span aria-hidden className={`${tall ? '' : 'h-3.5'} w-1 shrink-0 rounded-full ${faint ? 'opacity-30' : ''} ${className}`} style={{ backgroundColor: STAGE_COLOUR[stage] }} />;
}

/**
 * One table for every row: the stage's name as wide as the longest (Cross, or
 * Layer 1 and 2 for a solve made a layer at a time),
 * then the case beside it, starting at one place in every row;
 * the number columns at least as wide as their widest figure (a stage over
 * 10 s or a minute included) and never closer than the gap (a little less
 * on a phone, 5 px, so a long case such as Gb Perm still fits beside Layer
 * 2's longer name), the case's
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
const TABLE = 'grid min-w-max grid-cols-[auto_minmax(0,1fr)_repeat(5,auto)] @sm:min-w-0 @sm:grid-cols-[auto_minmax(0,2fr)_repeat(5,minmax(max-content,1fr))] items-center gap-x-[5px] sm:gap-x-2';
const ROW = 'col-span-full grid grid-cols-subgrid items-center';
const HEAD = 'text-[11px] font-medium text-right @sm:text-xs';
const CELL = 'font-mono tabular-nums text-right';
/** A stage's time, the table's main figure: in the row's own colour, a size over the rest and bold. */
const TIME = `${CELL} text-[13px] font-semibold sm:text-sm @sm:text-base`;
/** The figures beside it, smaller and muted (smaller still on a phone, where the columns are tight). */
const NUM = `${CELL} text-[11px] text-zinc-500 sm:text-xs @sm:text-[13px] dark:text-zinc-400`;
const MUTED = 'text-zinc-500 dark:text-zinc-400';
/**
 * The moves, a count of one or two digits under a wider name, centred under
 * it: right-aligned, they sat against the TPS beside them, a gap less than a
 * digit apart, and read as one figure. From @sm the columns share out the
 * room and stand well apart, so the moves stay right-aligned there.
 */
const MOVES = '@max-sm:text-center';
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
/**
 * A stage's shortest moves (its dialog), at the end of the moves' line: in
 * the same place and size in every row that has it. On a touch screen it
 * reaches up into the figures' line for its 44 pt, not down past the row.
 */
const OPTIMAL = `${iconButtonClass('ghostAccent', false, 'sm')} relative z-[1] -my-1.5 -mr-1.5 ml-auto pointer-coarse:after:top-[-1rem] pointer-coarse:after:bottom-0`;
/** The stages table's parts, for a table laid out as this one (the Stats page's means). */
export const STAGES_TABLE = { TABLE, ROW, HEAD, TIME, NUM, MUTED, MOVES, NOTATION } as const;

const RING = 20;
const RING_STROKE = 3;
const RING_R = (RING - RING_STROKE) / 2;
const RING_C = 2 * Math.PI * RING_R;

/**
 * Recognition's share as a ring: the share as its arc from the top round in
 * the timer digits' colour (execution, the rest, the gray track).
 */
export function RecogRing({ pct, className = 'size-5' }: { pct: number; className?: string }) {
  return (
    <svg aria-hidden viewBox={`0 0 ${RING} ${RING}`} className={`${className} shrink-0 -rotate-90`}>
      <circle cx={RING / 2} cy={RING / 2} r={RING_R} fill="none" strokeWidth={RING_STROKE} className="stroke-zinc-200 dark:stroke-zinc-700" />
      <circle cx={RING / 2} cy={RING / 2} r={RING_R} fill="none" strokeWidth={RING_STROKE} className="stroke-zinc-900 dark:stroke-zinc-50"
        strokeDasharray={`${(pct / 100) * RING_C} ${RING_C}`} />
    </svg>
  );
}

/**
 * Recognition's share of the whole solve: the ring and "Recog 32%". At the
 * right of the stages panel's head, as tall as its line; in a records row
 * (`ring` smaller), at the end of the stages' bar. From the table's own
 * figures (recog-exec.ts), the final ones whatever the replay.
 */
export function RecogShare({ split, ring, className = 'px-1' }: { split: RecogExec; ring?: string; className?: string }) {
  const { t } = useT();
  return (
    <span data-ui="RecogShare" className={`flex h-5 items-center gap-1.5 ${className}`}>
      <RecogRing pct={split.recognitionPct} className={ring} />
      <span className="flex items-baseline gap-1">
        <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">{t('solve.stage.recognition')}</span>
        <span className="font-mono text-[11px] font-semibold tabular-nums text-zinc-600 dark:text-zinc-300">{split.recognitionPct}%</span>
      </span>
    </span>
  );
}

/**
 * A solve's stages as one thin bar across a records row, each stage as long
 * as its time and in its colour (StageMark's), a hairline apart so the four
 * pairs (or the two layers) read apart; skipped stages leave no part. `of`
 * is the whole it is measured against when longer than the stages (a DNF
 * stopped on the way: the rest is the gray track). Named for screen readers
 * stage by stage.
 */
export function StageBar({ stages, of = 0, className = '' }: { stages: readonly StageResult[]; of?: number; className?: string }) {
  const { t } = useT();
  const shown = stages.filter((stage) => !stage.skipped && stage.ms > 0);
  const whole = Math.max(shown.reduce((sum, stage) => sum + stage.ms, 0), of);
  if (whole <= 0) return null;
  const label = shown.map((stage) => `${t(STAGE_LABEL[stage.stage])} ${formatStageTime(stage.ms)}`).join(', ');
  return (
    <span data-ui="StageBar" role="img" aria-label={label} title={label}
      className={`flex h-1 min-w-0 gap-px overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800 ${className}`}>
      {shown.map((stage) => (
        <span key={stage.stage} className="h-full" style={{ width: `${(stage.ms / whole) * 100}%`, backgroundColor: STAGE_COLOUR[stage.stage] }} />
      ))}
    </span>
  );
}

/** A stage's moves, marked where the replay is (Tokens); plain when the count does not match the moves. */
function StageMoves({ notation, done }: { notation: string; done: number | null }) {
  const tokens = useMemo(() => notation.split(' '), [notation]);
  return <Tokens tokens={tokens} done={done !== null && done <= tokens.length ? done : null} offset="underline-offset-[3px]" />;
}

/** The stage dialog's button: a light bulb, the better way. */
const OPTIMAL_ICON = (
  <Icon className="size-4">
    <path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z" />
  </Icon>
);

// Sample (developer note 494a7d42): the bulb in the case column, in four looks picked by ?bulb=a|b|c|d.
export type BulbLook = 'a' | 'b' | 'c' | 'd';
const BULB_ICON = (
  <Icon className="size-3">
    <path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z" />
  </Icon>
);
const CHECK_ICON = <Icon className="size-3"><path d="m5 12.5 4.5 4.5L19 7.5" /></Icon>;
const BULB_BASE = "relative z-[1] inline-flex h-[18px] shrink-0 items-center whitespace-nowrap rounded text-[11px] font-medium leading-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 pointer-coarse:after:absolute pointer-coarse:after:inset-x-[-0.25rem] pointer-coarse:after:inset-y-[-0.75rem] pointer-coarse:after:content-['']";
const BULB_NEUTRAL = 'bg-zinc-200/80 text-zinc-700 hover:bg-zinc-300/80 dark:bg-zinc-700/60 dark:text-zinc-200 dark:hover:bg-zinc-600/70';
const BULB_GREEN = 'bg-emerald-600/10 text-emerald-700 hover:bg-emerald-600/20 dark:bg-emerald-400/15 dark:text-emerald-300 dark:hover:bg-emerald-400/25';
const BULB_GREEN_ICON = 'text-emerald-600 dark:text-emerald-400';

function BulbChip({ look, waiting, diff, label, onClick }: { look: BulbLook; waiting: boolean; diff: number | null; label: string; onClick: () => void }) {
  const icon = waiting ? <Loader className="size-3" /> : BULB_ICON;
  const common = { type: 'button' as const, 'data-ui': 'SolveStages.optimal', onClick, 'aria-label': label, title: label, 'aria-busy': waiting || undefined };
  if (look === 'a') return <button {...common} className={`${BULB_BASE} ${BULB_NEUTRAL} gap-1 px-1.5`}><span className={BULB_GREEN_ICON}>{icon}</span>Optimal</button>;
  if (look === 'b') return <button {...common} className={`${BULB_BASE} ${BULB_GREEN} gap-1 px-1.5`}>{icon}Optimal</button>;
  if (look === 'c') return <button {...common} className={`${BULB_BASE} ${BULB_GREEN} w-[18px] justify-center !rounded-full`}>{icon}</button>;
  return (
    <button {...common} className={`${BULB_BASE} ${BULB_GREEN} gap-0.5 px-1.5 font-mono tabular-nums`}>
      {icon}{diff === null ? null : diff > 0 ? <span>−{diff}</span> : CHECK_ICON}
    </button>
  );
}

// Sample (developer note 54ff7e31): a pair with no case, picked by ?other=advanced|other|dash|stuck, &faint=1 for a quieter chip.
export type OtherLook = 'advanced' | 'other' | 'dash' | 'stuck';
const OTHER_FAINT = 'inline-flex h-[18px] items-center whitespace-nowrap rounded px-1.5 text-[11px] font-medium leading-none bg-zinc-200/40 text-zinc-500 dark:bg-zinc-700/30 dark:text-zinc-400';
function OtherBadge({ look, faint, stuck }: { look: OtherLook; faint: boolean; stuck: { corner: boolean; edge: boolean } }) {
  const word = look === 'advanced' ? 'Advanced' : look === 'other' ? 'Other' : look === 'dash' ? 'F2L –' : stuck.corner && stuck.edge ? 'Stuck' : stuck.corner ? 'Corner stuck' : 'Edge stuck';
  return faint ? <span data-ui="Badge" className={`relative z-[1] ${OTHER_FAINT}`}>{word}</span> : <Badge className="relative z-[1]">{word}</Badge>;
}

const STAGES_ICON = <Icon><path d="M4 7h16M4 12h11M4 17h6" /></Icon>;

/**
 * The F2L (a pair's), OLL or PLL case the solve met, as a badge
 * beside the stage's name: its name as the app's lists give it, leading to
 * its page, or the skip.
 */
function CaseBadge({ met }: { met: StageCase }) {
  const { t } = useT();
  // Over the name's press, which is stretched over the row.
  const place = 'relative z-[1]';
  if ('skip' in met) return <Badge className={place}>{t('solve.stage.skip')}</Badge>;
  return <Badge href={stageCaseHref(met)} className={place}>{stageCaseName(met)}</Badge>;
}

/**
 * A stage's name, and under an F2L pair's the two colours of the slot it
 * went into (left, right, with the cross at the bottom) as a line, so the
 * column beside it is the case's alone.
 */
function StageName({ name, slot }: { name: string; slot?: readonly CubeColour[] }) {
  if (!slot) return <>{name}</>;
  return <span className="relative inline-block">{name}<ColourUnderline colours={slot} ui="SolveStages.colours" /></span>;
}

// A cube solve stage by stage, the stages of its kind (CFOP: the cross, each
// F2L pair, OLL and PLL; a part on its own: its own stages), in a panel of
// their own as the top page's groups are: a table of each stage's time (the
// main figure, in the row's colour and bold, the rest muted), moves, TPS, recognition (from the stage
// before to its first turn) and execution, the times in seconds to the
// tenth ("4.4s", cut as the timer is), and under each stage's figures, a
// second line, the moves it was solved with. Each stage is
// marked in its colour, as on the replay's line; stages that ended on the same turn as
// the one before show a SKIP chip in place of their figures. With `onPick`
// (a cube to step through above), each row, a skipped one too, takes the
// cube to where its stage began, and `current`, the stage the cube is in,
// has its row marked (the stage's name takes the press, stretched over the
// row). F2L4, OLL and PLL have a badge beside their names with the case the
// solve met (stage-case.ts), F2L1 to F2L3 too when their pair stood as one;
// each F2L pair has the two colours of its slot as a line under its name
// (stage-colours.ts); the cross's colour is the figures' above, not here. With `onPlay`, a play button before each
// stage's moves plays them on the cube from where the stage began, and
// stops it while that stage (`playing`) plays. The same on a result and on
// the solve's page in the records (the share image draws the same table,
// lib/share-image/card.tsx); nothing without a cube. Recognition's share of
// the whole sits at the right of the head (RecogShare). With `made` (where
// the replay's cube is), each stage's moves are marked as a scramble's on a
// cube (Tokens): those the cube has passed dimmed, the next to make
// underlined; a stage not in `made` is not reached yet and left plain.
export function SolveStages({ record, current = null, onPick, playing = null, onPlay, made, optimal, onOptimal, optimalWaiting = null, optimalFewest, bulb, other, otherFaint = false, className = '' }: {
  /** Sample: each stage's fewest moves, and the bulb's look in the case column. */
  optimalFewest?: Partial<Record<SolveStage, number>>;
  bulb?: BulbLook | null;
  other?: OtherLook | null;
  otherFaint?: boolean;
  record: SolveRecord;
  /** The stages whose shortest moves can be shown (the cross and the pairs that were made), with `onOptimal`. */
  optimal?: ReadonlySet<SolveStage>;
  onOptimal?: (stage: SolveStage) => void;
  /** A stage whose bulb was pressed before its answer was in: the loader in the bulb's place. */
  optimalWaiting?: SolveStage | null;
  /** Per stage, how many of its moves the cube has made (its count: all made). */
  made?: Partial<Record<SolveStage, number>>;
  current?: SolveStage | null;
  onPick?: (stage: SolveStage) => void;
  playing?: SolveStage | null;
  onPlay?: (stage: SolveStage) => void;
  className?: string;
}) {
  const { t } = useT();
  const stages = useMemo(() => modeRecordStages(record) ?? [], [record]);
  const cases = useMemo(() => recordStageCases(record), [record]);
  const colours = useMemo(() => recordStageColours(record), [record]);
  const stuck = useMemo(() => (other ? recordStuckPairs(record) : {}), [other, record]);
  // Recognition's share in the head; none for a DNF or a solve with no recognition.
  const split = useMemo(() => (record.penalty === 'dnf' ? null : recogExec(stages)), [record.penalty, stages]);
  if (stages.length === 0) return null;
  return (
    <Panel title={t('solve.stage.section')} icon={STAGES_ICON} aside={split && <RecogShare split={split} />} className={`w-full ${className}`}>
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
            <span role="columnheader" className={`${HEAD} ${MUTED} ${MOVES}`}>{t('solve.moves')}</span>
            <span role="columnheader" className={`${HEAD} ${MUTED}`}>TPS</span>
            <span role="columnheader" className={`${HEAD} ${MUTED}`}>{t('solve.stage.recognition')}</span>
            <span role="columnheader" className={`${HEAD} ${MUTED}`}>{t('solve.stage.execution')}</span>
          </div>
          {/* Straight rules between the rows, as long and in the same colour as the head's. */}
          <div role="rowgroup" className={`${ROW} divide-y divide-zinc-200 dark:divide-zinc-800`}>
            {stages.map((stage) => {
              const tone = stage.skipped ? 'text-zinc-400 dark:text-zinc-500' : 'text-zinc-800 dark:text-zinc-100';
              // The stage the cube is in has the fill a row has under the pointer.
              const marked = !!onPick && stage.stage === current;
              const name = t(STAGE_LABEL[stage.stage]);
              const met = isCaseStage(stage.stage) ? cases[stage.stage] : undefined;
              // A row with its moves under its figures: two lines or more.
              const lines = !stage.skipped && !!stage.notation;
              // A pair's slot, under its name.
              const slot = !stage.skipped && stage.stage.startsWith('f2l') && colours[stage.stage]?.length === 2 ? colours[stage.stage] : undefined;
              return (
                <div key={stage.stage} role="row"
                  className={`${ROW} relative -mx-2 min-h-10 px-2 py-1.5 text-left ${tone} ${onPick ? 'transition-colors hover:bg-white active:bg-white dark:hover:bg-zinc-800/60 dark:active:bg-zinc-800/60' : ''} ${marked ? 'bg-white dark:bg-zinc-800/60' : ''}`}>
                  {/*
                    The stage's colour in the row's margin, so the name has the column to itself:
                    down the row's every line, its moves' too (wrapped or not), the row's padding
                    above and below it, so the next stage's starts apart; a row of one line, as tall as its name.
                  */}
                  <StageMark stage={stage.stage} faint={stage.skipped} tall={!!lines}
                    className={`absolute left-0 ${lines ? 'inset-y-1.5' : 'top-1/2 -translate-y-1/2'}`} />
                  {/* The name and what goes beside it in columns of their own, so every badge starts at one place. */}
                  <span role="rowheader" className="col-span-2 grid grid-cols-subgrid items-center text-sm font-medium">
                    <span className="flex items-center pl-0.5">
                      {onPick ? (
                        // The name takes the press for the whole row (stretched over it), so the badge beside it can be pressed on its own.
                        <button type="button" aria-current={marked || undefined} onClick={() => onPick(stage.stage)}
                          className="text-left outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-emerald-600">
                          <StageName name={name} slot={slot} />
                        </button>
                      ) : <StageName name={name} slot={slot} />}
                    </span>
                    {/* A stage skipped in the table has its SKIP chip already. */}
                    <span className="flex min-w-0 items-center gap-1">
                      {!stage.skipped && met && <CaseBadge met={met} />}
                      {!stage.skipped && !met && other && stage.stage in stuck && (
                        <OtherBadge look={other} faint={otherFaint} stuck={stuck[stage.stage as 'f2l1']!} />
                      )}
                      {bulb && !stage.skipped && onOptimal && optimal?.has(stage.stage) && (
                        <BulbChip look={bulb} waiting={optimalWaiting === stage.stage} label={`${t('solve.stageOptimal.open')}: ${name}`}
                          diff={optimalFewest?.[stage.stage] === undefined ? null : stage.moves - optimalFewest[stage.stage]!} onClick={() => onOptimal(stage.stage)} />
                      )}
                    </span>
                  </span>
                  {stage.skipped ? (
                    // One chip where the figures start, in place of them all.
                    <span role="cell" aria-colspan={5} className="col-span-5 flex">
                      <Chip>{t('solve.stage.skip')}</Chip>
                    </span>
                  ) : (
                    <>
                      <span role="cell" className={TIME}>{formatStageTime(stage.ms)}</span>
                      <span role="cell" className={`${NUM} ${MOVES}`}>{stage.moves}</span>
                      <span role="cell" className={NUM}>{formatTps(stage.tps)}</span>
                      <span role="cell" className={NUM}>{formatStageTime(stage.recognitionMs)}</span>
                      <span role="cell" className={NUM}>{formatStageTime(stage.executionMs)}</span>
                      {stage.notation && (
                        <span data-ui="SolveStages.moves" role="cell" aria-colspan={6} className={`${NOTATION} ${onPlay || (onOptimal && !bulb) ? 'flex items-start gap-1' : ''}`}>
                          {onPlay && (
                            <button type="button" data-ui="SolveStages.play" onClick={() => onPlay(stage.stage)} aria-pressed={stage.stage === playing}
                              aria-label={`${t(stage.stage === playing ? 'solve.stage.stop' : 'solve.stage.play')}: ${name}`}
                              title={t(stage.stage === playing ? 'solve.stage.stop' : 'solve.stage.play')} className={PLAY}>
                              {stage.stage === playing ? <StopIcon className="size-3.5" /> : <PlayIcon className="size-3.5" />}
                            </button>
                          )}
                          <span className="min-w-0"><StageMoves notation={stage.notation} done={made?.[stage.stage] ?? null} /></span>
                          {!bulb && onOptimal && optimal?.has(stage.stage) && (
                            <button type="button" data-ui="SolveStages.optimal" onClick={() => onOptimal(stage.stage)}
                              aria-label={`${t('solve.stageOptimal.open')}: ${name}`} title={t('solve.stageOptimal.open')} aria-busy={optimalWaiting === stage.stage || undefined} className={OPTIMAL}>
                              {optimalWaiting === stage.stage ? <Loader className="size-4 text-[#43bd89]" /> : OPTIMAL_ICON}
                            </button>
                          )}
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
