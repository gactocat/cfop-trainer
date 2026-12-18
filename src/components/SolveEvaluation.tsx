'use client';

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import {
  getEvalPreviewServerSnapshot, getEvalPreviewSnapshot, getTimeMomentServerSnapshot, getTimeMomentSnapshot, subscribeEvalPreview, subscribeTimeMoment,
  type TimeMomentStyle,
} from '@/lib/dev-mode/dev-mode-settings';
import type { SolveStage } from '@/lib/solve/cfop-split';
import type { SolveRecord } from '@/lib/solve/solve-record';
import {
  evaluateSolve, EVALUATION_LOOK, NO_EVALUATION, STAGE_TAG_LOOK, previewEvaluation,
  type Average, type SolveEvaluation, type StageMark, type StageMeasure, type TimeJudgement, type TimeLook,
} from '@/lib/solve/solve-evaluation';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import type { EvaluationPreview } from '@/lib/dev-mode/dev-mode-settings';

// A result judged against the solver's recent solves (solve-evaluation.ts):
// the time sparkles as it first shows (and a personal best bursts into
// confetti), then keeps a small mark; a best time, ao5, ao12, moves or TPS
// has a green Best tag on its corner; the stages' standing-out figures are
// coloured and tagged Best, Fast or Slow (and a low recognition share
// Fast). The ao5 / ao12 line sits under the time. The figures are not
// pressed: their tags say what stood out. Developer mode can try another
// look for the time's moment (TimeMomentStyle: a sheen, a glow or a colour
// wash on the whole time, nothing kept beside it).

/** The app's green for a figure that did well, and orange (not red: red marks a Mistake) for one that did not. */
export const GOOD_TEXT = 'text-emerald-600 dark:text-emerald-400';
export const BAD_TEXT = 'text-orange-600 dark:text-orange-400';

/**
 * `record` (as shown) judged against `history` (its kind's solves as shown,
 * newest first); nothing without a history (a shared solve's page). Its
 * Best tags as of `asOf` (evaluateSolve). The preview chosen in developer
 * mode is put on it while developer mode is on.
 */
export function useSolveEvaluation(record: SolveRecord, history: readonly SolveRecord[] | undefined, asOf: 'then' | 'now' = 'then'): SolveEvaluation | null {
  const preview = useEvalPreview();
  return useMemo(() => {
    if (!history) return null;
    return previewEvaluation(evaluateSolve(history, record, asOf), record, preview);
  }, [history, record, preview, asOf]);
}

/** The preview chosen in developer mode ('none' on the server). */
export function useEvalPreview(): EvaluationPreview {
  const preview = useSyncExternalStore(subscribeEvalPreview, getEvalPreviewSnapshot, getEvalPreviewServerSnapshot);
  // A preview left chosen stays in this browser; it applies only while developer mode is on.
  return useDevMode().active ? preview : 'none';
}

/** How the time plays its moment: the style on trial in developer mode, else the sparkles. */
function useTimeMomentStyle(): TimeMomentStyle {
  const style = useSyncExternalStore(subscribeTimeMoment, getTimeMomentSnapshot, getTimeMomentServerSnapshot);
  return useDevMode().active ? style : 'sparkles';
}

/** The result's evaluation, for what is drawn under the time: its figures' Best tags (SolveFigures) and the stages table (SolveStages). */
export const StageEvaluationContext = createContext<SolveEvaluation>(NO_EVALUATION);

/**
 * Whether the result's marks play their moment as they come: as a result
 * first shows, or on a record's page while a preview is chosen. Each mark
 * reads it as it first appears, so one reopened later is drawn still.
 */
export const EvaluationFreshContext = createContext(false);

/**
 * Whether a mark plays its moment: fresh as it first appears, or once the
 * result turns fresh while it is there (a preview that applies only once
 * developer mode is known). A mark that has played stays so.
 */
function usePlayed(fresh: boolean): boolean {
  const [played, setPlayed] = useState(fresh);
  if (fresh && !played) setPlayed(true);
  return played;
}

/** A stage figure's mark, if it has one. */
export function stageMarkOf(evaluation: SolveEvaluation, stage: SolveStage, measure: StageMeasure): StageMark | undefined {
  return evaluation.stages.find((m) => m.stage === stage && m.measure === measure);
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
  const evaluation = useContext(StageEvaluationContext);
  const pop = usePlayed(useContext(EvaluationFreshContext));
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
      {look === 'best' && <Confetti />}
    </span>
  );
}

/** A personal best's confetti, bursting from the digits' middle. */
function Confetti() {
  const lead = EVALUATION_LOOK.leadMs;
  return (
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
  );
}

/** How long each style's moment on the whole time lasts, after the lead. */
const WHOLE_MS: Record<Exclude<TimeMomentStyle, 'sparkles'>, number> = {
  sheen: EVALUATION_LOOK.sheenMs, glow: EVALUATION_LOOK.glowMs, wash: EVALUATION_LOOK.washMs,
};

