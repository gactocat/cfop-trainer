'use client';

import { useMemo, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useShownSolve } from '@/hooks/useSolves';
import { useT } from '@/hooks/useT';
import { HOLD_MS, toneOf, type HoldPhase } from '@/lib/hold-timer';
import { inspectionCall, inspectionCalls, inspectionShown, type InspectionSeconds } from '@/lib/solve/inspection';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { countedMs, solveStats } from '@/lib/solve/solve-stats';
import { NO_EVALUATION } from '@/lib/solve/solve-evaluation';
import { getLap, getServerLap, getServerTimerSample, getTimerSample, OUTLINES, setLap, setTimerSample, subscribeTimerSample, TIMER_SAMPLES, type LapId, type OutlineId, type TimerSampleId } from '@/lib/timer-sample';
import { AverageLine, EvaluationFreshContext, JudgedTime, StageEvaluationContext, useSolveEvaluation } from './SolveEvaluation';
import { StatusLine, useNow } from './SolveScreens';
import { TimerDigits } from './TimerDigits';
import { OutlineFill, OutlineWhole, TimerOutline } from './TimerOutline';
import { GUIDE, NOTICE_TEXT } from './ui';
import './timer-samples.css';

// SAMPLE, this branch only: a solve timed by hand on one screen, with no
// result after it. The scramble, its cube, the timer and one row under it.
// The timer stands in one place from the scramble to the stop and after it:
// as it stops, the next scramble and its cube are there at once, and it keeps
// the last time with the averages, the row under it that time's +2, DNF, Try
// again and Share.
//
// The timer's outline (TimerOutline, one path of any shape) is the area that
// starts (nothing outside it does; a running timer stops anywhere), one line
// inside it says the next action, and it is the only meter: the inspection
// used up, the hold filling, then the solve, one lap as long as the solver's
// own average (useLapMs); past it the line stays whole and quiet.
// From the first press all but the timer leaves, places kept.
//
// What starts, stops and counts is ModeSolve's and useHoldTimer's, as today.

export const useTimerSample = () => useSyncExternalStore(subscribeTimerSample, getTimerSample, getServerTimerSample);

const LAPS: readonly LapId[] = ['own', 'minute'];
const SWITCH = {
  en: { timer: 'Shape', lap: 'One lap of the line', today: 'Today', hexagon: 'Hexagon', circle: 'Circle', sticker: 'Sticker', line: 'Line', own: 'Own average', minute: '60 s' },
  ja: { timer: '形', lap: '線が 1 周する時間', today: '今のまま', hexagon: '六角形', circle: '円', sticker: 'ステッカー', line: 'ライン', own: '自分の平均', minute: '60 秒' },
};
const MINUTE = 60_000;

/** How long the line takes for one lap: the latest ao12, else ao5, else a minute. */
export function useLapMs(solves: readonly SolveRecord[]): number {
  const lap = useSyncExternalStore(subscribeTimerSample, getLap, getServerLap);
  return useMemo(() => {
    if (lap === 'minute') return MINUTE;
    const { ao5, ao12 } = solveStats(solves.map(countedMs));
    return [ao12, ao5].find((ms) => ms !== null && Number.isFinite(ms) && ms > 0) ?? MINUTE;
  }, [solves, lap]);
}

/** Words that break only at a space or, in Japanese, at a |. */
const breaking = (words: string) => words.split('|').flatMap((part, i) => (i === 0 ? [part] : [<wbr key={i} />, part]));

// In English and Japanese until the look is chosen; then these go to messages.<locale>.ts.
const WORDS = {
  en: { inspect: 'Tap to inspect', hold: 'Hold to start', inspectKey: 'Space to inspect', holdKey: 'Hold Space to start' },
  ja: { inspect: 'タップで|インスペクション', hold: '長押しで|スタート', inspectKey: 'Space で|インスペクション', holdKey: 'Space 長押しで|スタート' },
};

/** The branch's switch between today's timer and the new one, by its outline, in the header; away while timing, as the header's icons are. */
export function TimerSampleSwitch() {
  const sample = useTimerSample();
  const lap = useSyncExternalStore(subscribeTimerSample, getLap, getServerLap);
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
        <div className="ts-over">
          {evaluation && (evaluation.ao5 || evaluation.ao12) && <div data-ui="TimerSample.averages" className="ts-averages"><AverageLine ao5={evaluation.ao5} ao12={evaluation.ao12} /></div>}
        </div>
        <div className="ts-digits" data-ui="TimerSample.last">
          <JudgedTime judgement={evaluation?.time ?? null} fresh={fresh}>
            {record.penalty === 'dnf' ? <TimerDigits size="inherit" text="DNF" />
              : <TimerDigits size="inherit" ms={record.ms + (record.penalty === 'plus2' ? 2000 : 0)} suffix={record.penalty === 'plus2' ? '+' : undefined} />}
          </JudgedTime>
        </div>
        <div className="ts-line">{children}</div>
      </EvaluationFreshContext.Provider>
    </StageEvaluationContext.Provider>
  );
}

