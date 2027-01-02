'use client';

import { useCallback, useContext, useMemo, type CSSProperties, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import type { SolveStage, StageResult } from '@/lib/solve/cfop-split';
import { isCaseStage, isPlainCase, plainShortNames, recordStageCases, recordStuckPairs, stageCaseHref, stageCaseName, STUCK, type StageCase } from '@/lib/solve/stage-case';
import { recordStageColours } from '@/lib/solve/stage-colours';
import type { CubeColour } from '@/lib/smart-cube/holding';
import { modeRecordStages } from '@/lib/solve/mode-record';
import { recogExec, type RecogExec } from '@/lib/solve/recog-exec';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatStageTime } from '@/lib/solve/solve-stats';
import { ColourUnderline } from './CubeColourMark';
import { WASTED, Tokens } from './CubeSteps';
import { DONE_TEXT, EXECUTION_ARC, EXECUTION_FILL, GOOD_TEXT, Icon, iconButtonClass, LinkChip, Loader, MarkChip, NOTICE_TEXT, Panel, PlayIcon, RECOGNITION_ARC, RECOGNITION_FILL, SLIP_TEXT, SlipIcon, StopIcon, TOUCH_TARGET } from './ui';
import { formatTps } from '@/lib/shown-time';
import type { MarkedMoves } from '@/lib/smart-cube/slice-moves';
import { recordLastLayer } from '@/lib/solve/stage-algorithm';
import { selectionHaptic } from '@/lib/haptics';
import type { Placing, StageMark as JudgedMark, StageMeasure } from '@/lib/solve/solve-evaluation';
import { StageEvaluationContext, stageMarkOf, StageTag } from './SolveEvaluation';

/** The judged figures' columns, left to right, for the order the stickers pop in. */
const COLUMN_ORDER: Record<StageMeasure, number> = { time: 0, tps: 1, recog: 2 };

export const STAGE_LABEL: Record<SolveStage, MessageKey> = {
  cross: 'solve.stage.cross',
  f2l1: 'solve.stage.f2l1',
  f2l2: 'solve.stage.f2l2',
  f2l3: 'solve.stage.f2l3',
  f2l4: 'solve.stage.f2l4',
  lbl1: 'solve.stage.lbl1',
  lbl2: 'solve.stage.lbl2',
  m2l1: 'solve.stage.m2l1',
  m2l2: 'solve.stage.m2l2',
  oll: 'solve.stage.oll',
  pll: 'solve.stage.pll',
  fb: 'solve.stage.fb',
  sb: 'solve.stage.sb',
  cmll: 'solve.stage.cmll',
  lse: 'solve.stage.lse',
};

/** Each stage's colour, from the app icon's cube in the order of a solve: the cross blue, the pairs (or the layers) green, OLL yellow, PLL red; Roux's four the same in order. */
export const STAGE_COLOUR: Record<SolveStage, string> = {
  cross: STICKER_COLOURS.blue,
  f2l1: STICKER_COLOURS.green,
  f2l2: STICKER_COLOURS.green,
  f2l3: STICKER_COLOURS.green,
  f2l4: STICKER_COLOURS.green,
  lbl1: STICKER_COLOURS.green,
  lbl2: STICKER_COLOURS.green,
  m2l1: STICKER_COLOURS.green,
  m2l2: STICKER_COLOURS.green,
  oll: STICKER_COLOURS.yellow,
  pll: STICKER_COLOURS.red,
  fb: STICKER_COLOURS.blue,
  sb: STICKER_COLOURS.green,
  cmll: STICKER_COLOURS.yellow,
  lse: STICKER_COLOURS.red,
};

/**
 * A stage's recognition beside its execution, which has the stage's own
 * colour: the same fainter, this much of it over the surface. The one place
 * for it, on a solve's replay line (which sets less for what has not
 * played), the bars of stages and the cases' alike.
 */
export const recogColour = (stage: SolveStage) => `color-mix(in srgb, ${STAGE_COLOUR[stage]} var(--stage-recog, 65%), var(--surface))`;

/**
 * A stage's piece of a bar as one background, so its two parts add no
 * element: recognition up to `cut` (a CSS length from its left; null without
 * any), execution from there.
 */
export const stageFill = (stage: SolveStage, cut: string | null): CSSProperties => (cut === null ? { backgroundColor: STAGE_COLOUR[stage] }
  : { backgroundImage: `linear-gradient(90deg, ${recogColour(stage)} ${cut}, ${STAGE_COLOUR[stage]} ${cut})` });

