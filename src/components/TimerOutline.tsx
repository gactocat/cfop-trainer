'use client';

import { useLayoutEffect, useMemo, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { keySteps, pointsOf, textSize, traceOf, widthAt, type OutlineShape } from '@/lib/outline';

// SAMPLE, this branch only: the timer's outline, one closed path of any shape
// (lib/outline.ts). The path is the area that is pressed, exactly; along it
// runs the one meter; inside it is what the timer shows, the digits as large
// as the shape has room for.
//
// The meter is a second drawing of the path, still, seen through an edge that
// turns round the shape's middle: the edge's box turns and what is in it
// turns back as much. Those are transforms alone, so the page's thread has no
// part in them, and their keyframes come from the path, so the meter goes
// along any shape at one pace.

/** The most a time is wide: 1:02.345 with the + of a +2, and a little air, in the digits' own size. */
const DIGITS_EM = 5.4;

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const turn = (degrees: number) => `rotate(${degrees.toFixed(2)}deg)`;

function useOutline(shape: OutlineShape) {
  return useMemo(() => {
    const trace = traceOf(pointsOf(shape), [shape.width / 2, shape.height / 2]);
    return {
      keys: keySteps(trace),
      digits: textSize(trace.points, shape, DIGITS_EM),
      line: widthAt(trace.points, shape.height * 0.78, shape.width / 2) / shape.width,
    };
  }, [shape]);
}
type Keys = ReturnType<typeof useOutline>['keys'];

const Path = ({ shape }: { shape: OutlineShape }) => (
  <svg viewBox={`0 0 ${shape.width} ${shape.height}`} className="to-path" aria-hidden><path d={shape.d} /></svg>
);

/** Turns `edge` to each angle in turn, and what is in it the other way. */
function run(edge: HTMLElement, keys: Keys, angleOf: (angle: number) => number, timing: KeyframeAnimationOptions) {
  const frames = (sign: number) => keys.map(({ length, angle }) => ({ offset: length, transform: turn(sign * angleOf(angle)) }));
  return [edge.animate(frames(1), timing), edge.firstElementChild!.animate(frames(-1), timing)];
}

/** The level line of a shape that has one, as a box in the shape's own. */
const barStyle = ({ width, height, bar }: OutlineShape): CSSProperties => ({ left: `${(bar!.x / width) * 100}%`, right: `${(bar!.x / width) * 100}%`, top: `${(bar!.y / height) * 100}%` });

/**
 * The outline filling, clockwise from its top, over `ms`; from `since`
 * (performance.now()), when it began, or standing still at `at`. From
 * `lateMs` on in the colour of a warning. Without motion, in `steps`, or
 * full at once. `drawing` is what comes into sight, the line itself without
 * one; it may change while the meter runs.
 */
export function OutlineFill({ shape, ms, since, at, lateMs, steps, className, drawing }: { shape: OutlineShape; ms: number; since?: number; at?: number; lateMs?: number; steps?: number; className: string; drawing?: ReactNode }) {
  const { keys } = useOutline(shape);
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const timing: KeyframeAnimationOptions = { duration: ms, fill: 'both', ...(still() ? { easing: steps ? `steps(${steps})` : 'step-start' } : {}) };
    const bar = host.current!.querySelector('.to-edge-bar');
    const running = bar ? [bar.animate([{ transform: 'translateX(-100%)' }, { transform: 'none' }], timing), bar.firstElementChild!.animate([{ transform: 'translateX(100%)' }, { transform: 'none' }], timing)]
      : [...host.current!.querySelectorAll<HTMLElement>('.to-edge')].flatMap((edge, i) => run(edge, keys, (angle) => Math.min(180, Math.max(0, angle - 180 * i)), timing));
    for (const animation of running) {
      if (at !== undefined) {
        animation.pause();
        animation.currentTime = Math.min(ms, Math.max(0, at));
      } else if (since !== undefined) animation.currentTime = performance.now() - since;
    }
    return () => running.forEach((animation) => animation.cancel());
  }, [keys, ms, since, at, steps]);
  const seen = drawing ?? (shape.bar ? <span className="to-bar-full" /> : <Path shape={shape} />);
  return (
    <span ref={host} aria-hidden data-ui="TimerOutline.fill" className={`to-meter ${lateMs === undefined ? '' : 'to-late'} ${className}`} style={{ '--to-late': `${lateMs}ms` } as CSSProperties}>
      {shape.bar ? <span className="to-bar" style={barStyle(shape)}><span className="to-edge-bar"><span>{seen}</span></span></span> : <>
        <span className="to-half to-right"><span className="to-edge"><span className="to-back">{seen}</span></span></span>
        <span className="to-half to-left"><span className="to-edge"><span className="to-back">{seen}</span></span></span>
      </>}
    </span>
  );
}

