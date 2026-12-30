'use client';

import { useCallback, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { HoldPhase } from '@/lib/hold-timer';
import { HOLD_MS, toneOf } from '@/lib/hold-timer';
import { noteTimerLeft } from '@/lib/result-arrival';
import { inspectionCall, inspectionCalls, inspectionShown, type InspectionSeconds } from '@/lib/solve/inspection';
import { getServerTimerSample, getTimerSample, setTimerSample, subscribeTimerSample, type TimerSampleId } from '@/lib/timer-sample';
import { StatusLine, useNow } from './SolveScreens';
import { TimerDigits } from './TimerDigits';
import { GUIDE, NOTICE_TEXT } from './ui';
import './timer-samples.css';

// SAMPLES, this branch only: three looks for a solve timed by hand, to try on
// a phone and choose from (`today` is the app's own, SolveFrame). In each the
// timer stands in one place from the scramble to the stop. Its outline is the
// area that starts (nothing outside it does; a running timer stops anywhere),
// one line inside it says the next action, and the outline is the only meter:
// the inspection used up, the hold filling, then a mark that goes round (or
// across) once a second.
//
// - a: the scramble, the cube and under them the timer in a ring. All but
//   the ring leaves with the first press.
// - b: the ring round the cube. The digits take the cube's place.
// - c: a panel as wide as the scramble's, in the app's own shape. The cube
//   stays while the inspection runs and leaves as the solve starts.
//
// What starts, stops and counts is ModeSolve's and useHoldTimer's, as today.
// The meters move by transforms alone (timer-samples.css), so nothing is
// worked out for a frame but the digits.

type Design = Exclude<TimerSampleId, 'today'>;

export const useTimerSample = () => useSyncExternalStore(subscribeTimerSample, getTimerSample, getServerTimerSample);

/** Words that break only at a space or, in Japanese, at a |. */
const breaking = (words: string) => words.split('|').flatMap((part, i) => (i === 0 ? [part] : [<wbr key={i} />, part]));

// In English and Japanese until one of the samples is chosen; then these go to messages.<locale>.ts.
const WORDS = {
  en: { inspect: 'Tap to inspect', hold: 'Hold to start', inspectKey: 'Space to inspect', holdKey: 'Hold Space to start' },
  ja: { inspect: 'タップで|インスペクション', hold: '長押しで|スタート', inspectKey: 'Space で|インスペクション', holdKey: 'Space 長押しで|スタート' },
};

const NAMES: Record<TimerSampleId, string> = { today: 'Today', a: 'A Ring', b: 'B Cube in ring', c: 'C Panel' };

/** The branch's switch between today's timer and the samples, in the header; away while timing, as the header's icons are. */
export function TimerSampleSwitch() {
  const design = useTimerSample();
  return (
    <span data-ui="TimerSampleSwitch" className="relative inline-flex h-control min-w-control items-center justify-center rounded-control border border-dashed border-zinc-400 px-item text-read font-medium text-body dark:border-zinc-500">
      {design === 'today' ? 'Today' : design.toUpperCase()}
      <select aria-label="Timer sample" value={design} onChange={(event) => setTimerSample(event.target.value as TimerSampleId)} className="absolute inset-0 w-full cursor-pointer text-lead opacity-0">
        {Object.entries(NAMES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </span>
  );
}

/** A half of the ring as an arc, turned into sight from behind its half's edge. */
const arc = (side: 'left' | 'right') => (
  <svg viewBox="0 0 100 100" className="ts-arc" aria-hidden><path d={side === 'left' ? 'M50 .7A49.3 49.3 0 0 0 50 99.3' : 'M50 .7A49.3 49.3 0 0 1 50 99.3'} /></svg>
);

/** A meter filling along the outline in `ms`: round the ring from its top, or across the panel from its left. */
function Fill({ panel, ms, lateMs, className }: { panel: boolean; ms: number; /** From here on it is amber. */ lateMs?: number; className: string }) {
  const style = { '--ts-ms': `${ms}ms`, ...(lateMs === undefined ? {} : { '--ts-late': `${lateMs}ms` }) } as CSSProperties;
  return (
    <span aria-hidden className={`ts-meter ${lateMs === undefined ? '' : 'ts-late'} ${className}`} style={style}>
      {panel ? <span className="ts-reveal"><span className="ts-edge" /></span> : (
        <>
          <span className="ts-half ts-half-first">{arc('left')}</span>
          <span className="ts-half ts-half-second">{arc('right')}</span>
        </>
      )}
    </span>
  );
}

/** What goes along the outline once a second while the solve is timed. */
function Traveller({ panel }: { panel: boolean }) {
  return (
    <span aria-hidden className="ts-meter ts-traveller">
      {panel ? <span className="ts-scan"><span className="ts-edge" /></span> : (
        <svg viewBox="0 0 100 100" className="ts-arc ts-turning"><path d="M50 .7A49.3 49.3 0 0 0 19 11.67" /></svg>
      )}
    </span>
  );
}

/** The digits and the inspection's name over them: the one part drawn again for each frame. */
function SampleDigits({ timingSince, inspectionSince, inspectionSeconds, hold }: {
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
  // As the screen goes with the solve stopped, the result's time comes from the digits' place (result-arrival.ts).
  const keepPlace = useCallback((label: HTMLDivElement | null) => {
    if (!label) return;
    return () => {
      const digits = label.nextElementSibling?.firstElementChild;
      if (label.hasAttribute('data-running') && digits) noteTimerLeft(digits, true);
    };
  }, []);
  return (
    <>
      <div ref={keepPlace} data-ui="TimerHead.label" data-running={timingSince !== null || undefined} className="ts-label">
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

export function TimerSample({ design, label, ready, inspectionOn, inspectionSince, inspectionSeconds, timingSince, hold, onPress, scramble, cube }: {
  design: Design;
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
}) {
  const { locale } = useT();
  const words = WORDS[locale === 'ja' ? 'ja' : 'en'];
  const tone = toneOf(hold);
  const inspecting = inspectionSince !== null && timingSince === null;
  const stage = timingSince !== null ? 'timing' : tone !== 'plain' ? tone : inspecting ? 'inspection' : 'rest';
  const panel = design === 'c';
  const rest = stage === 'rest';
  const next = !ready ? null : rest && inspectionOn ? [words.inspect, words.inspectKey] : rest || stage === 'inspection' ? [words.hold, words.holdKey] : null;
  // The cube leaves with the scramble, but beside the panel (c) it stays until the solve starts.
  const cubeGone = panel ? stage === 'timing' : !rest;
  const cubeBox = <div className={`ts-cube ${cubeGone ? 'ts-gone' : ''}`} aria-hidden={cubeGone || undefined}><div className="ts-cube-box [--cube-fill:1]">{cube}</div></div>;
  return (
    <section data-ui="TimerSample" data-design={design} data-stage={stage} data-solve-scaled aria-label={label}
      onContextMenu={(event) => event.preventDefault()} className="ts select-none touch-none [-webkit-touch-callout:none]">
      <div className="ts-set">
        <div className={`ts-scramble ${rest ? '' : 'ts-gone'}`} aria-hidden={!rest || undefined}>
          {scramble}
          {/* Why the smart cube is not connected, when something went wrong: over what is under the scramble, so nothing moves for it. */}
          <div className="pointer-events-none absolute inset-x-0 top-full z-[1]"><StatusLine /></div>
        </div>
        {design !== 'b' && cubeBox}
        <div data-ui="TimerSample.area" data-press-near className="ts-area"
          onPointerDown={onPress && ((event) => { if (!document.querySelector('[data-app-overlay]')) onPress(event); })}>
          {design === 'b' && cubeBox}
          {inspecting && <Fill key={inspectionSince} panel={panel} ms={inspectionSeconds * 1000} lateMs={inspectionCalls(inspectionSeconds)[1]} className={`ts-inspection ${stage === 'inspection' ? '' : 'invisible'}`} />}
          {stage === 'held' && <Fill panel={panel} ms={HOLD_MS} className="ts-held" />}
          {stage === 'ready' && <span aria-hidden className="ts-meter ts-ready" />}
          {stage === 'timing' && <Traveller panel={panel} />}
          <div className="ts-face">
            <SampleDigits timingSince={timingSince} inspectionSince={inspectionSince} inspectionSeconds={inspectionSeconds} hold={hold} />
            <div className="ts-line">
              {next && (
                <p key={next[0]} data-ui="TimerSample.next" className={`ts-next ${GUIDE}`}>
                  <span className="keyboard:hidden">{breaking(next[0])}</span><span className="hidden keyboard:inline">{breaking(next[1])}</span>
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