/**
 * Where execution begins in a piece of a small bar, by recognition's share
 * of it: nowhere when that is under a pixel, which would be a speck and not
 * a part (the piece is then execution's whole). Its width is not measured:
 * the length is negative there, and past it the share itself.
 */
export const recogCut = (recognitionMs: number, ms: number) => {
  const share = `${ms > 0 ? (recognitionMs / ms) * 100 : 0}%`;
  return recognitionMs > 0 ? `min(${share}, (${share} - 1px) * 999)` : null;
};

/**
 * Recognition or execution as a small square before its name, so a bar
 * needs no key of its own: in the stage's two colours, or in the two greys
 * where the bars are of every stage.
 */
export function PartMark({ part, stage }: { part: 'recognition' | 'execution'; stage?: SolveStage }) {
  const grey = part === 'recognition' ? RECOGNITION_FILL : EXECUTION_FILL;
  const colour = stage && (part === 'recognition' ? recogColour(stage) : STAGE_COLOUR[stage]);
  return <span data-ui="PartMark" aria-hidden className={`mr-pair inline-block size-2 rounded-mark ${stage ? '' : grey}`} style={colour ? { backgroundColor: colour } : undefined} />;
}

/**
 * A stage's colour as a short upright bar before its name; `tall`, as tall
 * as its placing makes it (the table's: down a row's every line).
 */
export function StageMark({ stage, faint = false, tall = false, className = '' }: { stage: SolveStage; faint?: boolean; tall?: boolean; className?: string }) {
  return <span aria-hidden className={`${tall ? '' : 'h-3.5'} w-1 shrink-0 rounded-full ${faint ? 'opacity-30' : ''} ${className}`} style={{ backgroundColor: STAGE_COLOUR[stage] }} />;
}

/**
 * One table for every row: the stage's name as wide as the longest (Cross, or
 * M2L1 and M2L2 for a solve made a layer at a time),
 * then the case beside it, starting at one place in every row;
 * the number columns at least as wide as their widest figure (a stage over
 * 10 s or a minute included) and never closer than the gap (a little less
 * on a phone, 5 px, so a long case such as Gb Perm still fits beside Layer
 * 2's longer name), the case's
 * column taking what is left. From 24rem across (@sm, a panel wider than a phone's) the
 * room is shared out instead, two parts to the case's column and one to
 * each figure's, so the figures stand evenly apart rather than packed at
 * the right. (Below that the table is as wide
 * as its content allows; shared out there, every figure's column would
 * grow to the widest's and push the table past a phone's width.) Each
 * row lines up with it (subgrid). On a phone that leaves the name room for stages up to a minute
 * and more; a table wider still (long times in three columns) scrolls
 * rather than squeezing the names. In a result's right column too narrow
 * for a larger window's table (a phone on its side, SolveScreens' WIDE),
 * the phone's gaps.
 *
 * A phone under 375 px across has the gaps closer, 3 px, and the
 * panel around the table a step thinner (`STAGES_PANEL`, `SolveFrame`'s
 * padding too) and execution a little apart from recognition (`LAST`),
 * and under 360 px 2 px, its small words a pixel smaller (--size-note) and
 * the case's badge tighter, so the table fits down to
 * 320 px, a minute's solve with stages over 10 s included, rather than
 * scrolling; a stage's moves there wrap so no line is left with a move
 * alone (text-wrap: pretty). From 375 px nothing changes.
 *
 * Wider still than its box at any width (a slow solve's long times), the
 * box is marked `data-fit` (`useStagesFit`): 1 for the narrow phone's gaps,
 * 2 for the narrowest's size too, as far as it takes to fit; wider even
 * then, `data-tight` makes the times as small as the other figures. A table that
 * fits is never marked, so it is drawn as above.
 */
