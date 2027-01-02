'use client';

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import { useDevMode } from '@/hooks/useDevMode';
import { getEvalPreviewServerSnapshot, getEvalPreviewSnapshot, subscribeEvalPreview } from '@/lib/dev-mode/dev-mode-settings';
import type { SolveStage } from '@/lib/solve/cfop-split';
import type { SolveRecord } from '@/lib/solve/solve-record';
import {
  evaluateSolve, EVALUATION_LOOK, NO_EVALUATION, STAGE_TAG_LOOK, previewEvaluation,
  type Average, type SolveEvaluation, type StageMark, type StageMeasure, type TimeJudgement, type TimeLook,
} from '@/lib/solve/solve-evaluation';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import type { EvaluationPreview } from '@/lib/dev-mode/dev-mode-settings';

// A result judged against the solver's recent solves (solve-evaluation.ts):
// the whole time lifts a little and glows once as it first shows (and a
// personal best bursts into confetti), then is plain again, nothing kept
// beside it; a best time, ao5, ao12, moves or TPS has a green Best tag on
// its corner; the stages' standing-out figures are coloured and tagged
// Best, Fast or Slow (and a low recognition share Fast). The ao5 / ao12
// line sits under the time. The figures are not pressed: their tags say
// what stood out.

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

/** When a small value's Best tag pops in: once the time's glow has settled. */
export const smallTagDelay = (look: TimeLook | undefined) => EVALUATION_LOOK.leadMs + (look ? EVALUATION_LOOK.tagsAfterMs : 0);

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

