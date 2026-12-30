'use client';

import { useMemo, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useShownSolve } from '@/hooks/useSolves';
import { useT } from '@/hooks/useT';
import { useLap, useRing, useTimerSample } from '@/hooks/useTimerSample';
import { HOLD_MS, toneOf, type HoldPhase } from '@/lib/hold-timer';
import { inspectionCall, inspectionCalls, inspectionShown, type InspectionSeconds } from '@/lib/solve/inspection';
import { modeHandSolve } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { NO_EVALUATION } from '@/lib/solve/solve-evaluation';
import { RING, setLap, setRing, setTimerSample, TIMER_SAMPLES, type LapId, type TimerLook, type TimerRingId, type TimerSampleId } from '@/lib/timer-sample';
import { EvaluationFreshContext, StageEvaluationContext, useSolveEvaluation } from './SolveEvaluation';
import { SolveInside, SolveMeter, TimeFigures } from './SolveMark';
import { StatusLine, useNow } from './SolveScreens';
import { TimerDigits } from './TimerDigits';
import { OutlineFill, OutlineWhole, TimerRing } from './TimerOutline';
import { GUIDE, NOTICE_TEXT } from './ui';
import './timer-samples.css';

// SAMPLE, this branch only: a solve on one screen, from its scramble to its
// stop. The scramble and its cube, the timer in the middle of the window (the
// window's, not what is left under the header), the solver's averages and one
// row under it. The timer stands in one place from the scramble to the stop
// and after it, by hand and with a smart cube alike.
//
// By hand the timer is a button (TimerRing): its disc is the area that starts
// (nothing outside it does; a running timer stops anywhere). The ring round it
// comes as something is measured, or stands there quietly (useRing), and is
// the only meter: the inspection used up, the hold filling, then the solve, one lap as
// long as the solver's own average (useLapMs); past it the ring stays whole and
// quiet. One line on the disc says the next action. As it stops, the next
// scramble and its cube are there at once, and it keeps the last time, the row
// under it that time's +2, DNF, Try again and Share: no result. From the first
// press all but the timer leaves, places kept.
//
// With a smart cube nothing is pressed: the ring has no disc. The cube leads
// the scramble, larger, and stays as it is turned. The solve's result follows
// (SolveResult), the timer and all over it in the same places, as a solve
// opened from the records has them too; its replay's buttons stand under the
// ring, and its figures and stages come with the page's scroll.
//
// What starts, stops and counts is ModeSolve's and its hooks', as today.

