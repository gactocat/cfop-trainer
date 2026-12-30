'use client';

import { useCallback, useMemo, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useShownSolve } from '@/hooks/useSolves';
import { useT } from '@/hooks/useT';
import { useTimerSample } from '@/hooks/useTimerSample';
import { HOLD_MS, toneOf, type HoldPhase } from '@/lib/hold-timer';
import { inspectionCall, inspectionCalls, inspectionShown, type InspectionSeconds } from '@/lib/solve/inspection';
import { modeHandSolve } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { NO_EVALUATION } from '@/lib/solve/solve-evaluation';
import { noteTimerLeft } from '@/lib/result-arrival';
import { setTimerSample, TIMER_SAMPLES, type TimerOrder, type TimerSampleId } from '@/lib/timer-sample';
import { EvaluationFreshContext, StageEvaluationContext, useSolveEvaluation } from './SolveEvaluation';
import { SolveInside, SolveMeter, TimeFigures } from './SolveMark';
import { StatusLine, useNow } from './SolveScreens';
import { TimerDigits } from './TimerDigits';
import { OutlineFill, OutlineWhole, TimerRing } from './TimerOutline';
import { CARD, GUIDE, NOTICE_TEXT } from './ui';
import './timer-samples.css';

// SAMPLE, this branch only: today's scramble screen with the timer as a round
// button on it. The card, the scramble's panel with its buttons (ScrambleHead,
// SolveToolbar) and the 3D cube are today's; new are the button in its ring
// and what goes with its time right under it: the solver's averages, where
// there is room, and one row. `order`: the cube over the button (`a`) or under
// it (`b`). Every part keeps its place from the scramble to the stop.
//
// By hand the timer is a button (TimerRing): its disc is the area that starts
// (nothing outside it does; a running timer stops anywhere). The ring round it
// is the only meter: the inspection used up, the hold filling, then the solve, one lap as
// long as the solver's own average (useLapMs); past it the ring stays whole and
// quiet. One line on the disc says the next action. As it stops, the next
// scramble and its cube are there at once, and it keeps the last time, the row
// under it that time's +2, DNF, Try again and Share: no result. From the first
// press the scramble leaves, as today, and the cube stays.
//
// With a smart cube nothing is pressed: the ring has no disc, and is smaller,
// the cube larger. The solve's result follows (SolveResult, today's, its time in the ring).
//
// What starts, stops and counts is ModeSolve's and its hooks', as today.

const SWITCH = {
  en: { name: 'Order', a: 'Cube on top', b: 'Button on top', today: "Today's screen" },
  ja: { name: '並び', a: 'キューブが上', b: 'ボタンが上', today: 'いまの画面' },
};

/** Stands in for the last solve before there is one. */
const NO_SOLVE: SolveRecord = modeHandSolve('cfop', '', 0, {}, new Date(0));

/** Words that break only at a space or, in Japanese, at a |. */
const breaking = (words: string) => words.split('|').flatMap((part, i) => (i === 0 ? [part] : [<wbr key={i} />, part]));

// In English and Japanese until the look is chosen; then these go to messages.<locale>.ts.
const WORDS = {
  en: { inspect: 'Tap to inspect', hold: 'Hold to start', inspectKey: 'Space to inspect', holdKey: 'Hold Space to start', release: 'Release to start', scramble: 'Scramble the cube', turn: 'First turn starts' },
  ja: { inspect: 'タップで|インスペクション', hold: '長押しで|スタート', inspectKey: 'Space で|インスペクション', holdKey: 'Space 長押しで|スタート', release: '離すと|スタート', scramble: 'スクランブル|どおりに回す', turn: '最初の\u00a01\u00a0手で|スタート' },
};

/** The branch's switch in the header: the order of the screen, or today's; away while timing, as the header's icons are. */
export function TimerSampleSwitch() {
  const sample = useTimerSample();
  const { locale } = useT();
  const words = SWITCH[locale === 'ja' ? 'ja' : 'en'];
  return (
    <span data-ui="TimerSampleSwitch" className="relative inline-flex h-control items-center justify-center rounded-control border border-dashed border-zinc-400 px-item text-note font-medium text-body dark:border-zinc-500">
      {words.name}
      <select aria-label={words.name} value={sample} className="absolute -inset-y-1.5 inset-x-0 w-full cursor-pointer text-lead opacity-0" onChange={({ target }) => setTimerSample(target.value as TimerSampleId)}>
        {TIMER_SAMPLES.map((id) => <option key={id} value={id}>{words[id]}</option>)}
      </select>
    </span>
  );
}

