'use client';

import { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useDevMode } from '@/hooks/useDevMode';
import { useT } from '@/hooks/useT';
import { getEvalPreviewServerSnapshot, getEvalPreviewSnapshot, subscribeEvalPreview } from '@/lib/dev-mode/dev-mode-settings';
import type { SolveStage } from '@/lib/solve/cfop-split';
import type { SolveRecord } from '@/lib/solve/solve-record';
import {
  evaluateSolve, EVALUATION_LOOK, NO_EVALUATION, STAGE_TAG_LOOK, placingPercent, previewEvaluation,
  type Average, type PlacingEnd, type Placing, type SolveEvaluation, type StageMark, type StageMeasure, type TimeJudgement, type TimeLook,
} from '@/lib/solve/solve-evaluation';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import type { EvaluationPreview } from '@/lib/dev-mode/dev-mode-settings';
import { STAGE_LABEL } from './SolveStages';

// A result judged against the solver's recent solves (solve-evaluation.ts),
// developer mode only for now: the time sparkles as it first shows (and a
// personal best bursts into confetti), then keeps a small mark; a best
// time, ao5, ao12, moves or TPS has a green Best tag on its corner; the
// stages' standing-out figures are coloured and tagged Best, Fast or Slow
// (and a low recognition share Fast). A press (or the pointer over it, or focus) on a
// marked figure gives its reason in one line (ReasonTip). The ao5 / ao12
// line under the time takes the PB chip's place.

/** The app's green for a figure that did well, and orange (not red: red marks a Mistake) for one that did not. */
export const GOOD_TEXT = 'text-emerald-600 dark:text-emerald-400';
export const BAD_TEXT = 'text-orange-600 dark:text-orange-400';

/**
 * Whether results are judged here: developer mode on. A result with no
 * history (a shared solve's page) is never judged, whatever this says.
 */
export function useEvaluationOn(): boolean {
  return useDevMode().active;
}

/**
 * `record` (as shown) judged against `history` (its kind's solves as shown,
 * newest first); nothing without a history or outside developer mode. The
 * preview chosen in developer mode is put on it.
 */
export function useSolveEvaluation(record: SolveRecord, history: readonly SolveRecord[] | undefined): SolveEvaluation | null {
  const on = useEvaluationOn();
  const preview = useEvalPreview();
  return useMemo(() => {
    if (!on || !history) return null;
    return previewEvaluation(evaluateSolve(history, record), record, preview);
  }, [on, history, record, preview]);
}

/** The preview chosen in developer mode ('none' on the server). */
export const useEvalPreview = (): EvaluationPreview =>
  useSyncExternalStore(subscribeEvalPreview, getEvalPreviewSnapshot, getEvalPreviewServerSnapshot);

/** The result's evaluation, for what is drawn under the time: its figures' Best tags (SolveFigures) and the stages table (SolveStages). */
export const StageEvaluationContext = createContext<SolveEvaluation>(NO_EVALUATION);

/**
 * Whether the result's marks play their moment as they come: as a result
 * first shows, or on a record's page while a preview is chosen. Each mark
 * reads it as it first appears, so one reopened later is drawn still.
 */
export const EvaluationFreshContext = createContext(false);

/** The one-line reasons, written in the user's language; the figures' names stay English. */
export function useReasons() {
  const { t } = useT();
  const END_KEY = { fastest: 'solve.eval.fastest', slowest: 'solve.eval.slowest', highest: 'solve.eval.highest', lowest: 'solve.eval.lowest' } as const;
  const placing = (p: Placing, end: PlacingEnd) => t(END_KEY[end], { rank: p.rank, of: p.of });
  const MEASURE: Record<StageMeasure, string> = { time: t('solve.time'), tps: 'TPS', recog: t('solve.stage.recognition') };
  return {
    time: (judgement: TimeJudgement) => (judgement.look === 'best' ? t('solve.eval.pb')
      : t('solve.eval.rank', { rank: judgement.rank, of: judgement.of, pct: placingPercent(judgement) })),
    stage: (mark: StageMark) => t('solve.eval.stage', {
      stage: t(STAGE_LABEL[mark.stage]), measure: MEASURE[mark.measure],
      placing: mark.best ? t(mark.end === 'highest' ? 'solve.eval.bestHighest' : 'solve.eval.bestFastest') : placing(mark, mark.end),
    }),
    recogShare: (p: Placing) => t('solve.eval.measure', { measure: t('solve.stage.recognition'), placing: placing(p, 'lowest') }),
    /** A best figure (ao5, ao12, Moves, TPS), with the best before it as written. */
    figureBest: (figure: string, previous: string) => t('solve.eval.figureBest', { figure, previous }),
  };
}

