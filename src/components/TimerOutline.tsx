'use client';

import { useLayoutEffect, useMemo, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { keySteps, pointsOf, traceOf, type OutlineShape } from '@/lib/outline';

// SAMPLE, this branch only: the timer's round button (TimerRing), a disc that
// is pressed in a ring that is the meter, a gap between them as a camera's
// shutter has it. Where nothing is pressed (a solve running, a smart cube)
// there is no disc, so a disc always says "press here".
//
// The ring is one closed path of any shape (lib/outline.ts). Its meter is a
// second drawing of the path, still, seen through an edge that turns round
// the shape's middle: the edge's box turns and what is in it turns back as
// much. Those are transforms alone, so the page's thread has no part in them,
// and their keyframes come from the path, so the meter goes along any shape at
// one pace.

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const turn = (degrees: number) => `rotate(${degrees.toFixed(2)}deg)`;

const useKeys = (shape: OutlineShape) => useMemo(() => keySteps(traceOf(pointsOf(shape), [shape.width / 2, shape.height / 2])), [shape]);
type Keys = ReturnType<typeof useKeys>;

const Path = ({ shape, className = '' }: { shape: OutlineShape; className?: string }) => (
  <svg viewBox={`0 0 ${shape.width} ${shape.height}`} className={`to-path ${className}`} aria-hidden><path d={shape.d} /></svg>
);

/** Turns `edge` to each angle in turn, and what is in it the other way. */
function run(edge: HTMLElement, keys: Keys, angleOf: (angle: number) => number, timing: KeyframeAnimationOptions) {
  const frames = (sign: number) => keys.map(({ length, angle }) => ({ offset: length, transform: turn(sign * angleOf(angle)) }));
  return [edge.animate(frames(1), timing), edge.firstElementChild!.animate(frames(-1), timing)];
}

/**
 * The ring filling, clockwise from its top, over `ms`; from `since`
 * (performance.now()), when it began, or standing still at `at`. From
 * `lateMs` on in the colour of a warning. Without motion, in `steps`, or
 * full at once. `drawing` is what comes into sight, the line itself without
 * one; it may change while the meter runs.
 */
export function OutlineFill({ shape, ms, since, at, lateMs, steps, className, drawing }: { shape: OutlineShape; ms: number; since?: number; at?: number; lateMs?: number; steps?: number; className: string; drawing?: ReactNode }) {
  const keys = useKeys(shape);
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const timing: KeyframeAnimationOptions = { duration: ms, fill: 'both', ...(still() ? { easing: steps ? `steps(${steps})` : 'step-start' } : {}) };
    const running = [...host.current!.querySelectorAll<HTMLElement>('.to-edge')].flatMap((edge, i) => run(edge, keys, (angle) => Math.min(180, Math.max(0, angle - 180 * i)), timing));
    for (const animation of running) {
      if (at !== undefined) {
        animation.pause();
        animation.currentTime = Math.min(ms, Math.max(0, at));
      } else if (since !== undefined) animation.currentTime = performance.now() - since;
    }
    return () => running.forEach((animation) => animation.cancel());
  }, [keys, ms, since, at, steps]);
  const seen = drawing ?? <Path shape={shape} />;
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
export function OutlineParts({ shape, parts }: { shape: OutlineShape; parts: readonly OutlinePart[] }) {
  return (
    <svg viewBox={`0 0 ${shape.width} ${shape.height}`} className="to-path to-stretches" aria-hidden>
      {parts.map((part) => <path key={part.key} data-part={part.key} d={shape.d} pathLength={1} style={dash(part)} />)}
    </svg>
  );
}

/** The whole ring in the meter's place, or its stretches. */
export function OutlineWhole({ shape, className = '', parts }: { shape: OutlineShape; className?: string; parts?: readonly OutlinePart[] }) {
  return <span aria-hidden className={`to-meter ${className}`}>{parts ? <OutlineParts shape={shape} parts={parts} /> : <Path shape={shape} />}</span>;
}

/**
 * The timer's button round `children`, `--to-width` wide (CSS). `onPress`: a
 * press on it starts, so it has its disc, which goes down at once under the
 * finger (`down`: under a key), whatever the page is busy with otherwise;
 * nothing waits for it. Without `onPress` the ring and what is in it alone.
 * The area that is pressed is the whole of the ring and never moves; the
 * disc's parts are drawing. `track`: the ring stands there, whatever the meter.
 */
export function TimerRing({ shape, look, label, onPress, down = false, track, meter, children }: { shape: OutlineShape; look: string; label: string; onPress?: (event: ReactPointerEvent) => void; down?: boolean; track: boolean; meter?: ReactNode; children: ReactNode }) {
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
      <Path shape={shape} className={`to-track ${track ? '' : 'to-gone'}`} />
      {meter}
      {onPress && <div data-ui="TimerRing.area" data-press-near role="button" tabIndex={0} aria-label={label} onPointerDown={press} className="to-area press-none" />}
      <div className="to-inside">{children}</div>
    </div>
  );
}