const TABLE = 'grid min-w-max grid-cols-[auto_minmax(0,1fr)_repeat(5,auto)] @sm:min-w-0 @sm:grid-cols-[auto_minmax(0,2fr)_repeat(5,minmax(max-content,1fr))] items-center gap-x-[5px] max-[375px]:gap-x-[3px] max-[360px]:gap-x-[2px] sm:gap-x-item wide:@max-[46.125rem]/result:gap-x-[5px] group-data-[fit=1]/stages:gap-x-[3px] group-data-[fit=2]/stages:gap-x-[2px]';
const ROW = 'col-span-full grid grid-cols-subgrid items-center';
const HEAD = 'text-note font-medium text-right';
const CELL = 'font-mono tabular-nums text-right';
/** A stage's name, the row's head. */
const NAME = 'text-read font-medium';
/** A stage's time, the table's main figure: in the row's own colour, a size over the rest and bold; as small as they are only where nothing else makes the table fit. */
const TIME = `${CELL} text-read font-semibold group-data-tight/stages:text-note`;
/** The figures beside it, smaller and muted. */
const NUM = `${CELL} text-note text-faint`;
/** Execution, the last figure: under 375 px a little apart from recognition's, both times, so the two never read as one. */
const LAST = 'max-[375px]:pl-0.5 max-[360px]:pl-[3px] group-data-[fit=1]/stages:pl-0.5 group-data-[fit=2]/stages:pl-[3px]';
/** The case's badge beside a name, tighter on the narrowest phones. */
const CASE = 'max-[360px]:px-pair group-data-[fit=2]/stages:px-pair';
/** A name's room after the stage's mark, given up on the narrowest phones. */
const NAME_ROOM = 'pl-0.5 max-[360px]:pl-0 group-data-[fit=2]/stages:pl-0';
/** The box the table scrolls in, if it must: the `group` its `data-fit` is read from. */
const BOX = 'group/stages @container max-[360px]:[--size-note:0.625rem] data-[fit=2]:[--size-note:0.625rem] -mx-item overflow-x-auto overflow-y-hidden px-item';
/** The panel around the table, its padding a step thinner on a narrow phone. */
const STAGES_PANEL = 'max-[375px]:p-item';
const MUTED = 'text-faint';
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
const NOTATION = `col-span-full [contain:inline-size] font-mono text-note leading-4 break-words ${MUTED}`;
/**
 * A stage's play, before its moves: drawn over the line's own height (the
 * margins take back what the button adds), so the row is as tall as without
 * it, and over the row's press (stretched over the row) so it is its own.
 * On a touch screen it reaches up into its row and to the sides, not down
 * past the row's foot into the next row. Muted as the row's other marks,
 * not green: on a result green says how a figure did, never what can be pressed.
 */
const PLAY = `${iconButtonClass()} relative z-[1] -my-item -mr-pair -ml-pair pointer-coarse:after:bottom-0`;
/** The stages table's parts, for a table laid out as this one (the Stats page's means). */
export const STAGES_TABLE = { BOX, TABLE, ROW, HEAD, NAME, NAME_ROOM, TIME, NUM, LAST, MUTED, MOVES, NOTATION } as const;

/** The least room between a case's name with no page (a CMLL's, a ZBLL's, an XCross) and its stage's time, in pixels. */
const CASE_GAP = 5;

/**
 * Fits the table to its box. A case with no page (PlainCase) is written
 * whole, else with its set's letter (the badge's own `data-case`), only
 * where that neither widens the table past the box nor reaches its time's
 * figures (the empty start of their column is free to it), else as its set
 * alone, before anything else gives way. Then the
 * box is marked one step tighter (`data-fit` 1, then 2, then `data-tight`)
 * while the table is wider than it; unmarked when it fits as drawn. Wider even so, each set is
 * its letter.
 */
function fitTable(box: HTMLElement) {
  delete box.dataset.fit;
  delete box.dataset.tight;
  const plains = [...box.querySelectorAll<HTMLElement>('[data-ui="SolveStages.plainCase"]')];
  for (const plain of plains) delete plain.dataset.case;
  for (const plain of plains) {
    const time = plain.closest('[role="row"]')?.querySelector('[role="cell"]');
    if (!time) continue;
    const figures = document.createRange();
    figures.selectNodeContents(time);
    const fits = (name: string) => {
      plain.dataset.case = name;
      return box.scrollWidth <= box.clientWidth && plain.getBoundingClientRect().right + CASE_GAP <= figures.getBoundingClientRect().left;
    };
    if (!fits('whole') && !fits('lettered')) delete plain.dataset.case;
  }
  for (const level of ['1', '2']) {
    if (box.scrollWidth <= box.clientWidth) return;
    box.dataset.fit = level;
  }
  if (box.scrollWidth > box.clientWidth) box.dataset.tight = '';
  if (box.scrollWidth > box.clientWidth) for (const plain of plains) plain.dataset.case = 'letter';
}

/**
 * The stages table's box, fitted to its width (`data-fit`): measured as it
 * is set in place, so the first frame is already fitted, again when the box
 * changes width and once the fonts are in, and anew for other contents
 * (`contents`, what the table shows). Only the box is watched: marking it
 * changes the table's width, never the box's.
 */