/** A stage figure's mark, if it has one. */
export function stageMarkOf(evaluation: SolveEvaluation, stage: SolveStage, measure: StageMeasure): StageMark | undefined {
  return evaluation.stages.find((m) => m.stage === stage && m.measure === measure);
}

/**
 * A dotted line under a value that gives a reason when pressed (as an
 * abbreviation's), in the value's own colour: the result screens show what
 * can be pressed by its shape. `DOTTED_LG` is the big time's, thicker.
 */
export const DOTTED = "after:pointer-events-none after:absolute after:inset-x-0 after:-bottom-[2px] after:border-b-[1.5px] after:border-dotted after:border-current after:content-['']";
const DOTTED_LG = "after:pointer-events-none after:absolute after:inset-x-[0.04em] after:bottom-[-0.04em] after:border-b-2 after:border-dotted after:border-current after:opacity-60 after:content-['']";

/**
 * A figure that gives its reason in one line, a dotted line under it
 * (`dotted`; none where the line goes under a part of it, RecogShare): on a press (again, or a
 * press anywhere else, closes it), while the pointer is over it, or while
 * it has the keyboard's focus. The line floats over the page next to it
 * (above when there is no room below), kept within the window, so nothing
 * moves; scrolling closes it.
 */
export function ReasonTip({ reason, children, className = '', ui, dotted = DOTTED }: { reason: string; children: ReactNode; className?: string; ui?: string; dotted?: string }) {
  const [pinned, setPinned] = useState(false);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const id = useId();
  const open = pinned || hover || focus;
  useEffect(() => {
    if (!open) return;
    const close = () => { setPinned(false); setHover(false); setFocus(false); };
    const down = (event: PointerEvent) => { if (!anchor.current?.contains(event.target as Node)) close(); };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);
  return (
    <span ref={anchor} data-ui={ui} role="button" tabIndex={0} aria-describedby={open ? id : undefined} aria-expanded={open}
      onClick={() => setPinned((was) => !was)}
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHover(true); }}
      onPointerLeave={(event) => { if (event.pointerType === 'mouse') setHover(false); }}
      onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) setFocus(true); }}
      onBlur={() => { setFocus(false); setPinned(false); }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') { setPinned(false); setFocus(false); }
        if (event.key === 'Enter') setPinned((was) => !was);
      }}
      className={`press-none relative cursor-help outline-none ${dotted} focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${className}`}>
      {children}
      {open && <TipLine id={id} anchor={anchor} text={reason} />}
    </span>
  );
}

const TIP_GAP = 6;
const TIP_MARGIN = 8;

/** The reason's line, in the page's top layer, placed by its anchor. */
function TipLine({ id, anchor, text }: { id: string; anchor: RefObject<HTMLSpanElement | null>; text: string }) {
  const line = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const box = line.current;
    const at = anchor.current?.getBoundingClientRect();
    if (!box || !at) return;
    const { width, height } = box.getBoundingClientRect();
    const room = document.documentElement.clientWidth;
    const left = Math.min(Math.max(TIP_MARGIN, at.left + at.width / 2 - width / 2), room - TIP_MARGIN - width);
    const below = at.bottom + TIP_GAP + height <= window.innerHeight - TIP_MARGIN;
    box.style.left = `${left}px`;
    box.style.top = `${below ? at.bottom + TIP_GAP : at.top - TIP_GAP - height}px`;
    box.style.visibility = 'visible';
  });
  return createPortal(
    <span ref={line} id={id} role="tooltip" data-ui="ReasonTip"
      className="invisible fixed top-0 left-0 z-50 w-max max-w-[min(20rem,calc(100vw-1rem))] rounded-md bg-zinc-900 px-2 py-1 text-xs leading-4 font-medium text-white shadow-md dark:bg-zinc-100 dark:text-zinc-900">
      {text}
    </span>,
    document.body,
  );
}

/** A four-point star: gold, its heart white. */
function Sparkle({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={`eval-sparkle pointer-events-none absolute ${className}`} style={style}>
      <path d="M12 0C12.9 7.6 16.4 11.1 24 12 16.4 12.9 12.9 16.4 12 24 11.1 16.4 7.6 12.9 0 12 7.6 11.1 11.1 7.6 12 0Z" fill="currentColor" />
      <path d="M12 6.5C12.4 10.2 13.8 11.6 17.5 12 13.8 12.4 12.4 13.8 12 17.5 11.6 13.8 10.2 12.4 6.5 12 10.2 11.6 11.6 10.2 12 6.5Z" fill="#fff" />
    </svg>
  );
}

