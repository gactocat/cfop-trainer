'use client';

import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { HeldPlace } from '@/lib/replay-seek';
import { TimerDigits } from './TimerDigits';

/**
 * What a result's big clock shows while its solve is replayed
 * (ReplaySteps): the time recorded (`final`), the solve's clock where the
 * cube stands (`at`), or running from `origin` (performance.now when it read
 * 0) at `speed`, as the cube's moves are timed (`ms` until its first frame).
 * `start`: the time the line begins at while the cube is at no move yet, else null.
 * `held` is the time sought between two moves, in place of `ms`.
 */
export type ReplayClockMode =
  | { kind: 'final' }
  | { kind: 'at'; ms: number; start: number | null; held: HeldPlace }
  | { kind: 'run'; origin: number; speed: number; ms: number; held: HeldPlace };

const noPlace = () => null;
const noHand = () => false;
const noChange = () => () => {};

export const ReplayClockContext = createContext<ReplayClockMode | null>(null);

/**
 * A result's time in the big timer's digits, or under a replay, the
 * replay's clock: running a frame at a time while it plays, where the cube
 * stands when it rests after the start. Standing still at the start, played
 * before or not, and at the end it is the time recorded: a result shows its
 * result. With the knob in the hand it is the clock, at the very start too. A
 * time on the way is a shade lighter, so it does not read as the result. The time recorded is laid under it, unseen, so the digits keep
 * its width and place whatever they read (a minute's figures included).
 */
export function ReplayClock({ ms, size }: { ms: number; size?: 'lg' | 'inherit' }) {
  const mode = useContext(ReplayClockContext) ?? { kind: 'final' as const };
  const place = mode.kind === 'final' ? null : mode.held;
  const held = useSyncExternalStore(place?.subscribe ?? noChange, place?.get ?? noPlace, noPlace);
  const inHand = useSyncExternalStore(place?.subscribe ?? noChange, place?.inHand ?? noHand, noHand);
  const atStart = mode.kind === 'at' && mode.start !== null && !inHand && (held ?? mode.start) <= mode.start;
  const running = mode.kind === 'run' ? mode : null;
  const [tick, setTick] = useState<{ origin: number; ms: number } | null>(null);
  useEffect(() => {
    if (!running) return;
    let frame = 0;
    const draw = () => {
      setTick({ origin: running.origin, ms: (performance.now() - running.origin) * running.speed });
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [running?.origin, running?.speed]); // eslint-disable-line react-hooks/exhaustive-deps
  // Until its first frame, a run reads where it starts (its lead counts as 0).
  const shown = mode.kind === 'final' || atStart ? ms : mode.kind === 'run' && tick && tick.origin === mode.origin ? tick.ms : held ?? mode.ms;
  return (
    <span data-ui="ReplayClock" className="grid justify-items-end [&>*]:[grid-area:1/1]">
      <span aria-hidden className="invisible flex"><TimerDigits ms={ms} size={size} /></span>
      <TimerDigits ms={Math.min(ms, Math.max(0, shown))} tone={mode.kind === 'final' || atStart ? 'plain' : 'replay'} size={size} />
    </span>
  );
}
