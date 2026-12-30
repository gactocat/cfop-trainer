'use client';

import { useMemo, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useShownSolve } from '@/hooks/useSolves';
import { useT } from '@/hooks/useT';
import { useLap, useTimerSample } from '@/hooks/useTimerSample';
import { HOLD_MS, toneOf, type HoldPhase } from '@/lib/hold-timer';
import { inspectionCall, inspectionCalls, inspectionShown, type InspectionSeconds } from '@/lib/solve/inspection';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { NO_EVALUATION } from '@/lib/solve/solve-evaluation';
import type { StageResult } from '@/lib/solve/cfop-split';
import { OUTLINES, setLap, setTimerSample, TIMER_SAMPLES, type LapId, type OutlineId, type TimerSampleId } from '@/lib/timer-sample';
import { EvaluationFreshContext, StageEvaluationContext, useSolveEvaluation } from './SolveEvaluation';
import { SolveInside, SolveMeter, stageParts } from './SolveMark';
import { StatusLine, useNow } from './SolveScreens';
import { TimerDigits } from './TimerDigits';
import { OutlineFill, OutlineParts, OutlineWhole, TimerOutline } from './TimerOutline';
import { GUIDE, NOTICE_TEXT } from './ui';
import './timer-samples.css';

// SAMPLE, this branch only: a solve on one screen, from its scramble to its
// stop. The scramble, its cube, the timer and one row under it. The timer
// stands in one place from the scramble to the stop and after it, by hand and
// with a smart cube alike.
//
// The timer's outline (TimerOutline, one path of any shape) is the only
// meter: the inspection used up, the hold filling, then the solve, one lap as
// long as the solver's own average (useLapMs); past it the line stays whole
// and quiet. One line inside it says the next action.
//
// By hand the outline is also the area that starts (nothing outside it does;
// a running timer stops anywhere). As it stops, the next scramble and its cube
// are there at once, and it keeps the last time with the averages, the row
// under it that time's +2, DNF, Try again and Share: no result. From the
// first press all but the timer leaves, places kept.
//
// With a smart cube nothing is pressed: the outline is a line and no surface.
// The cube leads the scramble, larger, and stays as it is turned; the line
// takes each stage's colour as the stage ends. The solve's result follows
// (SolveResult), the timer in it where it was.
//
// What starts, stops and counts is ModeSolve's and its hooks', as today.

const LAPS: readonly LapId[] = ['own', 'minute'];
const SWITCH = {
  en: { timer: 'Shape', lap: 'One lap of the line', today: 'Today', hexagon: 'Hexagon', circle: 'Circle', sticker: 'Sticker', line: 'Line', own: 'Own average', minute: '60 s' },
  ja: { timer: '形', lap: '線が 1 周する時間', today: '今のまま', hexagon: '六角形', circle: '円', sticker: 'ステッカー', line: 'ライン', own: '自分の平均', minute: '60 秒' },
};

/** Words that break only at a space or, in Japanese, at a |. */
const breaking = (words: string) => words.split('|').flatMap((part, i) => (i === 0 ? [part] : [<wbr key={i} />, part]));

// In English and Japanese until the look is chosen; then these go to messages.<locale>.ts.
const WORDS = {
  en: { inspect: 'Tap to inspect', hold: 'Hold to start', inspectKey: 'Space to inspect', holdKey: 'Hold Space to start', scramble: 'Scramble the cube', turn: 'First turn starts' },
  ja: { inspect: 'タップで|インスペクション', hold: '長押しで|スタート', inspectKey: 'Space で|インスペクション', holdKey: 'Space 長押しで|スタート', scramble: 'スクランブルどおりに|回す', turn: '最初の 1 手で|スタート' },
};

/** The branch's switch between today's timer and the new one, by its outline, in the header; away while timing, as the header's icons are. */
export function TimerSampleSwitch() {
  const sample = useTimerSample();
  const lap = useLap();
  const { locale } = useT();
  const words = SWITCH[locale === 'ja' ? 'ja' : 'en'];
  const option = (id: TimerSampleId | LapId, on: boolean) => <option key={id} value={id}>{on ? `✓ ${words[id]}` : words[id]}</option>;
  return (
    <span data-ui="TimerSampleSwitch" className="relative inline-flex h-control items-center justify-center rounded-control border border-dashed border-zinc-400 px-item text-note font-medium text-body dark:border-zinc-500">
      {words[sample]}
      <select aria-label={words.timer} value={sample} className="absolute -inset-y-1.5 inset-x-0 w-full cursor-pointer text-lead opacity-0"
        onChange={({ target: { value } }) => { const picked = LAPS.find((id) => id === value); if (picked) setLap(picked); else setTimerSample(value as TimerSampleId); }}>
        <optgroup label={words.timer}>{TIMER_SAMPLES.map((id) => option(id, false))}</optgroup>
        <optgroup label={words.lap}>{LAPS.map((id) => option(id, id === lap))}</optgroup>
      </select>
    </span>
  );
}

