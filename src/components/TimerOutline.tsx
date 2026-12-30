'use client';

import { useLayoutEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';

// SAMPLE, this branch only: the timer's round button (TimerRing), a disc that
// is pressed in a ring that is the meter, a gap between them as a camera's
// shutter has it. Where nothing is pressed (a solve running, a smart cube)
// there is no disc, so a disc always says "press here".
//
// The ring's meter is a second drawing of it, still, seen through an edge
// that turns round its middle: the edge's box turns and what is in it turns
// back as much. Those are transforms alone, so the page's thread has no part
// in them.

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** From its top clockwise, in a box of 100 by 100. */
const RING = 'M50 0A50 50 0 0 1 50 100A50 50 0 0 1 50 0Z';

const Path = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 100 100" className={`to-path ${className}`} aria-hidden><path d={RING} /></svg>
);

/** Turns `edge` over its half of the ring, the first or the second half of the time, and what is in it the other way. */
function run(edge: HTMLElement, second: boolean, timing: KeyframeAnimationOptions) {
  const frames = (degrees: number) => [0, second ? 0 : degrees, degrees].map((angle, i) => ({ offset: i / 2, transform: `rotate(${angle}deg)` }));
  return [edge.animate(frames(180), timing), edge.firstElementChild!.animate(frames(-180), timing)];
}

/**
 * The ring filling, clockwise from its top, over `ms`; from `since`
 * (performance.now()), when it began, or standing still at `at`. From
 * `lateMs` on in the colour of a warning. Without motion, in `steps`, or
 * full at once. `drawing` is what comes into sight, the line itself without
 * one; it may change while the meter runs.
 */
export function OutlineFill({ ms, since, at, lateMs, steps, className, drawing }: { ms: number; since?: number; at?: number; lateMs?: number; steps?: number; className: string; drawing?: ReactNode }) {
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const timing: KeyframeAnimationOptions = { duration: ms, fill: 'both', ...(still() ? { easing: steps ? `steps(${steps})` : 'step-start' } : {}) };
    const running = [...host.current!.querySelectorAll<HTMLElement>('.to-edge')].flatMap((edge, i) => run(edge, i === 1, timing));
    for (const animation of running) {
      if (at !== undefined) {
        animation.pause();
        animation.currentTime = Math.min(ms, Math.max(0, at));
      } else if (since !== undefined) animation.currentTime = performance.now() - since;
    }
    return () => running.forEach((animation) => animation.cancel());
  }, [ms, since, at, steps]);
  const seen = drawing ?? <Path />;
  return (
    <span ref={host} aria-hidden data-ui="TimerRing.fill" className={`to-meter ${lateMs === undefined ? '' : 'to-late'} ${className}`} style={{ '--to-late': `${lateMs}ms` } as CSSProperties}>
      <span className="to-half to-right"><span className="to-edge"><span className="to-back">{seen}</span></span></span>
      <span className="to-half to-left"><span className="to-edge"><span className="to-back">{seen}</span></span></span>
    </span>
  );
}

/** A stretch of the ring: `from` and `to` as shares of its length. */
export interface OutlinePart { key: string; from: number; to: number }

/** The cut between two stretches, in shares of the length: seen, and no part of a time. */
const CUT = 0.018;

/** A part without half a cut at each end; never less than a mark. */
function dash({ from, to }: OutlinePart) {
  const [a, b] = to - from > 1.5 * CUT ? [from + CUT / 2, to - CUT / 2] : [from + CUT / 4, Math.max(to - CUT / 4, from + CUT * 0.75)];
  return { strokeDasharray: `${(b - a).toFixed(4)} 2`, strokeDashoffset: (-a).toFixed(4) };
}

/** The ring cut into stretches, as a drawing: for a meter to bring into sight, or whole. */
export function OutlineParts({ parts }: { parts: readonly OutlinePart[] }) {
  return (
    <svg viewBox="0 0 100 100" className="to-path to-stretches" aria-hidden>
      {parts.map((part) => <path key={part.key} data-part={part.key} d={RING} pathLength={1} style={dash(part)} />)}
    </svg>
  );
}

/** The whole ring in the meter's place, or its stretches. */
export function OutlineWhole({ className = '', parts }: { className?: string; parts?: readonly OutlinePart[] }) {
  return <span aria-hidden className={`to-meter ${className}`}>{parts ? <OutlineParts parts={parts} /> : <Path />}</span>;
}

/**
 * The timer's button round `children`, `--to-width` wide (CSS). `onPress`: a
 * press on it starts, so it has its disc, which goes down at once under the
 * finger (`down`: under a key), whatever the page is busy with otherwise;
 * nothing waits for it. Without `onPress` the ring and what is in it alone.
 * The area that is pressed is the whole of the ring and never moves; the
 * disc's parts are drawing. `track`: the ring stands there, whatever the meter.
 */
export function TimerRing({ look, label, onPress, down = false, track, meter, children }: { look: string; label: string; onPress?: (event: ReactPointerEvent) => void; down?: boolean; track: boolean; meter?: ReactNode; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const press = (event: ReactPointerEvent) => {
    onPress?.(event);
    const ring = host.current!;
    ring.dataset.down = '';
    const up = (over: PointerEvent) => {
      if (over.pointerId !== event.pointerId) return;
      delete ring.dataset.down;
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
  };
  return (
    <div ref={host} data-ui="TimerRing" data-look={look} data-key-down={down || undefined} className="to">
      <span aria-hidden data-ui="TimerRing.disc" className={`to-disc ${onPress ? '' : 'to-gone'}`}>
        <span className="to-side" />
        <span className="to-face"><span className="to-rim" /><span className="to-rim to-rim-down" /><span className="to-flat" /><span className="to-flat to-flat-down" /></span>
      </span>
      <Path className={`to-track ${track ? '' : 'to-gone'}`} />
      {meter}
      {onPress && <div data-ui="TimerRing.area" data-press-near role="button" tabIndex={0} aria-label={label} onPointerDown={press} className="to-area press-none" />}
      <div className="to-inside">{children}</div>
    </div>
  );
}