/** A personal best's confetti, bursting from the digits' middle. */
function Confetti() {
  const lead = EVALUATION_LOOK.leadMs;
  return (
    <span data-ui="ResultTime.confetti" className="absolute top-1/2 left-1/2 z-10">
      {CONFETTI.map((c, i) => (
        <span key={i} className="eval-confetti absolute rounded-mark" style={{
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

/**
 * The time's moment as the result first shows: the whole time lifts a
 * little (about 3 % for a personal best) and glows, gold for a personal
 * best and green otherwise, then settles and fades, plain again (globals.css,
 * a little stronger the better the time). Its look is taken off once it has
 * played, so the replay's clock is drawn as ever. Still with Reduce Motion.
 */
function Glow({ children }: { children: ReactNode }) {
  const [done, setDone] = useState(false);
  if (done) return children;
  return (
    <span data-ui="ResultTime.glow" className="eval-glow inline-flex"
      style={{ animationDelay: `${EVALUATION_LOOK.leadMs}ms`, animationDuration: `${EVALUATION_LOOK.glowMs}ms` }}
      onAnimationEnd={(e) => { if (e.target === e.currentTarget) setDone(true); }}>
      {children}
    </span>
  );
}

/** A value's sticker: a best (filled green), a fast stage figure (light green) or a slow one (light amber). */
export type ValueTagKind = 'best' | 'fast' | 'slow';

const TAG_FILL: Record<ValueTagKind, string> = {
  best: 'text-white shadow-sm bg-emerald-600 dark:bg-emerald-500',
  fast: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  slow: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
};
/** The words, English in every language (as Stuck and Wasted). */
const TAG_WORD: Record<ValueTagKind, string> = { best: 'Best', fast: 'Fast', slow: 'Slow' };
const TAG_UI: Record<ValueTagKind, string> = { best: 'BestTag', fast: 'FastTag', slow: 'SlowTag' };

/** On a small figure a sticker is a mark, seen by its colour and its shape, and no words to read: smaller than any words, so it stands clear of the digits. */
const MARK = 'text-[9px] tracking-wide';

/**
 * A value's sticker, set on its upper right corner (over it a little,
 * taking no room): `lg` on the result's time, at its upper left (a penalty is at the right), `sm` on a small value (ao5,
 * ao12, Moves, TPS), `xs` on a stages table's figure, in a box as low
 * as its letters (none goes below the line), 1 px or more over the digits. It pops in after `delay` when `pop`, else is simply there.
 */
export function ValueTag({ kind, size, pop, delay = 0 }: { kind: ValueTagKind; size: 'lg' | 'sm' | 'xs'; pop: boolean; delay?: number }) {
  const shape = size === 'lg'
    ? 'top-0 left-0 -translate-y-[58%] rounded-full px-item py-pair text-note leading-none tracking-wide'
    : size === 'sm'
      ? `top-0 right-0 translate-x-[40%] -translate-y-[85%] rounded-full px-pair py-px leading-none ${MARK}`
      : `right-0 bottom-0 translate-x-[30%] rounded-full px-pair h-[9px] leading-[9px] ${MARK}`;
  const tag = (
    <span translate="no" data-ui={TAG_UI[kind]}
      className={`pointer-events-none absolute z-10 font-sans font-bold whitespace-nowrap ${TAG_FILL[kind]} ${shape} ${pop ? 'eval-pop' : ''}`}
      style={pop ? { animationDelay: `${delay}ms` } : undefined}>
      {TAG_WORD[kind]}
    </span>
  );
  // A stages table's row has little room above its figures (8 px or so): the tag stands over the digits' own tops (0.37 em
  // over their line's middle, whatever the figure's size), not on the line's, so it stays within its row. 2 px over
  // them, as a browser rounds where a line's letters stand, by up to 0.85 px in a window the frame is grown in: 1 px or more is left.
  if (size === 'xs') {
    return <span className="pointer-events-none absolute top-[calc(0.5lh-0.37em-2px)] right-0 h-0 w-full">{tag}</span>;
  }
  return tag;
}

/** The green Best tag. */
export const BestTag = (props: { size: 'lg' | 'sm'; pop: boolean; delay?: number }) => <ValueTag kind="best" {...props} />;

/**
 * The result's time as judged: its moment once as the result first shows
 * (`fresh`; Glow, and a personal best's confetti), then the Best tag for a
 * personal best and nothing else beside it.
 */
export function JudgedTime({ judgement, fresh, children }: { judgement: TimeJudgement | null; fresh: boolean; children: ReactNode }) {
  if (!judgement) return children;
  return <Judged judgement={judgement} fresh={fresh}>{children}</Judged>;
}

function Judged({ judgement, fresh, children }: { judgement: TimeJudgement; fresh: boolean; children: ReactNode }) {
  // The moment once, as the judgement first shows: a record reopened is drawn still.
  const play = usePlayed(fresh);
  // While it plays, the time is drawn over what is around it (the cube kept in view above), so the confetti is seen.
  const [played, setPlayed] = useState(false);
  useEffect(() => {
    if (!play) return;
    const done = setTimeout(() => setPlayed(true), EVALUATION_LOOK.leadMs + Math.max(EVALUATION_LOOK.glowMs, EVALUATION_LOOK.confettiMs) + 200);
    return () => clearTimeout(done);
  }, [play]);
  const over = play && !played;
  const { look } = judgement;
  return (
    <span data-ui="ResultTime.judged" data-look={look} className={`relative isolate inline-flex ${over ? 'z-[3]' : ''}`}>
      {play ? <Glow>{children}</Glow> : children}
      {look === 'best' && <BestTag size="lg" pop={play} delay={EVALUATION_LOOK.leadMs + 150} />}
      {over && look === 'best' && (
        <span aria-hidden data-ui="ResultTime.moment" className="eval-moment pointer-events-none absolute inset-0"><Confetti /></span>
      )}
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
 * personal best's with its Best tag. `inspection`, how long the cube was looked at
 * before a solve by hand, ends the line.
 */
export function AverageLine({ ao5, ao12, inspection = null }: { ao5: Average | null; ao12: Average | null; inspection?: string | null }) {
  return <AverageItems items={[['ao5', ao5], ['ao12', ao12]]} inspection={inspection} />;
}

/** The same line of other averages (the samples' practice: its session's Mean). */
export function AverageItems({ items, inspection = null }: { items: readonly (readonly [name: string, average: Average | null])[]; inspection?: string | null }) {
  const { t } = useT();
  const none = items.every(([, average]) => !average);
  if (none && inspection === null) return null;
  return (
    <span data-ui="ResultTime.averages" translate="no" className="flex flex-wrap items-baseline justify-center gap-x-area text-note">
      {items.map(([name, average]) => {
        if (!average) return null;
        const value = (
          <span className="font-mono tabular-nums text-body">{formatSolveTime(average.ms, { average: true })}</span>
        );
        return (
          <span key={name} className="flex items-baseline gap-pair">
            <span className="font-medium text-faint">{name}</span>
            {average.best ? (
              <BestValue ui={`ResultTime.${name}Best`} className="text-body">
                {value}
              </BestValue>
            ) : value}
          </span>
        );
      })}
      {inspection !== null && (
        <span data-ui="ResultTime.inspection" className={`flex items-baseline gap-pair ${none ? '' : 'min-[360px]:ml-part'}`}>
          <span className="font-medium text-faint">{t('solve.inspection')}</span>
          <span className="font-mono tabular-nums text-body">{inspection}</span>
        </span>
      )}
    </span>
  );
}
