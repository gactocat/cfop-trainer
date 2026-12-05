'use client';

import { useMemo } from 'react';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import type { SolveStage } from '@/lib/solve/cfop-split';
import { isCaseStage, recordStageCases, stageCaseHref, stageCaseName, type StageCase } from '@/lib/solve/stage-case';
import { recordStageColours } from '@/lib/solve/stage-colours';
import type { CubeColour } from '@/lib/smart-cube/holding';
import { modeRecordStages } from '@/lib/solve/mode-record';
import { recogExec, type RecogExec } from '@/lib/solve/recog-exec';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatStageTime } from '@/lib/solve/solve-stats';
import { JoinedColours } from './CubeColourMark';
import { Tokens } from './CubeSteps';
import { Badge, Chip, Icon, iconButtonClass, Loader, Panel, PlayIcon, StopIcon } from './ui';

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

/** A stage's colour as a short upright bar before its name. */
export function StageMark({ stage, faint = false, className = '' }: { stage: SolveStage; faint?: boolean; className?: string }) {
  return <span aria-hidden className={`h-3.5 w-1 shrink-0 rounded-full ${faint ? 'opacity-30' : ''} ${className}`} style={{ backgroundColor: STAGE_COLOUR[stage] }} />;
}

/**
 * One table for every row: the stage's name as wide as the longest (Cross, or
 * Layer 1 and 2 for a solve made a layer at a time),
 * then the case or colours beside it, starting at one place in every row;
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
const OPTIMAL = `${iconButtonClass('ghost', false, 'sm')} relative z-[1] -my-1.5 -mr-1.5 ml-auto pointer-coarse:after:top-[-1rem] pointer-coarse:after:bottom-0`;
const RING = 20;
const RING_STROKE = 3;
const RING_R = (RING - RING_STROKE) / 2;
const RING_C = 2 * Math.PI * RING_R;

/**
 * Recognition's share of the whole solve at the right of the panel's head:
 * a ring as tall as the head's line, the share as its arc from the top round
 * in the timer digits' colour (execution, the rest, the gray track), and
 * "Recog 32%". From the table's own figures (recog-exec.ts), the final ones
 * whatever the replay.
 */