/** A stretch of the outline in a colour of its own: `from` and `to` as shares of its length. */
export interface OutlinePart { key: string; colour: string; from: number; to: number }

/** Between two stretches, in shares of the length: seen, and no part of a time. */
const GAP = 0.007;

const dash = (from: number, to: number) => ({ strokeDasharray: `${Math.max(0, to - from).toFixed(4)} 2`, strokeDashoffset: (-from).toFixed(4) });
/** A part without half a gap at each end that another part touches; never less than a mark. */
const trimmed = ({ from, to }: { from: number; to: number }, gap: number) => {
  const [a, b] = [from > 0 ? from + gap / 2 : 0, to < 1 ? to - gap / 2 : 1];
  return b - a > gap / 2 ? [a, b] : [from, Math.max(to, from + gap / 2)];
};

/**
 * The outline in stretches, each in its colour, as a drawing: for a meter to
 * bring into sight, or whole. `spread` is where each stood on the meter as
 * the solve stopped: they go from there to their places, once.
 */
export function OutlineParts({ shape, parts, spread, gap = GAP }: { shape: OutlineShape; parts: readonly OutlinePart[]; spread?: readonly OutlinePart[]; gap?: number }) {
  const host = useRef<HTMLSpanElement>(null);
  const start = useRef(spread);
  useLayoutEffect(() => {
    if (!start.current || still()) return;
    const from = new Map(start.current.map((part) => [part.key, trimmed(part, gap)]));
    start.current = undefined;
    for (const element of host.current!.querySelectorAll<SVGPathElement | HTMLElement>('[data-part]')) {
      const was = from.get(element.dataset.part!);
      if (!was) continue;
      const frame = shape.bar ? { left: `${was[0] * 100}%`, width: `${(was[1] - was[0]) * 100}%` } : dash(was[0], was[1]);
      element.animate([frame, {}], { duration: 420, easing: 'cubic-bezier(.3,0,.2,1)' });
    }
  }, [shape, gap]);
  return (
    <span ref={host} className="contents">
      {shape.bar ? <span className="to-bar-full to-stretches">{parts.map((part) => {
        const [from, to] = trimmed(part, gap);
        return <span key={part.key} data-part={part.key} style={{ left: `${from * 100}%`, width: `${(to - from) * 100}%`, background: part.colour }} />;
      })}</span> : (
        <svg viewBox={`0 0 ${shape.width} ${shape.height}`} className="to-path to-stretches" aria-hidden>
          {parts.map((part) => {
            const [from, to] = trimmed(part, gap);
            return <path key={part.key} data-part={part.key} d={shape.d} pathLength={1} stroke={part.colour} style={dash(from, to)} />;
          })}
        </svg>
      )}
    </span>
  );
}

/** The stretches in the outline's own place, in full sight. */
export function OutlineStretches({ className = '', ...drawing }: Parameters<typeof OutlineParts>[0] & { className?: string }) {
  return (
    <span aria-hidden className={`to-meter ${className}`}>
      {drawing.shape.bar ? <span className="to-bar" style={barStyle(drawing.shape)}><OutlineParts {...drawing} /></span> : <OutlineParts {...drawing} />}
    </span>
  );
}

/** The whole of it, still. */
export function OutlineWhole({ shape, className }: { shape: OutlineShape; className: string }) {
  return <span aria-hidden className={`to-meter ${className}`}>{shape.bar ? <span className="to-bar" style={barStyle(shape)}><span className="to-bar-full" /></span> : <Path shape={shape} />}</span>;
}

/** The outline round `children`: `--to-width` wide (CSS), `meter` along it. A press inside the path calls `onPress`, one in its box's corners nothing; without `onPress` it is a line and no surface, as nothing is pressed. */
export function TimerOutline({ shape, onPress, meter, children }: { shape: OutlineShape; onPress?: (event: ReactPointerEvent) => void; meter?: ReactNode; children: ReactNode }) {
  const { digits, line } = useOutline(shape);
  return (
    <div data-ui="TimerOutline" data-still={onPress ? undefined : ''} className="to" style={{ '--to-ratio': shape.height / shape.width, '--to-digits': digits, '--to-line': line, '--to-under': shape.bar ? (shape.bar.y - shape.height / 2) / shape.width : 0 } as CSSProperties}>
      <svg viewBox={`0 0 ${shape.width} ${shape.height}`} className="to-path to-area" aria-hidden>
        <path data-ui="TimerOutline.area" data-press-near d={shape.d} onPointerDown={onPress} className={onPress ? 'cursor-pointer' : ''} />
      </svg>
      {shape.bar && <OutlineWhole shape={shape} className="to-base" />}
      {meter}
      <div className="to-inside">{children}</div>
    </div>
  );
}