/** The digits of an attempt, the inspection's name over them: the one part drawn again for each frame. */
function AttemptTime({ timingSince, inspectionSince, inspectionSeconds, hold, shownMs = (ms) => ms, toResult }: {
  /** A result follows, whose ring comes from this one's place (result-arrival.ts). */
  toResult: boolean;
  /** The running time as shown (a cube's solve as developer mode scales it). */
  shownMs?: (elapsed: number) => number;
  timingSince: number | null;
  inspectionSince: number | null;
  inspectionSeconds: InspectionSeconds;
  hold: HoldPhase;
}) {
  const { t } = useT();
  const now = useNow(timingSince !== null || inspectionSince !== null);
  const inspected = inspectionSince === null || timingSince !== null ? null : Math.max(0, now - inspectionSince);
  const shown = inspected === null ? null : inspectionShown(inspected, inspectionSeconds);
  const call = inspected === null ? null : inspectionCall(inspected, inspectionSeconds);
  const late = inspected !== null && inspected >= inspectionCalls(inspectionSeconds)[1];
  const running = timingSince !== null;
  const keepPlace = useCallback((label: HTMLDivElement | null) => {
    if (!label || !toResult || !running) return;
    return () => {
      const ring = label.closest('[data-ui="TimerRing"]');
      if (ring) noteTimerLeft(ring);
    };
  }, [toResult, running]);
  return (
    <>
      <div ref={keepPlace} data-ui="TimerHead.label" data-running={running || undefined} className="tc-over">
        {shown && <span className={`text-note font-medium ${late ? NOTICE_TEXT : 'text-faint'}`}>{t('solve.inspection')}</span>}
        <span className="sr-only" aria-live="polite">{call !== null && t('solve.inspection.call', { seconds: call })}</span>
      </div>
      <div className="tc-digits">
        {shown
          ? <TimerDigits size="inherit" tone={toneOf(hold)} text={'seconds' in shown ? String(shown.seconds) : shown.penalty === 'plus2' ? '+2' : 'DNF'} />
          : <TimerDigits size="inherit" tone={toneOf(hold)} ms={timingSince === null ? 0 : shownMs(Math.max(0, now - timingSince))} />}
      </div>
    </>
  );
}

