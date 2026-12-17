'use client';

import { createContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useDevMode } from '@/hooks/useDevMode';
import { useT } from '@/hooks/useT';
import { getEvalPreviewServerSnapshot, getEvalPreviewSnapshot, subscribeEvalPreview } from '@/lib/dev-mode/dev-mode-settings';
import type { SolveStage } from '@/lib/solve/cfop-split';
import type { SolveRecord } from '@/lib/solve/solve-record';
import {
  evaluateSolve, NO_EVALUATION, placingPercent, previewEvaluation,
  type Average, type PlacingEnd, type Placing, type SolveEvaluation, type StageMark, type StageMeasure, type TimeJudgement,
} from '@/lib/solve/solve-evaluation';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { STAGE_LABEL } from './SolveStages';

// A result judged against the solver's recent solves (solve-evaluation.ts),
// developer mode only for now: colour alone, no words on the screen; a
// press (or the pointer over it, or focus) on a coloured figure gives its
// reason in one line (ReasonTip). The ao5 / ao12 line under the time takes
// the PB chip's place.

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
  const preview = useSyncExternalStore(subscribeEvalPreview, getEvalPreviewSnapshot, getEvalPreviewServerSnapshot);
  return useMemo(() => {
    if (!on || !history) return null;
    return previewEvaluation(evaluateSolve(history, record), record, preview);
  }, [on, history, record, preview]);
}

/** The stages' marks and recognition's share, for the stages table under the result (SolveStages). */
export const StageEvaluationContext = createContext<SolveEvaluation>(NO_EVALUATION);

/** The one-line reasons, written in the user's language; the figures' names stay English. */
export function useReasons() {
  const { t } = useT();
  const END_KEY = { fastest: 'solve.eval.fastest', slowest: 'solve.eval.slowest', highest: 'solve.eval.highest', lowest: 'solve.eval.lowest' } as const;
  const placing = (p: Placing, end: PlacingEnd) => t(END_KEY[end], { rank: p.rank, of: p.of });
  const MEASURE: Record<StageMeasure, string> = { time: t('solve.time'), tps: 'TPS', recog: t('solve.stage.recognition') };
  return {
    time: (judgement: TimeJudgement) => (judgement.look === 'best' ? t('solve.eval.pb')
      : t('solve.eval.rank', { rank: judgement.rank, of: judgement.of, pct: placingPercent(judgement) })),
    stage: (mark: StageMark) => t('solve.eval.stage', { stage: t(STAGE_LABEL[mark.stage]), measure: MEASURE[mark.measure], placing: placing(mark, mark.end) }),
    recogShare: (p: Placing) => t('solve.eval.measure', { measure: t('solve.stage.recognition'), placing: placing(p, 'lowest') }),
  };
}

/** A stage figure's mark, if it has one. */
export function stageMarkOf(evaluation: SolveEvaluation, stage: SolveStage, measure: StageMeasure): StageMark | undefined {
  return evaluation.stages.find((m) => m.stage === stage && m.measure === measure);
}

/**
 * A figure that gives its reason in one line: on a press (again, or a
 * press anywhere else, closes it), while the pointer is over it, or while
 * it has the keyboard's focus. The line floats over the page next to it
 * (above when there is no room below), kept within the window, so nothing
 * moves; scrolling closes it.
 */
export function ReasonTip({ reason, children, className = '', ui }: { reason: string; children: ReactNode; className?: string; ui?: string }) {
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
      className={`press-none cursor-help outline-none focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${className}`}>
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

/**
 * The result's time as judged: green among the solver's best quarter, with
 * a soft green glow behind it among the best tenth, and one light sweep
 * across it as a fresh personal best first shows (`fresh`; none with
 * Reduce Motion). The glow and the sweep are drawn over and behind the
 * digits, taking no room. `copy` is the digits again, for the sweep.
 */
export function JudgedTime({ judgement, fresh, copy, children }: { judgement: TimeJudgement | null; fresh: boolean; copy: ReactNode; children: ReactNode }) {
  const reasons = useReasons();
  // The sweep once, as the result first shows: a record reopened or a look coming later has none.
  const [sweep] = useState(fresh);
  if (!judgement) return children;
  const glow = judgement.look !== 'good';
  return (
    <ReasonTip reason={reasons.time(judgement)} ui="ResultTime.judged" className="relative isolate inline-flex">
      {glow && <span aria-hidden data-ui="ResultTime.glow" className="eval-glow pointer-events-none absolute -inset-x-[0.35em] -inset-y-[0.3em] -z-10" />}
      {children}
      {sweep && judgement.look === 'best' && <span aria-hidden className="eval-sweep pointer-events-none absolute inset-0">{copy}</span>}
    </ReasonTip>
  );
}

/**
 * The averages as of the solve, in the line under the time: "ao5 17.512
 * ao12 18.034", small and muted, each once there are enough solves; a
 * personal best's in green.
 */
export function AverageLine({ ao5, ao12 }: { ao5: Average | null; ao12: Average | null }) {
  const items = [['ao5', ao5], ['ao12', ao12]] as const;
  if (!ao5 && !ao12) return null;
  return (
    <span data-ui="ResultTime.averages" translate="no" className="flex items-baseline gap-3 text-xs">
      {items.map(([name, average]) => average && (
        <span key={name} className="flex items-baseline gap-1">
          <span className="font-medium text-zinc-400 dark:text-zinc-500">{name}</span>
          <span className={`font-mono tabular-nums ${average.best ? `${GOOD_TEXT} font-semibold` : 'text-zinc-500 dark:text-zinc-400'}`}>
            {formatSolveTime(average.ms, { average: true })}
          </span>
        </span>
      ))}
    </span>
  );
}