/** The digits of an attempt, the inspection's name over them: the one part drawn again for each frame. */
function AttemptTime({ timingSince, inspectionSince, inspectionSeconds, hold }: {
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
          : <TimerDigits size="inherit" tone={toneOf(hold)} ms={timingSince === null ? 0 : Math.max(0, now - timingSince)} />}
      </div>
    </>
  );
}

export function TimerSample({ outline, label, ready, inspectionOn, inspectionSince, inspectionSeconds, timingSince, hold, onPress, scramble, cube, last, history, lapMs, actions }: {
  outline: OutlineId;
  label: string;
  /** There is a scramble, so a press starts. */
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
  /** What the last solve offers, in the row under the timer. */
  actions: ReactNode;
}) {
  const { locale } = useT();
  const words = WORDS[locale === 'ja' ? 'ja' : 'en'];
  const shape = OUTLINES[outline];
  const tone = toneOf(hold);
  const inspecting = inspectionSince !== null && timingSince === null;
  const stage = timingSince !== null ? 'timing' : tone !== 'plain' ? tone : inspecting ? 'inspection' : 'rest';
  const rest = stage === 'rest';
  const next = !ready ? null : rest && inspectionOn ? [words.inspect, words.inspectKey] : rest || stage === 'inspection' ? [words.hold, words.holdKey] : null;
  const line = next && (
    <p key={next[0]} data-ui="TimerSample.next" className={`ts-next ${GUIDE}`}>
      <span className="keyboard:hidden">{breaking(next[0])}</span><span className="hidden keyboard:inline">{breaking(next[1])}</span>
    </p>
  );
  const away = { className: rest ? '' : 'ts-gone', 'aria-hidden': !rest || undefined };
  const meter = useMemo(() => (
    <>
      {inspecting && <OutlineFill shape={shape} ms={inspectionSeconds * 1000} since={inspectionSince ?? undefined} lateMs={inspectionCalls(inspectionSeconds)[1]} steps={inspectionSeconds} className={stage === 'inspection' ? '' : 'invisible'} />}
      {stage === 'held' && <OutlineFill shape={shape} ms={HOLD_MS} className="to-held" />}
      {stage === 'ready' && <OutlineWhole shape={shape} className="to-ready" />}
      {stage === 'timing' && <OutlineFill shape={shape} ms={lapMs} since={timingSince ?? undefined} steps={60} className="to-running" />}
    </>
  ), [shape, inspecting, inspectionSeconds, inspectionSince, stage, timingSince, lapMs]);
  return (
    <section data-ui="TimerSample" data-outline={outline} data-stage={stage} data-solve-scaled aria-label={label}
      onContextMenu={(event) => event.preventDefault()} className="ts select-none touch-none [-webkit-touch-callout:none]">
      <div className="ts-set">
        <div className={`ts-scramble ${away.className}`} aria-hidden={away['aria-hidden']}>
          {scramble}
          {/* Why the smart cube is not connected, when something went wrong: over what is under the scramble, so nothing moves for it. */}
          <div className="pointer-events-none absolute inset-x-0 top-full z-[1]"><StatusLine /></div>
        </div>
        <div className={`ts-cube ${away.className}`} aria-hidden={away['aria-hidden']}><div className="ts-cube-box [--cube-fill:1]">{cube}</div></div>
        <div className="ts-timer">
          <TimerOutline shape={shape} meter={meter}
            onPress={onPress && ((event) => { if (!document.querySelector('[data-app-overlay]')) onPress(event); })}>
            {rest && last ? <LastTime key={last.id} record={last} history={history} fresh>{line}</LastTime> : (
              <>
                <AttemptTime timingSince={timingSince} inspectionSince={inspectionSince} inspectionSeconds={inspectionSeconds} hold={hold} />
                <div className="ts-line">{line}</div>
              </>
            )}
          </TimerOutline>
          <div data-ui="TimerSample.row" className={`ts-row ${away.className}`} aria-hidden={away['aria-hidden']}>{last && actions}</div>
        </div>
      </div>
    </section>
  );
}