/**
 * The time's moment on trial (TimeMomentStyle) on the whole time, once,
 * calm, then plain again, nothing kept beside it: the digits themselves
 * lit by a band of light passing (a sheen), lifted a little in a glow, or
 * washed by a colour flowing through them. Gold for a personal best,
 * green otherwise, a little stronger the better the time (globals.css).
 * The look is taken off once it has played, so the replay's clock has its
 * own colours again. None with Reduce Motion.
 */
function WholeTime({ look, style, children }: { look: TimeLook; style: Exclude<TimeMomentStyle, 'sparkles'>; children: ReactNode }) {
  const [done, setDone] = useState(false);
  if (done) return children;
  return (
    <span data-ui="ResultTime.whole" data-look={look} className={`eval-${style} inline-flex`}
      style={{ animationDelay: `${EVALUATION_LOOK.leadMs}ms`, animationDuration: `${WHOLE_MS[style]}ms` }}
      onAnimationEnd={(e) => { if (e.target === e.currentTarget) setDone(true); }}>
      {children}
    </span>
  );
}

/** A sheen's light in the dark theme: the band glowing over white digits (`copy`, the digits again). */
function SheenLight({ copy }: { copy: ReactNode }) {
  return (
    <span aria-hidden className="eval-moment pointer-events-none absolute inset-0">
      <span className="eval-sheen-light absolute inset-0 flex justify-end"
        style={{ animationDelay: `${EVALUATION_LOOK.leadMs}ms`, animationDuration: `${EVALUATION_LOOK.sheenMs}ms` }}>{copy}</span>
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
  // The moment once, as the judgement first shows: a record reopened has its marks only.
  const play = usePlayed(fresh);
  const style = useTimeMomentStyle();
  const whole = style === 'sparkles' ? null : style;
  // While it plays, the time is drawn over what is around it (the cube kept in view above), so the confetti is seen.
  const [played, setPlayed] = useState(false);
  useEffect(() => {
    if (!play) return;
    const done = setTimeout(() => setPlayed(true), EVALUATION_LOOK.leadMs + Math.max(EVALUATION_LOOK.greatMs, EVALUATION_LOOK.confettiMs) + 200);
    return () => clearTimeout(done);
  }, [play]);
  const over = play && !played;
  const { look } = judgement;
  // The whole-time styles keep nothing beside the time: the Best tag says it.
  const marks = whole || look === 'best' ? 0 : look === 'great' ? EVALUATION_LOOK.greatMarks : EVALUATION_LOOK.goodMarks;
  const after = EVALUATION_LOOK.leadMs + LOOK_MS[look];
  return (
    <span data-ui="ResultTime.judged" data-look={look} className={`relative isolate inline-flex ${over ? 'z-[3]' : ''}`}>
      {whole && play ? <WholeTime look={look} style={whole}>{children}</WholeTime> : children}
      {Array.from({ length: marks }, (_, i) => (
        <Sparkle key={i} className={`eval-mark ${play ? 'eval-mark-in' : ''} ${i === 0 ? 'top-[-0.12em] right-[-0.3em] size-[0.3em]' : 'top-[0.16em] right-[-0.5em] size-[0.19em]'}`}
          style={play ? { animationDelay: `${after - 200 + i * 120}ms` } : undefined} />
      ))}
      {look === 'best' && <BestTag size="lg" pop={play} delay={EVALUATION_LOOK.leadMs + 150} />}
      {play && whole === 'sheen' && <SheenLight copy={copy} />}
      {play && (whole ? look === 'best' && <span aria-hidden className="eval-moment pointer-events-none absolute inset-0"><Confetti /></span>
        : <TimeMoment look={look} copy={copy} />)}
    </span>
  );
}

/**
 * A small value with a Best tag (ao5, ao12, Moves, TPS). The tag pops in
 * after the time's moment when the result is fresh.
 */
export function BestValue({ ui, className = '', children }: { ui: string; className?: string; children: ReactNode }) {
  const evaluation = useContext(StageEvaluationContext);
  const pop = usePlayed(useContext(EvaluationFreshContext));
  return (
    <span data-ui={ui} className={`relative isolate inline-flex ${className}`}>
      {children}
      <BestTag size="sm" pop={pop} delay={smallTagDelay(evaluation.time?.look)} />
    </span>
  );
}

/**
 * The averages as of the solve, in the line under the time: "ao5 17.512
 * ao12 18.034", small and muted, each once there are enough solves; a
 * personal best's with its Best tag.
 */
export function AverageLine({ ao5, ao12 }: { ao5: Average | null; ao12: Average | null }) {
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
              <BestValue ui={`ResultTime.${name}Best`} className="text-zinc-500 dark:text-zinc-400">
                {value}
              </BestValue>
            ) : value}
          </span>
        );
      })}
    </span>
  );
}