export function TimerSample({ order, className, by, status, onStop, shownMs, label, ready, inspectionOn, inspectionSince, inspectionSeconds, timingSince, hold, onPress, head, cube, last, history, lapMs, actions }: {
  order: TimerOrder;
  /** The room its parts take on a large window, as today's frame has it. */
  className: string;
  /** What starts and stops it. */
  by: 'hand' | 'cube';
  /** What the cube is waited for: under the scramble as today, or on a low window in the row's place. */
  status?: ReactNode;
  /** A press anywhere, where it stops what the cube cannot (its link gone). */
  onStop?: (event: ReactPointerEvent) => void;
  shownMs?: (elapsed: number) => number;
  label: string;
  /** There is a scramble, so a press starts; with a smart cube, it is scrambled, so a turn does. */
  ready: boolean;
  inspectionOn: boolean;
  inspectionSince: number | null;
  inspectionSeconds: InspectionSeconds;
  timingSince: number | null;
  hold: HoldPhase;
  onPress?: (event: ReactPointerEvent) => void;
  /** The scramble in its panel (ScrambleHead). */
  head: ReactNode;
  cube: ReactNode;
  /** The solve last timed here, until the next one runs. */
  last: SolveRecord | null;
  history?: readonly SolveRecord[];
  /** How long the line takes for one lap while timing. */
  lapMs: number;
  /** What the last solve offers, in the row under the timer; with a smart cube's attempt under way, its DNF. */
  actions: ReactNode;
}) {
  const { locale } = useT();
  const words = WORDS[locale === 'ja' ? 'ja' : 'en'];
  const lastShown = useShownSolve(last ?? NO_SOLVE);
  const evaluation = useSolveEvaluation(lastShown, last ? history : undefined, 'then');
  const tone = toneOf(hold);
  const inspecting = inspectionSince !== null && timingSince === null;
  const cubed = by === 'cube';
  const stage = timingSince !== null ? 'timing' : tone !== 'plain' ? tone : inspecting ? 'inspection' : cubed && ready ? 'armed' : 'rest';
  const rest = stage === 'rest';
  const next = cubed ? (stage === 'timing' ? null : ready ? [words.turn, words.turn] : last ? null : [words.scramble, words.scramble])
    : !ready ? null : rest && inspectionOn ? [words.inspect, words.inspectKey] : rest || stage === 'inspection' ? [words.hold, words.holdKey] : stage === 'ready' ? [words.release, words.release] : null;
  const line = next && (
    <p key={next[0]} data-ui="TimerSample.next" className={`tc-next ${GUIDE}`}>
      <span className="keyboard:hidden">{breaking(next[0])}</span><span className="hidden keyboard:inline">{breaking(next[1])}</span>
    </p>
  );
  const solved = rest && last?.timer === 'cube';
  // The quiet ring under the meter; a solve's own ring is cut to the page.
  const track = !solved || last.penalty === 'dnf';
  const away = { className: rest ? '' : 'tc-gone', 'aria-hidden': !rest || undefined };
  const meter = useMemo(() => (
    <>
      {inspecting && <OutlineFill ms={inspectionSeconds * 1000} since={inspectionSince ?? undefined} lateMs={inspectionCalls(inspectionSeconds)[1]} steps={inspectionSeconds} className={stage === 'inspection' ? '' : 'invisible'} />}
      {solved && <SolveMeter record={last} />}
      {stage === 'held' && <OutlineFill ms={HOLD_MS} className="to-held" />}
      {stage === 'ready' && <OutlineWhole className="to-ready" />}
      {stage === 'timing' && <OutlineFill ms={lapMs} since={timingSince ?? undefined} steps={60} className="to-running" />}
    </>
  ), [inspecting, inspectionSeconds, inspectionSince, stage, timingSince, lapMs, last, solved]);
  return (
    <section data-ui="SolveFrame" data-sample={order} data-by={by} data-stage={stage} data-solve-scaled data-solve-fit="set" onPointerDown={onStop} aria-label={label}
      onContextMenu={(event) => event.preventDefault()}
      className={`${CARD} tc relative mx-auto w-full max-w-3xl p-surface max-[375px]:p-part max-[360px]:p-item landscape:max-w-6xl large:max-w-none large:border-transparent large:bg-transparent large:px-0 large:[zoom:var(--solve-zoom)] select-none touch-none [-webkit-touch-callout:none] ${className}`}>
      <div className={`tc-head ${away.className}`} aria-hidden={away['aria-hidden']}>{head}</div>
      <div className="tc-cube"><div className="tc-cube-box [--cube-fill:1]">{cube}</div></div>
      <div className="tc-timer">
        <TimerRing label={next ? next[1].replace('|', '') : label} meter={meter} track={track} down={stage === 'held' || stage === 'ready'}
          onPress={onPress && ((event) => { if (!document.querySelector('[data-app-overlay]')) onPress(event); })}>
          {rest && last ? (
            <StageEvaluationContext.Provider key={last.id} value={evaluation ?? NO_EVALUATION}>
              <EvaluationFreshContext.Provider value>
                <SolveInside record={lastShown} evaluation={evaluation} fresh>{line}</SolveInside>
              </EvaluationFreshContext.Provider>
            </StageEvaluationContext.Provider>
          ) : (
            <>
              <AttemptTime toResult={cubed} timingSince={timingSince} inspectionSince={inspectionSince} inspectionSeconds={inspectionSeconds} hold={hold} shownMs={shownMs} />
              <div className="tc-line">{line}</div>
            </>
          )}
        </TimerRing>
        <div className={`tc-figures ${away.className}`} aria-hidden={away['aria-hidden']}>
          <EvaluationFreshContext.Provider value><TimeFigures key={last?.id} solves={history} evaluation={last && evaluation} /></EvaluationFreshContext.Provider>
        </div>
        <div data-ui="TimerSample.row" className={`tc-row ${cubed ? '' : away.className}`} aria-hidden={cubed ? undefined : away['aria-hidden']}>
          <div className="tc-status"><StatusLine>{status}</StatusLine></div>
          {actions}
        </div>
      </div>
    </section>
  );
}