function RecogShare({ split }: { split: RecogExec }) {
  const { t } = useT();
  return (
    <span data-ui="SolveStages.recogShare" className="flex h-5 items-center gap-1.5 px-1">
      <svg aria-hidden viewBox={`0 0 ${RING} ${RING}`} className="size-5 shrink-0 -rotate-90">
        <circle cx={RING / 2} cy={RING / 2} r={RING_R} fill="none" strokeWidth={RING_STROKE} className="stroke-zinc-200 dark:stroke-zinc-700" />
        <circle cx={RING / 2} cy={RING / 2} r={RING_R} fill="none" strokeWidth={RING_STROKE} className="stroke-zinc-900 dark:stroke-zinc-50"
          strokeDasharray={`${(split.recognitionPct / 100) * RING_C} ${RING_C}`} />
      </svg>
      <span className="flex items-baseline gap-1">
        <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">{t('solve.stage.recognition')}</span>
        <span className="font-mono text-[11px] font-semibold tabular-nums text-zinc-600 dark:text-zinc-300">{split.recognitionPct}%</span>
      </span>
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

const STAGES_ICON = <Icon><path d="M4 7h16M4 12h11M4 17h6" /></Icon>;

/**
 * The F2L (a pair's), OLL or PLL case the solve met, as a badge
 * beside the stage's name: its name as the app's lists give it, leading to
 * its page, or the skip.
 */
// COMPARE ONLY: which way a pair's slot colours go with its chip (localStorage 'debug:f2l-variant').
export type F2LVariant = 'now' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F1' | 'F2';
export type UnderlineLook = 'thin' | 'plain' | 'ring';

/**
 * F: the slot's two colours as a line under the stage's name, left half and
 * right half. 'ring' (the one shown in the table) is 3 px in a faint frame,
 * as the colour squares have, so white and yellow show on a light surface.
 */
export function NameUnderline({ colours, look = 'ring' }: { colours: readonly CubeColour[]; look?: UnderlineLook }) {
  const [a, b = a] = colours;
  const h = look === 'thin' ? 'h-[2px]' : 'h-[3px]';
  const frame = look === 'ring' ? 'ring-1 ring-zinc-300 dark:ring-zinc-600' : '';
  return (
    <span aria-hidden className={`pointer-events-none absolute inset-x-0 -bottom-px flex overflow-hidden rounded-[1px] ${h} ${frame}`}>
      <span className="flex-1" style={{ backgroundColor: STICKER_COLOURS[a] }} />
      <span className="flex-1" style={{ backgroundColor: STICKER_COLOURS[b] }} />
    </span>
  );
}
function f2lVariant(): F2LVariant {
  try { return (localStorage.getItem('debug:f2l-variant') as F2LVariant) || 'now'; } catch { return 'now'; }
}

/** Two colours side by side, each half of the box (B, C). */
function halves(colours: readonly CubeColour[]) {
  const [a, b = a] = colours;
  return `linear-gradient(90deg, ${STICKER_COLOURS[a]} 50%, ${STICKER_COLOURS[b]} 50%)`;
}

export function CaseBadge({ met, colours, variant = 'now' }: { met: StageCase; colours?: readonly CubeColour[]; variant?: F2LVariant }) {
  const { t } = useT();
  // Over the name's press, which is stretched over the row.
  const place = 'relative z-[1]';
  if ('skip' in met) return <Badge className={place}>{t('solve.stage.skip')}</Badge>;
  const name = stageCaseName(met);
  if (!colours || colours.length < 2) return <Badge href={stageCaseHref(met)} className={place}>{name}</Badge>;
  if (variant === 'B') {
    // A frame over the chip's edge, the left half in the slot's left colour, the right half in its right.
    const [a, b = a] = colours;
    return (
      <Badge href={stageCaseHref(met)} className={place}>
        {name}
        <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-1/2 rounded-l border-[1.5px] border-r-0" style={{ borderColor: STICKER_COLOURS[a] }} />
        <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-1/2 rounded-r border-[1.5px] border-l-0" style={{ borderColor: STICKER_COLOURS[b] }} />
      </Badge>
    );
  }
  if (variant === 'C') {
    return (
      <span className={`${place} inline-flex`}>
        <Badge href={stageCaseHref(met)}>{name}</Badge>
        <span aria-hidden className="absolute inset-x-0 -bottom-[4px] h-[3px] rounded-full" style={{ background: halves(colours) }} />
      </span>
    );
  }
  if (variant === 'D' || variant === 'E') {
    return (
      <Badge href={stageCaseHref(met)} className={`${place} gap-1 !pl-1`}>
        <span className="flex overflow-hidden rounded-[2px] ring-1 ring-zinc-400/60 dark:ring-zinc-500/60">
          {colours.map((c, i) => <span key={i} className="size-2.5" style={{ backgroundColor: STICKER_COLOURS[c] }} />)}
        </span>
        {variant === 'E' && met.stage !== 'oll' && met.stage !== 'pll' ? name.replace(/^F2L /, '') : name}
      </Badge>
    );
  }
  return <Badge href={stageCaseHref(met)} className={place}>{name}</Badge>;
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
    <JoinedColours colours={colours} ui="SolveStages.colours" className="relative z-[1]" />
  );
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
// the cross and each F2L pair, the colours they were built in
// (stage-colours.ts); a pair with a case has it in place of its colours (on a phone both would push the table past its width). With `onPlay`, a play button before each
// stage's moves plays them on the cube from where the stage began, and
// stops it while that stage (`playing`) plays. The same on a result and on
// the solve's page in the records (the share image draws the same table,
// lib/share-image/card.tsx); nothing without a cube. Recognition's share of
// the whole sits at the right of the head (RecogShare). With `made` (where
// the replay's cube is), each stage's moves are marked as a scramble's on a
// cube (Tokens): those the cube has passed dimmed, the next to make
// underlined; a stage not in `made` is not reached yet and left plain.
export function SolveStages({ record, current = null, onPick, playing = null, onPlay, made, optimal, onOptimal, optimalWaiting = null, className = '' }: {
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
  const variant = useMemo(() => (typeof window === 'undefined' ? 'now' : f2lVariant()), []);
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
            <span role="columnheader" className={`${HEAD} ${MUTED}`}>{t('solve.moves')}</span>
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
              // F: a pair's slot colours under its name (not the cross's: one colour, shown by its square).
              const underlined = (variant === 'F1' || variant === 'F2') && stage.stage.startsWith('f2l') && !stage.skipped && (colours[stage.stage]?.length ?? 0) >= 2;
              return (
                <div key={stage.stage} role="row"
                  className={`${ROW} relative -mx-2 min-h-10 px-2 py-1.5 text-left ${tone} ${onPick ? 'transition-colors hover:bg-white active:bg-white dark:hover:bg-zinc-800/60 dark:active:bg-zinc-800/60' : ''} ${marked ? 'bg-white dark:bg-zinc-800/60' : ''}`}>
                  {/* The name and what goes beside it in columns of their own, so every badge starts at one place. */}
                  <span role="rowheader" className="col-span-2 grid grid-cols-subgrid items-center text-sm font-medium">
                    <span className="flex items-center pl-0.5">
                      {/* The stage's colour in the row's margin, so the name has the column to itself. */}
                      <span className="relative self-center">
                        <StageMark stage={stage.stage} faint={stage.skipped} className="absolute -left-2.5 top-1/2 -translate-y-1/2" />
                      </span>
                      {onPick ? (
                        // The name takes the press for the whole row (stretched over it), so the badge beside it can be pressed on its own.
                        <button type="button" aria-current={marked || undefined} onClick={() => onPick(stage.stage)}
                          className="text-left outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-emerald-600">
                          {underlined ? <span className="relative inline-block">{name}<NameUnderline colours={colours[stage.stage]!} /></span> : name}
                        </button>
                      ) : underlined ? <span className="relative inline-block">{name}<NameUnderline colours={colours[stage.stage]!} /></span> : name}
                    </span>
                    {/* A stage skipped in the table has its SKIP chip already. */}
                    {/* A pair's case in place of its colours. */}
                    <span className="flex min-w-0 items-center">
                      {variant === 'A' || stage.skipped ? null : met ? <CaseBadge met={met} colours={colours[stage.stage]} variant={variant} />
                        : colours[stage.stage] && !(variant === 'F1' && underlined) && <StageColours colours={colours[stage.stage]!} />}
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
                      <span role="cell" className={NUM}>{stage.moves}</span>
                      <span role="cell" className={NUM}>{stage.tps === null ? '-' : stage.tps.toFixed(2)}</span>
                      <span role="cell" className={NUM}>{formatStageTime(stage.recognitionMs)}</span>
                      <span role="cell" className={NUM}>{formatStageTime(stage.executionMs)}</span>
                      {variant === 'A' && (colours[stage.stage] || met) && (
                        // A: a line of its own under the name, the colours then the case.
                        <span className="col-span-full flex items-center gap-1.5 pt-1">
                          {colours[stage.stage] && <StageColours colours={colours[stage.stage]!} />}
                          {met && <CaseBadge met={met} />}
                        </span>
                      )}
                      {stage.notation && (
                        <span data-ui="SolveStages.moves" role="cell" aria-colspan={6} className={`${NOTATION} ${onPlay || onOptimal ? 'flex items-start gap-1' : ''}`}>
                          {onPlay && (
                            <button type="button" data-ui="SolveStages.play" onClick={() => onPlay(stage.stage)} aria-pressed={stage.stage === playing}
                              aria-label={`${t(stage.stage === playing ? 'solve.stage.stop' : 'solve.stage.play')}: ${name}`}
                              title={t(stage.stage === playing ? 'solve.stage.stop' : 'solve.stage.play')} className={PLAY}>
                              {stage.stage === playing ? <StopIcon className="size-3.5" /> : <PlayIcon className="size-3.5" />}
                            </button>
                          )}
                          <span className="min-w-0"><StageMoves notation={stage.notation} done={made?.[stage.stage] ?? null} /></span>
                          {onOptimal && optimal?.has(stage.stage) && (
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