export function useStagesFit(contents: unknown) {
  return useCallback((box: HTMLDivElement | null) => {
    if (!box) return;
    let live = true;
    fitTable(box);
    const observer = new ResizeObserver(() => fitTable(box));
    observer.observe(box);
    void document.fonts?.ready.then(() => { if (live) fitTable(box); });
    return () => {
      live = false;
      observer.disconnect();
    };
    // `contents` changes what the table holds, so it is measured again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contents]);
}

const RING = 20;
const RING_STROKE = 3;
const RING_R = (RING - RING_STROKE) / 2;
const RING_C = 2 * Math.PI * RING_R;

/** Between the ring's arcs at each end, as the hairline between a bar's parts. */
const RING_GAP = 1.4;

/**
 * Recognition's share as a ring, in a bar's order, and in greys as it is of
 * every stage: its share the faint arc from the top round, execution the strong rest. A share
 * judged low leaves it as it is: a green arc is about as bright as
 * execution's in dark, and the shades say whose time, not how good.
 */
export function RecogRing({ pct, className = 'size-5' }: { pct: number; className?: string }) {
  const share = (pct / 100) * RING_C;
  const arc = (from: number, length: number, shade: string) => (
    <circle cx={RING / 2} cy={RING / 2} r={RING_R} fill="none" strokeWidth={RING_STROKE} className={shade}
      strokeDasharray={`${Math.max(0, length - RING_GAP)} ${RING_C}`} strokeDashoffset={-(from + RING_GAP / 2)} />
  );
  return (
    <svg aria-hidden viewBox={`0 0 ${RING} ${RING}`} className={`${className} shrink-0 -rotate-90`}>
      {arc(0, share, RECOGNITION_ARC)}
      {arc(share, RING_C - share, EXECUTION_ARC)}
    </svg>
  );
}

/**
 * Recognition's share of the whole solve: the ring and "Recog 32%". At the
 * right of the stages panel's head, as tall as its line; in a records row
 * (`ring` smaller), at the end of the stages' bar. From the table's own
 * figures (recog-exec.ts), the final ones whatever the replay.
 */
export function RecogShare({ split, ring, className = 'px-pair', low = null }: { split: RecogExec; ring?: string; className?: string; low?: Placing | null }) {
  const { t } = useT();
  const share = (
    <span data-ui="RecogShare" className={`flex h-5 items-center gap-pair ${className}`}>
      <RecogRing pct={split.recognitionPct} className={ring} />
      <span className="flex items-baseline gap-pair">
        <span className="text-note font-medium text-faint">{t('solve.stage.recognition')}</span>
        <span className={`relative isolate font-mono text-note font-semibold tabular-nums ${low ? GOOD_TEXT : 'text-body'}`}>
          {split.recognitionPct}%
          {low && <StageTag kind="fast" index={0} />}
        </span>
      </span>
    </span>
  );
  // Among the solver's lowest (SolveEvaluation): the figure green and tagged Fast.
  return low ? <span data-ui="RecogShare.judged" className="contents">{share}</span> : share;
}

/** A piece of a StageBar: a stage's time, and the recognition it begins with. */
export type BarStage = Pick<StageResult, 'stage' | 'ms' | 'recognitionMs'> & { skipped?: boolean };

/**
 * A solve's stages as one thin bar across a records row, each stage as long
 * as its time and in its colour (StageMark's), its recognition fainter than
 * its execution (stageFill), a hairline apart so the four
 * pairs (or the two layers) read apart, and none inside a stage; skipped stages leave no part. `of`
 * is the whole it is measured against when longer than the stages (a DNF
 * stopped on the way: the rest is the gray track). Named for screen readers
 * stage by stage, each with its recognition.
 */
export function StageBar({ stages, of = 0, className = '' }: { stages: readonly BarStage[]; of?: number; className?: string }) {
  const { t } = useT();
  const shown = stages.filter((stage) => !stage.skipped && stage.ms > 0);
  const whole = Math.max(shown.reduce((sum, stage) => sum + stage.ms, 0), of);
  if (whole <= 0) return null;
  const label = shown.map(({ stage, ms, recognitionMs }) => {
    const recog = formatStageTime(recognitionMs);
    return `${t(STAGE_LABEL[stage])} ${formatStageTime(ms)}${recog === formatStageTime(0) ? '' : ` (${t('solve.stage.recognition')} ${recog})`}`;
  }).join(', ');
  return (
    <span data-ui="StageBar" role="img" aria-label={label} title={label}
      className={`flex h-1 min-w-0 gap-px overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800 ${className}`}>
      {shown.map((stage) => (
        <span key={stage.stage} className="h-full" style={{ width: `${(stage.ms / whole) * 100}%`, ...stageFill(stage.stage, recogCut(stage.recognitionMs, stage.ms)) }} />
      ))}
    </span>
  );
}

/** A stage's moves, marked where the replay is (Tokens) and where a face was turned more than needed (`slips`); plain when the count does not match the moves. */
function StageMoves({ notation, done, slips }: { notation: string; done: number | null; slips?: MarkedMoves | null }) {
  const tokens = useMemo(() => notation.split(' '), [notation]);
  return <Tokens tokens={tokens} done={done !== null && done <= tokens.length ? done : null} offset="underline-offset-[3px]" slips={slips} />;
}

/**
 * A stage with a slip (a face turned more than needed, its moves' Wasted
 * tags), at the right end of its moves' line before the hint mark: a badge's
 * height and corners on a faint red, a turn coming back on itself.
 */
export function SlipMark() {
  return (
    <span data-ui="SolveStages.slip" role="img" aria-label={WASTED} title={WASTED}
      className={`inline-flex h-[18px] shrink-0 items-center rounded-full px-pair bg-rose-600/10 dark:bg-rose-400/15 ${SLIP_TEXT}`}>
      <SlipIcon className="size-3" />
    </span>
  );
}

/** The bulb's glass and its base, at a badge's size: outlined while the hint is not known yet, filled when there is one. */
function Bulb({ filled }: { filled: boolean }) {
  return (
    <Icon className="size-3 shrink-0">
      <path d="M9 18h6M10 21h4" />
      <path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z" fill={filled ? 'currentColor' : 'none'} />
    </Icon>
  );
}
const CHECK_ICON = <Icon className="size-3 shrink-0"><path d="m5 12.5 4.5 4.5L19 7.5" /></Icon>;

/**
 * The hint mark's tints, colour for meaning only: green for a stage already
 * as short as the shortest (or one of its case's algorithms), amber
 * (worth a look, as Slow) for one the shortest beats, neutral until that
 * is known.
 */
const HINT_TONE = {
  hint: `bg-amber-400/25 hover:bg-amber-400/40 dark:bg-amber-300/15 dark:hover:bg-amber-300/25 ${NOTICE_TEXT}`,
  done: `bg-emerald-600/10 hover:bg-emerald-600/20 dark:bg-emerald-400/15 dark:hover:bg-emerald-400/25 ${DONE_TEXT}`,
  unknown: 'bg-zinc-500/10 text-faint hover:bg-zinc-500/20 dark:bg-zinc-400/15 dark:hover:bg-zinc-400/25',
} as const;

/**
 * A stage's shortest moves (its dialog), at the right end of the line of
 * the stage's moves: a small tinted box, a badge's height and corners, so it
 * reads as something that opens in place. One mark: a check alone when the
 * stage was already the shortest; a filled bulb and how many moves fewer
 * the shortest is, both in amber, when it was not; an outlined bulb until
 * that is known, a loader while a press waits for it. As wide in every
 * state (the widest's, "12"), so the moves beside it never wrap again. Over
 * the name's press, which is stretched over the row, and 44 pt on a touch
 * screen.
 */
export function HintMark({ fewer, waiting, label, onClick }: { fewer: number | null; waiting: boolean; label: string; onClick: () => void }) {
  const state = waiting || fewer === null ? 'unknown' : fewer > 0 ? 'hint' : 'done';
  return (
    <button type="button" data-ui="SolveStages.hint" data-state={waiting ? 'waiting' : state} onClick={onClick} aria-label={label} title={label} aria-busy={waiting || undefined}
      className={`${TOUCH_TARGET} z-[1] inline-flex h-[18px] min-w-9 shrink-0 items-center justify-center gap-0.5 whitespace-nowrap rounded-full px-pair font-mono text-note font-semibold leading-none tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${HINT_TONE[state]}`}>
      {waiting ? <Loader className="size-3" /> : state === 'done' ? CHECK_ICON : <Bulb filled={state === 'hint'} />}
      {!waiting && state === 'hint' && <span>{fewer}</span>}
    </button>
  );
}

const STAGES_ICON = <Icon><path d="M4 7h16M4 12h11M4 17h6" /></Icon>;

/**
 * The F2L (a pair's), OLL or PLL case the solve met, beside the stage's
 * name: its name as the app's lists give it in an outlined chip with a
 * chevron, leading to its page (LinkChip), or the skip as a dashed mark
 * that is not pressed (MarkChip; a press there is the row's). A CMLL case,
 * a ZBLL and an XCross have no page, so each is such a mark too: its set and
 * name, shorter where the table has no room for them (plainShortNames,
 * fitTable), whole for screen readers.
 */
function CaseBadge({ met }: { met: StageCase }) {
  const { t } = useT();
  // Over the name's press, which is stretched over the row.
  const place = `relative z-[1] ${CASE}`;
  if ('skip' in met) return <MarkChip className={CASE}>{t('solve.stage.skip')}</MarkChip>;
  if (isPlainCase(met)) {
    const name = stageCaseName(met);
    const { lettered, set, letter } = plainShortNames(met);
    return (
      <span data-ui="SolveStages.plainCase" translate="no" title={name} className="group/case inline-flex">
        <MarkChip className={CASE}>
          <span className="sr-only">{name}</span>
          <span aria-hidden className="hidden group-data-[case=whole]/case:inline">{name}</span>
          <span aria-hidden className="group-data-[case]/case:hidden">{set}</span>
          <span aria-hidden className="hidden group-data-[case=lettered]/case:inline">{lettered}</span>
          <span aria-hidden className="hidden group-data-[case=letter]/case:inline">{letter}</span>
        </MarkChip>
      </span>
    );
  }
  return <LinkChip href={stageCaseHref(met)} className={place}>{stageCaseName(met)}</LinkChip>;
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
// row). F2L4, OLL, PLL and CMLL have a badge beside their names with the case the
// solve met (stage-case.ts), a last layer done at once its ZBLL's name in
// place of the OLL's, a cross with pairs in it XCross, F2L1 to F2L3 too when their pair stood as one
// (Stuck when it stood as none, a piece of it in another slot);
// each F2L pair has the two colours of its slot as a line under its name
// (stage-colours.ts); the cross's colour is the figures' above, not here. With `onPlay`, a play button before each
// stage's moves plays them on the cube from where the stage began, and
// stops it while that stage (`playing`) plays. The same on a result and on
// the solve's page in the records (the share image draws the same table,
// lib/share-image/card.tsx, without it); nothing without a cube. With
// `onOptimal`, the stages in `optimal` (the cross, the pairs, OLL and PLL)
// have a hint mark (HintMark) at the right end of their moves' line that opens their
// shortest moves (StageOptimal.tsx). Recognition's share of
// the whole sits at the right of the head (RecogShare). With `made` (where
// the replay's cube is), each stage's moves are marked as a scramble's on a
// cube (Tokens): those the cube has passed dimmed, the next to make
// underlined; a stage not in `made` is not reached yet and left plain.
export function SolveStages({ record, current = null, onPick, playing = null, onPlay, made, optimal, onOptimal, optimalWaiting = null, optimalFewest, className = '' }: {
  record: SolveRecord;
  /** The stages whose shortest moves can be shown (the cross, the pairs that were made, OLL and PLL of a case), with `onOptimal`. */
  optimal?: ReadonlySet<SolveStage>;
  onOptimal?: (stage: SolveStage) => void;
  /** A stage whose hint mark was pressed before its answer was in: the loader in its box. */
  optimalWaiting?: SolveStage | null;
  /** Per stage, the fewest moves it could have taken, once worked out. */
  optimalFewest?: Partial<Record<SolveStage, number>>;
  /** Per stage, how many of its moves the cube has made (its count: all made). */
  made?: Partial<Record<SolveStage, number>>;
  current?: SolveStage | null;
  onPick?: (stage: SolveStage) => void;
  playing?: SolveStage | null;
  onPlay?: (stage: SolveStage) => void;
  className?: string;
}) {
  const { t, tn } = useT();
  const stages = useMemo(() => modeRecordStages(record) ?? [], [record]);
  const cases = useMemo(() => recordStageCases(record), [record]);
  const stuck = useMemo(() => recordStuckPairs(record), [record]);
  const colours = useMemo(() => recordStageColours(record), [record]);
  // OLL and PLL read against their case's algorithms, and their slips.
  const lastLayer = useMemo(() => recordLastLayer(record), [record]);
  // Recognition's share in the head; none for a DNF or a solve with no recognition.
  const split = useMemo(() => (record.penalty === 'dnf' ? null : recogExec(stages)), [record.penalty, stages]);
  const fit = useStagesFit(record);
  // A result judged: its standing-out figures coloured and tagged Best, Fast or Slow (SolveEvaluation).
  const evaluation = useContext(StageEvaluationContext);
  // The stickers pop in top to bottom: the recognition share's first, then the table's row by row, left to right.
  const tagOrder = useMemo(() => {
    const at = (m: JudgedMark) => stages.findIndex((s) => s.stage === m.stage) * 3 + COLUMN_ORDER[m.measure];
    return [...evaluation.stages].sort((a, b) => at(a) - at(b));
  }, [evaluation.stages, stages]);
  const judged = (stage: SolveStage, measure: StageMeasure, figure: string): ReactNode => {
    const mark = stageMarkOf(evaluation, stage, measure);
    if (!mark) return figure;
    const kind = mark.tone === 'bad' ? 'slow' : mark.best ? 'best' : 'fast';
    return (
      <span data-ui="SolveStages.judged" className={`relative z-[1] inline-block ${mark.tone === 'good' ? GOOD_TEXT : NOTICE_TEXT} font-semibold`}>
        {figure}
        <StageTag kind={kind} index={tagOrder.indexOf(mark) + (evaluation.recogShare ? 1 : 0)} />
      </span>
    );
  };
  if (stages.length === 0) return null;
  return (
    <Panel title={t('solve.stage.section')} icon={STAGES_ICON} aside={split && <RecogShare split={split} low={evaluation.recogShare} />} className={`w-full ${STAGES_PANEL} ${className}`}>
      {/*
        A wide table scrolls sideways, never up and down: a box that scrolls
        one way scrolls the other too, and a vertical range, however small
        (the last row's play reaching past it on a touch screen), takes a
        finger's vertical drag from the page on iOS. The room below holds
        that reach, and the hidden overflow keeps the box from ever having one.
      */}
      <div ref={fit} className={`${BOX} -mb-item pb-item`}>
        <div data-ui="SolveStages" role="table" aria-label={t('solve.stage.section')} className={TABLE}>
          <div role="row" className={`${ROW} -mx-item border-b border-zinc-200 px-item pb-pair dark:border-zinc-800`}>
            {/* The panel's name says what the rows are; the column keeps its name for screen readers. */}
            <span role="columnheader" className="col-span-2"><span className="sr-only">{t('solve.stage.title')}</span></span>
            <span role="columnheader" className={`${HEAD} text-body`}>{t('solve.time')}</span>
            <span role="columnheader" className={`${HEAD} ${MUTED} ${MOVES}`}>{t('solve.moves')}</span>
            <span role="columnheader" className={`${HEAD} ${MUTED}`}>TPS</span>
            <span role="columnheader" className={`${HEAD} ${MUTED}`}>{t('solve.stage.recognition')}</span>
            <span role="columnheader" className={`${HEAD} ${MUTED} ${LAST}`}>{t('solve.stage.execution')}</span>
          </div>
          {/* Straight rules between the rows, as long and in the same colour as the head's. */}
          <div role="rowgroup" className={`${ROW} divide-y divide-zinc-200 dark:divide-zinc-800`}>
            {stages.map((stage) => {
              const tone = stage.skipped ? 'text-zinc-400 dark:text-zinc-500' : 'text-body';
              // The stage the cube is in has the fill a row has under the pointer.
              const marked = !!onPick && stage.stage === current;
              const name = t(STAGE_LABEL[stage.stage]);
              const met = isCaseStage(stage.stage) ? cases[stage.stage] : undefined;
              // A row with its moves under its figures: two lines or more.
              const lines = !stage.skipped && !!stage.notation;
              // A pair's slot, or a Roux block's side and bottom, under its name.
              const slot = !stage.skipped && stage.stage !== 'cross' && colours[stage.stage]?.length === 2 ? colours[stage.stage] : undefined;
              return (
                <div key={stage.stage} role="row" data-press-face={onPick ? '' : undefined}
                  className={`${ROW} relative -mx-item min-h-10 px-item pt-item pb-pair text-left ${tone} ${onPick ? 'transition-colors hover:bg-white dark:hover:bg-zinc-800/60' : ''} ${marked ? 'bg-white dark:bg-zinc-800/60' : ''}`}>
                  {/*
                    The stage's colour in the row's margin, so the name has the column to itself:
                    down the row's every line, its moves' too (wrapped or not), the row's padding
                    above and below it, so the next stage's starts apart; a row of one line, as tall as its name.
                  */}
                  <StageMark stage={stage.stage} faint={stage.skipped} tall={!!lines}
                    className={`absolute left-0 ${lines ? 'inset-y-1.5' : 'top-1/2 -translate-y-1/2'}`} />
                  {/* The name and what goes beside it in columns of their own, so every badge starts at one place. */}
                  <span role="rowheader" className={`col-span-2 grid grid-cols-subgrid items-center ${NAME}`}>
                    <span className={`flex items-center ${NAME_ROOM}`}>
                      {onPick ? (
                        // The name takes the press for the whole row (stretched over it), so the badge beside it can be pressed on its own.
                        <button type="button" data-press-up aria-current={marked || undefined} onClick={() => { if (!marked) selectionHaptic(); onPick(stage.stage); }}
                          className="text-left outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-emerald-600">
                          <StageName name={name} slot={slot} />
                        </button>
                      ) : <StageName name={name} slot={slot} />}
                    </span>
                    {/* A stage skipped in the table has its SKIP chip already. */}
                    <span className="flex min-w-0 items-center gap-pair">
                      {!stage.skipped && met && <CaseBadge met={met} />}
                      {/* A pair that stood as no case: a piece of it in another slot. The word is the same in every language. */}
                      {!stage.skipped && !met && stuck.has(stage.stage) && <MarkChip className={CASE}>{STUCK}</MarkChip>}
                    </span>
                  </span>
                  {stage.skipped ? (
                    // One chip where the figures start, in place of them all.
                    <span role="cell" aria-colspan={5} className="col-span-5 flex">
                      <MarkChip>{t('solve.stage.skip')}</MarkChip>
                    </span>
                  ) : (
                    <>
                      <span role="cell" className={TIME}>{judged(stage.stage, 'time', formatStageTime(stage.ms))}</span>
                      <span role="cell" className={`${NUM} ${MOVES}`}>{stage.moves}</span>
                      <span role="cell" className={NUM}>{judged(stage.stage, 'tps', formatTps(stage.tps))}</span>
                      <span role="cell" className={NUM}>{judged(stage.stage, 'recog', formatStageTime(stage.recognitionMs))}</span>
                      <span role="cell" className={`${NUM} ${LAST}`}>{formatStageTime(stage.executionMs)}</span>
                      {stage.notation && (() => {
                        const read = stage.stage === 'oll' || stage.stage === 'pll' || stage.stage === 'cmll' ? lastLayer[stage.stage] : undefined;
                        const hint = onOptimal && optimal?.has(stage.stage);
                        // One of the case's algorithms: as good as the shortest (a check).
                        const fewer = read?.algorithm ? 0 : optimalFewest?.[stage.stage] === undefined ? null : stage.moves - optimalFewest[stage.stage]!;
                        return (
                        <span data-ui="SolveStages.moves" translate="no" role="cell" aria-colspan={6} className={`${NOTATION} flex items-start gap-pair`}>
                          {onPlay && (
                            <button type="button" data-ui="SolveStages.play" onClick={() => onPlay(stage.stage)} aria-pressed={stage.stage === playing}
                              aria-label={`${t(stage.stage === playing ? 'solve.stage.stop' : 'solve.stage.play')}: ${name}`}
                              title={t(stage.stage === playing ? 'solve.stage.stop' : 'solve.stage.play')} className={PLAY}>
                              {stage.stage === playing ? <StopIcon className="size-3.5" /> : <PlayIcon className="size-3.5" />}
                            </button>
                          )}
                          <span className="min-w-0 flex-1 max-[375px]:text-pretty group-data-[fit]/stages:text-pretty"><StageMoves notation={stage.notation} done={made?.[stage.stage] ?? null} slips={read?.marks} /></span>
                          {(hint || read?.slipped) && (
                            // At the line's right end, its room kept from the first frame for the widest it grows to ("12"), so the moves never wrap again as its count comes in; a slip's mark before the hint mark.
                            <span className="-my-px flex min-w-11 shrink-0 items-center justify-end gap-pair">
                              {read?.slipped && <SlipMark />}
                              {hint && (
                                <HintMark waiting={optimalWaiting === stage.stage} fewer={fewer} onClick={() => onOptimal!(stage.stage)}
                                  label={`${t('solve.stageOptimal.open')}: ${name}${fewer === null ? '' : `, ${fewer > 0 ? tn('solve.stageOptimal.more', fewer)
                                    : t(read?.algorithm ? 'solve.stageOptimal.matched' : 'solve.stageOptimal.shortest')}`}`} />
                              )}
                            </span>
                          )}
                        </span>
                        );
                      })()}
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