/**
 * Where the moment's sparkles twinkle, in the digits' box (x and y in %,
 * size in em of the digits): the first three on the digits (the best
 * quarter's), the rest around them.
 */
const SPARKLES = [
  { x: 18, y: 20, size: 0.56 },
  { x: 62, y: 76, size: 0.46 },
  { x: 88, y: 14, size: 0.42 },
  { x: -7, y: 68, size: 0.38 },
  { x: 46, y: -18, size: 0.48 },
  { x: 106, y: 86, size: 0.36 },
] as const;

const LOOK_MS: Record<TimeLook, number> = { good: EVALUATION_LOOK.goodMs, great: EVALUATION_LOOK.greatMs, best: EVALUATION_LOOK.bestMs };
const LOOK_SPARKLES: Record<TimeLook, number> = { good: EVALUATION_LOOK.goodSparkles, great: EVALUATION_LOOK.greatSparkles, best: EVALUATION_LOOK.bestSparkles };

/** When a small value's Best tag pops in: after the time's moment. */
export const smallTagDelay = (look: TimeLook | undefined) => EVALUATION_LOOK.leadMs + (look ? LOOK_MS[look] * 0.75 : 0);

/** When the stages' `index`th sticker pops in (top to bottom): after the small values', one after another. */
export const stageTagDelay = (look: TimeLook | undefined, index: number) =>
  smallTagDelay(look) + STAGE_TAG_LOOK.afterMs + index * STAGE_TAG_LOOK.staggerMs;

/**
 * A stages table's sticker (or the recognition share's), popping in as the
 * result first shows (EvaluationFreshContext), else simply there.
 */
export function StageTag({ kind, index }: { kind: ValueTagKind; index: number }) {
  const fresh = useContext(EvaluationFreshContext);
  const evaluation = useContext(StageEvaluationContext);
  const [pop] = useState(fresh);
  return <ValueTag kind={kind} size="xs" pop={pop} delay={stageTagDelay(evaluation.time?.look, index)} />;
}

/** The cube's colours, for a personal best's confetti (white outlined, so it shows on a light page). */
const CONFETTI_COLOURS = ['#e11d48', '#2563eb', '#facc15', '#16a34a', '#f97316', '#ffffff'] as const;

/** The confetti's pieces, the same every time: where each flies (a share of the spread), how it turns and falls. */
const CONFETTI = (() => {
  let seed = 20261217;
  const random = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return Array.from({ length: EVALUATION_LOOK.confetti }, (_, i) => {
    // Mostly up and out to the sides, a few a little down.
    const angle = -Math.PI / 2 + (random() - 0.5) * Math.PI * 1.35;
    const reach = 0.55 + 0.45 * random();
    const square = i % 4 === 0;
    return {
      fx: Math.cos(angle) * reach,
      dy: Math.sin(angle) * reach * EVALUATION_LOOK.confettiRisePx,
      fall: 40 + random() * 60,
      rot: (random() - 0.5) * 900,
      w: square ? 9 : 7 + random() * 3,
      h: square ? 9 : 12 + random() * 4,
      colour: CONFETTI_COLOURS[i % CONFETTI_COLOURS.length],
      delay: random() * 90,
    };
  });
})();

/**
 * The time's moment as the result first shows: a glint across the digits
 * (`copy`, the digits again, the band clipped to their shapes), sparkles
 * twinkling on them (around them too in the best tenth), and a personal
 * best's confetti bursting from them. Drawn over the digits, taking no
 * room; none with Reduce Motion (globals.css).
 */