/** The last solve in the timer: its time as judged against the solves before it, its averages over it. */
function LastTime({ record: measured, history, fresh, children }: { children: ReactNode; record: SolveRecord; history?: readonly SolveRecord[]; fresh: boolean }) {
  const record = useShownSolve(measured);
  const evaluation = useSolveEvaluation(record, history, 'then');
  return (
    <StageEvaluationContext.Provider value={evaluation ?? NO_EVALUATION}>
      <EvaluationFreshContext.Provider value={fresh}>
        <SolveInside record={record} evaluation={evaluation} fresh={fresh}>{children}</SolveInside>
      </EvaluationFreshContext.Provider>
    </StageEvaluationContext.Provider>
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
      <div data-ui="TimerHead.label" data-running={timingSince !== null || undefined} className="ts-over">
        {shown && <span className={`text-note font-medium ${late ? NOTICE_TEXT : 'text-faint'}`}>{t('solve.inspection')}</span>}
        <span className="sr-only" aria-live="polite">{call !== null && t('solve.inspection.call', { seconds: call })}</span>
      </div>
      <div className="ts-digits">
        {shown
          ? <TimerDigits size="inherit" tone={toneOf(hold)} text={'seconds' in shown ? String(shown.seconds) : shown.penalty === 'plus2' ? '+2' : 'DNF'} />
          : <TimerDigits size="inherit" tone={toneOf(hold)} ms={timingSince === null ? 0 : shownMs(Math.max(0, now - timingSince))} />}
      </div>
    </>
  );
}

export function TimerSample({ outline, by, stages, status, onStop, shownMs, label, ready, inspectionOn, inspectionSince, inspectionSeconds, timingSince, hold, onPress, scramble, cube, last, history, lapMs, actions }: {
  outline: OutlineId;
  /** What starts and stops it. */
  by: 'hand' | 'cube';
  /** With a smart cube, the stages done so far. */
  stages?: readonly StageResult[];
  /** Under the scramble: what the cube is waited for. */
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
  /** The scramble in its panel. */
  scramble: ReactNode;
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
  const shape = OUTLINES[outline];
  const tone = toneOf(hold);
  const inspecting = inspectionSince !== null && timingSince === null;
  const cubed = by === 'cube';
  const stage = timingSince !== null ? 'timing' : tone !== 'plain' ? tone : inspecting ? 'inspection' : cubed && ready ? 'armed' : 'rest';
  const rest = stage === 'rest';
  const next = cubed ? (stage === 'timing' ? null : ready ? [words.turn, words.turn] : last ? null : [words.scramble, words.scramble])
    : !ready ? null : rest && inspectionOn ? [words.inspect, words.inspectKey] : rest || stage === 'inspection' ? [words.hold, words.holdKey] : null;
  const line = next && (
    <p key={next[0]} data-ui="TimerSample.next" className={`ts-next ${GUIDE}`}>
      <span className="keyboard:hidden">{breaking(next[0])}</span><span className="hidden keyboard:inline">{breaking(next[1])}</span>
    </p>
  );
  const away = { className: rest ? '' : 'ts-gone', 'aria-hidden': !rest || undefined };
  // The line as it fills with a smart cube: each stage done in its colour, the rest as by hand.
  const drawing = useMemo(() => {
    if (!cubed) return undefined;
    const done = stageParts(stages ?? [], lapMs);
    const from = done.at(-1)?.to ?? 0;
    return <OutlineParts shape={shape} parts={[...done, ...(from < 1 ? [{ key: 'now', colour: 'currentColor', from, to: 1 }] : [])]} />;
  }, [cubed, stages, lapMs, shape]);
  const meter = useMemo(() => (
    <>
      {inspecting && <OutlineFill shape={shape} ms={inspectionSeconds * 1000} since={inspectionSince ?? undefined} lateMs={inspectionCalls(inspectionSeconds)[1]} steps={inspectionSeconds} className={stage === 'inspection' ? '' : 'invisible'} />}
      {rest && last && <SolveMeter record={last} shape={shape} />}
      {stage === 'held' && <OutlineFill shape={shape} ms={HOLD_MS} className="to-held" />}
      {stage === 'ready' && <OutlineWhole shape={shape} className="to-ready" />}
      {stage === 'timing' && <OutlineFill shape={shape} ms={lapMs} since={timingSince ?? undefined} steps={60} className="to-running" drawing={drawing} />}
    </>
  ), [shape, inspecting, inspectionSeconds, inspectionSince, stage, timingSince, lapMs, last, rest, drawing]);
  return (
    <section data-ui="TimerSample" style={{ '--to-ratio': shape.height / shape.width } as CSSProperties} data-by={by} data-outline={outline} data-stage={stage} onPointerDown={onStop} data-solve-scaled aria-label={label}
      onContextMenu={(event) => event.preventDefault()} className="ts select-none touch-none [-webkit-touch-callout:none]">
      <div className="ts-set">
        <div className={`ts-scramble ${away.className}`} aria-hidden={away['aria-hidden']}>
          {scramble}
          {/* Why the smart cube is not connected, when something went wrong: over what is under the scramble, so nothing moves for it. */}
          <div className="pointer-events-none absolute inset-x-0 top-full z-[1]"><StatusLine>{status}</StatusLine></div>
        </div>
        <div className={`ts-cube ${cubed ? '' : away.className}`} aria-hidden={cubed ? undefined : away['aria-hidden']}><div className="ts-cube-box [--cube-fill:1]">{cube}</div></div>
        <div className="ts-timer">
          <TimerOutline shape={shape} meter={meter}
            onPress={onPress && ((event) => { if (!document.querySelector('[data-app-overlay]')) onPress(event); })}>
            {rest && last ? <LastTime key={last.id} record={last} history={history} fresh>{line}</LastTime> : (
              <>
                <AttemptTime timingSince={timingSince} inspectionSince={inspectionSince} inspectionSeconds={inspectionSeconds} hold={hold} shownMs={shownMs} />
                <div className="ts-line">{line}</div>
              </>
            )}
          </TimerOutline>
          <div data-ui="TimerSample.row" className={`ts-row ${cubed ? '' : away.className}`} aria-hidden={cubed ? undefined : away['aria-hidden']}>{actions}</div>
        </div>
      </div>
    </section>
  );
}