const LAPS: readonly LapId[] = ['own', 'minute'];
const RINGS: readonly TimerRingId[] = ['none', 'grey'];
const SWITCH = {
  en: { ring: 'Ring while waiting', edge: "Button's edge", lap: 'One lap of the ring', today: "Today's timer", none: 'None', grey: 'Grey', c1: 'Rim of light', c2: 'Thickness', c3: 'Both', a: 'None', own: 'Own average', minute: '60 s', name: 'Look' },
  ja: { ring: '待っている間の輪', edge: 'ボタンの縁', lap: '輪が 1 周する時間', today: '今のタイマー', none: 'なし', grey: '灰色', c1: '光る', c2: '厚み', c3: '両方', a: 'なし', own: '自分の平均', minute: '60 秒', name: '見た目' },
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

/** The branch's switch in the header: the ring while it waits, the button's edge, or today's timer; away while timing, as the header's icons are. */
export function TimerSampleSwitch() {
  const sample = useTimerSample();
  const ring = useRing();
  const lap = useLap();
  const { locale } = useT();
  const words = SWITCH[locale === 'ja' ? 'ja' : 'en'];
  const option = (id: Exclude<keyof typeof words, 'name'>, on: boolean) => <option key={id} value={id}>{on ? `✓ ${words[id]}` : words[id]}</option>;
  const pick = (value: string) => {
    const [newLap, newRing] = [LAPS.find((id) => id === value), RINGS.find((id) => id === value)];
    if (newLap) setLap(newLap);
    else if (newRing) setRing(newRing);
    else setTimerSample(value as TimerSampleId);
  };
  return (
    <span data-ui="TimerSampleSwitch" className="relative inline-flex h-control items-center justify-center rounded-control border border-dashed border-zinc-400 px-item text-note font-medium text-body dark:border-zinc-500">
      {words.name}
      {/* Each group keeps its own choice, so the list itself has none: any of them can be picked again. */}
      <select aria-label={words.name} value="" className="absolute -inset-y-1.5 inset-x-0 w-full cursor-pointer text-lead opacity-0" onChange={({ target }) => pick(target.value)}>
        <option value="" hidden />
        <optgroup label={words.ring}>{RINGS.map((id) => option(id, sample !== 'today' && id === ring))}</optgroup>
        <optgroup label={words.edge}>{TIMER_SAMPLES.filter((id) => id !== 'today').map((id) => option(id, id === sample))}</optgroup>
        <optgroup label={words.lap}>{LAPS.map((id) => option(id, id === lap))}</optgroup>
        <optgroup label="-">{option('today', sample === 'today')}</optgroup>
      </select>
    </span>
  );
}

/** The digits of an attempt, the inspection's name over them: the one part drawn again for each frame. */
function AttemptTime({ timingSince, inspectionSince, inspectionSeconds, hold, shownMs = (ms) => ms }: {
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
  return (
    <>
      <div data-ui="TimerHead.label" data-running={timingSince !== null || undefined} className="tc-over">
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

export function TimerSample({ look, by, status, onStop, shownMs, label, ready, inspectionOn, inspectionSince, inspectionSeconds, timingSince, hold, onPress, scramble, tools, cube, last, history, lapMs, actions }: {
  look: TimerLook;
  /** What starts and stops it. */
  by: 'hand' | 'cube';
  /** What the cube is waited for, in the figures' place. */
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
  /** The scramble's moves. */
  scramble: ReactNode;
  /** At the cube's two sides: a new scramble, and the smart cube and the settings. */
  tools: readonly [ReactNode, ReactNode];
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
  const shape = RING;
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
  // The quiet ring under the meter: while something is measured or a smart cube is to start it, else as chosen; a solve's own ring is cut to the page.
  const ring = useRing();
  const track = solved ? last.penalty === 'dnf' : ring === 'grey' || cubed || !rest;
  const away = { className: rest ? '' : 'tc-gone', 'aria-hidden': !rest || undefined };
  const meter = useMemo(() => (
    <>
      {inspecting && <OutlineFill shape={shape} ms={inspectionSeconds * 1000} since={inspectionSince ?? undefined} lateMs={inspectionCalls(inspectionSeconds)[1]} steps={inspectionSeconds} className={stage === 'inspection' ? '' : 'invisible'} />}
      {solved && <SolveMeter record={last} shape={shape} />}
      {stage === 'held' && <OutlineFill shape={shape} ms={HOLD_MS} className="to-held" />}
      {stage === 'ready' && <OutlineWhole shape={shape} className="to-ready" />}
      {stage === 'timing' && <OutlineFill shape={shape} ms={lapMs} since={timingSince ?? undefined} steps={60} className="to-running" />}
    </>
  ), [shape, inspecting, inspectionSeconds, inspectionSince, stage, timingSince, lapMs, last, solved]);
  return (
    <section data-ui="TimerSample" data-by={by} data-look={look} data-stage={stage} onPointerDown={onStop} data-solve-scaled aria-label={label}
      onContextMenu={(event) => event.preventDefault()} className="tc select-none touch-none [-webkit-touch-callout:none]">
      <div className="tc-set">
        <div className={`tc-moves ${away.className}`} aria-hidden={away['aria-hidden']}>{scramble}</div>
        <div className="tc-stand">
          <div className={`tc-side @container ${away.className}`} aria-hidden={away['aria-hidden']}><div>{tools[0]}</div></div>
          <div className={`tc-cube ${cubed ? '' : away.className}`} aria-hidden={cubed ? undefined : away['aria-hidden']}><div className="tc-cube-box [--cube-fill:1]">{cube}</div></div>
          <div className={`tc-side tc-side-end @container ${away.className}`} aria-hidden={away['aria-hidden']}><div>{tools[1]}</div></div>
        </div>
        <div className="tc-timer">
          <TimerRing shape={shape} look={look} label={next ? next[1].replace('|', '') : label} meter={meter} track={track} down={stage === 'held' || stage === 'ready'}
            onPress={onPress && ((event) => { if (!document.querySelector('[data-app-overlay]')) onPress(event); })}>
            {rest && last ? (
              <StageEvaluationContext.Provider key={last.id} value={evaluation ?? NO_EVALUATION}>
                <EvaluationFreshContext.Provider value>
                  <SolveInside record={lastShown} evaluation={evaluation} fresh>{line}</SolveInside>
                </EvaluationFreshContext.Provider>
              </StageEvaluationContext.Provider>
            ) : (
              <>
                <AttemptTime timingSince={timingSince} inspectionSince={inspectionSince} inspectionSeconds={inspectionSeconds} hold={hold} shownMs={shownMs} />
                <div className="tc-line">{line}</div>
              </>
            )}
          </TimerRing>
        </div>
        <div className={`tc-figures ${away.className}`} aria-hidden={away['aria-hidden']}>
          <EvaluationFreshContext.Provider value><TimeFigures key={last?.id} solves={history} evaluation={last && evaluation} /></EvaluationFreshContext.Provider>
          {/* What the smart cube is waited for, or why it is not connected: in the figures' place while it is there, so nothing moves for it. */}
          <div className="tc-status"><StatusLine>{status}</StatusLine></div>
        </div>
        <div data-ui="TimerSample.row" className={`tc-row ${cubed ? '' : away.className}`} aria-hidden={cubed ? undefined : away['aria-hidden']}>{actions}</div>
      </div>
    </section>
  );
}