function TimeMoment({ look, copy }: { look: TimeLook; copy: ReactNode }) {
  const lead = EVALUATION_LOOK.leadMs;
  const ms = LOOK_MS[look];
  const sparkles = SPARKLES.slice(0, LOOK_SPARKLES[look]);
  const twinkle = EVALUATION_LOOK.twinkleMs;
  const step = sparkles.length > 1 ? (ms - twinkle) / (sparkles.length - 1) : 0;
  return (
    <span aria-hidden data-ui="ResultTime.moment" data-look={look} className="eval-moment pointer-events-none absolute inset-0">
      <span className="eval-glint absolute inset-0" style={{ animationDelay: `${lead}ms`, animationDuration: `${EVALUATION_LOOK.glintMs}ms` }}>{copy}</span>
      {sparkles.map((s, i) => (
        <Sparkle key={i} style={{
          left: `${s.x}%`, top: `${s.y}%`, width: `${s.size}em`, height: `${s.size}em`, margin: `-${s.size / 2}em 0 0 -${s.size / 2}em`,
          animationDelay: `${lead + 120 + i * step}ms`, animationDuration: `${twinkle}ms`,
        }} />
      ))}
      {look === 'best' && (
        <span data-ui="ResultTime.confetti" className="absolute top-1/2 left-1/2 z-10">
          {CONFETTI.map((c, i) => (
            <span key={i} className="eval-confetti absolute rounded-[2px]" style={{
              width: c.w, height: c.h, margin: `${-c.h / 2}px 0 0 ${-c.w / 2}px`, background: c.colour,
              boxShadow: c.colour === '#ffffff' ? 'inset 0 0 0 1px rgb(161 161 170)' : undefined,
              '--dx': `calc(${c.fx.toFixed(3)} * min(${EVALUATION_LOOK.confettiSpreadPx}px, 46vw))`,
              '--dy': `${c.dy.toFixed(1)}px`, '--fall': `${c.fall.toFixed(1)}px`, '--rot': `${c.rot.toFixed(0)}deg`,
              animationDelay: `${lead + c.delay}ms`, animationDuration: `${EVALUATION_LOOK.confettiMs}ms`,
            } as CSSProperties} />
          ))}
        </span>
      )}
    </span>
  );
}

/** A value's sticker: a best (filled green), a fast stage figure (light green) or a slow one (light orange). */
export type ValueTagKind = 'best' | 'fast' | 'slow';

const TAG_FILL: Record<ValueTagKind, string> = {
  best: 'text-white shadow-sm bg-emerald-600 dark:bg-emerald-500',
  fast: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  slow: 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300',
};
/** The words, English in every language (as Stuck and Mistake). */
const TAG_WORD: Record<ValueTagKind, string> = { best: 'Best', fast: 'Fast', slow: 'Slow' };
const TAG_UI: Record<ValueTagKind, string> = { best: 'BestTag', fast: 'FastTag', slow: 'SlowTag' };

/**
 * A value's sticker, set on its upper right corner (over it a little,
 * taking no room): `lg` on the result's time, `sm` on a small value (ao5,
 * ao12, Moves, TPS), `xs` on a stages table's figure, smaller on the
 * narrowest phones. It pops in after `delay` when `pop`, else is simply there.
 */
export function ValueTag({ kind, size, pop, delay = 0 }: { kind: ValueTagKind; size: 'lg' | 'sm' | 'xs'; pop: boolean; delay?: number }) {
  const shape = size === 'lg'
    ? 'top-0 right-0 translate-x-[42%] -translate-y-[58%] rounded-md px-1.5 py-[3px] text-[13px] leading-none sm:text-[15px] tracking-wide'
    : size === 'sm'
      ? 'top-0 right-0 translate-x-[40%] -translate-y-[85%] rounded px-1 py-px text-[9px] leading-none tracking-wide'
      : 'right-0 bottom-0 translate-x-[30%] rounded-[3px] px-1 h-[9px] text-[9px] leading-[9px] tracking-wide '
        // A size smaller on the narrowest phones, as the table's figures are.
        + 'max-[360px]:h-[8px] max-[360px]:px-[3px] max-[360px]:text-[8px] max-[360px]:leading-[8px] '
        + 'group-data-[fit=2]/stages:h-[8px] group-data-[fit=2]/stages:px-[3px] group-data-[fit=2]/stages:text-[8px] group-data-[fit=2]/stages:leading-[8px]';
  const tag = (
    <span translate="no" data-ui={TAG_UI[kind]}
      className={`pointer-events-none absolute z-10 font-sans font-bold whitespace-nowrap ${TAG_FILL[kind]} ${shape} ${pop ? 'eval-pop' : ''}`}
      style={pop ? { animationDelay: `${delay}ms` } : undefined}>
      {TAG_WORD[kind]}
    </span>
  );
  // A stages table's row has little room above its figures (6 px or so): the tag stands on the digits' tops, a
  // little over a quarter of the figure's own size below its line's top, not on the line's, so it stays within its row.
  if (size === 'xs') {
    return <span className="pointer-events-none absolute top-[0.3em] right-0 h-0 w-full max-[360px]:top-[0.25em] group-data-[fit=2]/stages:top-[0.25em]">{tag}</span>;
  }
  return tag;
}

/** The green Best tag. */
export const BestTag = (props: { size: 'lg' | 'sm'; pop: boolean; delay?: number }) => <ValueTag kind="best" {...props} />;

/**
 * The result's time as judged: its moment once as the result first shows
 * (`fresh`; TimeMoment), then what it keeps: one small sparkle at the
 * digits' upper right in the best quarter, two in the best tenth, the Best
 * tag for a personal best. `copy` is the digits again, for the glint.
 */
export function JudgedTime({ judgement, fresh, copy, children }: { judgement: TimeJudgement | null; fresh: boolean; copy: ReactNode; children: ReactNode }) {
  if (!judgement) return children;
  return <Judged judgement={judgement} fresh={fresh} copy={copy}>{children}</Judged>;
}

function Judged({ judgement, fresh, copy, children }: { judgement: TimeJudgement; fresh: boolean; copy: ReactNode; children: ReactNode }) {
  const reasons = useReasons();
  // The moment once, as the judgement first shows: a record reopened has its marks only.
  const [play] = useState(fresh);
  // While it plays, the time is drawn over what is around it (the cube kept in view above), so the confetti is seen.
  const [over, setOver] = useState(play);
  useEffect(() => {
    if (!over) return;
    const done = setTimeout(() => setOver(false), EVALUATION_LOOK.leadMs + Math.max(EVALUATION_LOOK.greatMs, EVALUATION_LOOK.confettiMs) + 200);
    return () => clearTimeout(done);
  }, [over]);
  const { look } = judgement;
  const marks = look === 'best' ? 0 : look === 'great' ? EVALUATION_LOOK.greatMarks : EVALUATION_LOOK.goodMarks;
  const after = EVALUATION_LOOK.leadMs + LOOK_MS[look];
  return (
    <ReasonTip reason={reasons.time(judgement)} ui="ResultTime.judged" dotted={DOTTED_LG} className={`relative isolate inline-flex ${over ? 'z-[3]' : ''}`}>
      {children}
      {Array.from({ length: marks }, (_, i) => (
        <Sparkle key={i} className={`eval-mark ${play ? 'eval-mark-in' : ''} ${i === 0 ? 'top-[-0.12em] right-[-0.3em] size-[0.3em]' : 'top-[0.16em] right-[-0.5em] size-[0.19em]'}`}
          style={play ? { animationDelay: `${after - 200 + i * 120}ms` } : undefined} />
      ))}
      {look === 'best' && <BestTag size="lg" pop={play} delay={EVALUATION_LOOK.leadMs + 150} />}
      {play && <TimeMoment look={look} copy={copy} />}
    </ReasonTip>
  );
}

/**
 * A small value with a Best tag (ao5, ao12, Moves, TPS), giving its reason
 * on a press. It pops in after the time's moment when the result is fresh.
 */
export function BestValue({ reason, ui, className = '', children }: { reason: string; ui: string; className?: string; children: ReactNode }) {
  const fresh = useContext(EvaluationFreshContext);
  const evaluation = useContext(StageEvaluationContext);
  const [pop] = useState(fresh);
  return (
    <ReasonTip reason={reason} ui={ui} className={`relative isolate inline-flex ${className}`}>
      {children}
      <BestTag size="sm" pop={pop} delay={smallTagDelay(evaluation.time?.look)} />
    </ReasonTip>
  );
}

/**
 * The averages as of the solve, in the line under the time: "ao5 17.512
 * ao12 18.034", small and muted, each once there are enough solves; a
 * personal best's with its Best tag.
 */
export function AverageLine({ ao5, ao12 }: { ao5: Average | null; ao12: Average | null }) {
  const reasons = useReasons();
  const items = [['ao5', ao5], ['ao12', ao12]] as const;
  if (!ao5 && !ao12) return null;
  return (
    <span data-ui="ResultTime.averages" translate="no" className="flex items-baseline gap-4 text-xs">
      {items.map(([name, average]) => {
        if (!average) return null;
        const value = (
          <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">{formatSolveTime(average.ms, { average: true })}</span>
        );
        return (
          <span key={name} className="flex items-baseline gap-1">
            <span className="font-medium text-zinc-400 dark:text-zinc-500">{name}</span>
            {average.best ? (
              <BestValue ui={`ResultTime.${name}Best`} className="text-zinc-500 dark:text-zinc-400"
                reason={reasons.figureBest(name, average.previous === null ? '-' : formatSolveTime(average.previous, { average: true }))}>
                {value}
              </BestValue>
            ) : value}
          </span>
        );
      })}
    </span>
  );
}
