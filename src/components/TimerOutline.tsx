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
 * (performance.now()), when it began. From `lateMs` on in the colour of a
 * warning. Without motion, in `steps`, or full at once.
 */
export function OutlineFill({ shape, ms, since, lateMs, steps, className }: { shape: OutlineShape; ms: number; since?: number; lateMs?: number; steps?: number; className: string }) {
  const { keys } = useOutline(shape);
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const timing: KeyframeAnimationOptions = { duration: ms, fill: 'both', ...(still() ? { easing: steps ? `steps(${steps})` : 'step-start' } : {}) };
    const bar = host.current!.querySelector('.to-bar > *');
    const running = bar ? [bar.animate([{ transform: 'translateX(-100%)' }, { transform: 'none' }], timing)]
      : [...host.current!.querySelectorAll<HTMLElement>('.to-edge')].flatMap((edge, i) => run(edge, keys, (angle) => Math.min(180, Math.max(0, angle - 180 * i)), timing));
    if (since !== undefined) for (const animation of running) animation.currentTime = Math.max(0, performance.now() - since);
    return () => running.forEach((animation) => animation.cancel());
  }, [keys, ms, since, steps]);
  return (
    <span ref={host} aria-hidden data-ui="TimerOutline.fill" className={`to-meter ${lateMs === undefined ? '' : 'to-late'} ${className}`} style={{ '--to-late': `${lateMs}ms` } as CSSProperties}>
      {shape.bar ? <span className="to-bar" style={barStyle(shape)}><span /></span> : <>
      <span className="to-half to-right"><span className="to-edge"><span className="to-back"><Path shape={shape} /></span></span></span>
      <span className="to-half to-left"><span className="to-edge"><span className="to-back"><Path shape={shape} /></span></span></span>
      </>}
    </span>
  );
}

/** The whole of it, still. */
export function OutlineWhole({ shape, className }: { shape: OutlineShape; className: string }) {
  return <span aria-hidden className={`to-meter ${className}`}>{shape.bar ? <span className="to-bar" style={barStyle(shape)}><span /></span> : <Path shape={shape} />}</span>;
}

/** The outline round `children`: `--to-width` wide (CSS), `meter` along it. A press inside the path calls `onPress`, one in its box's corners nothing. */
export function TimerOutline({ shape, onPress, meter, children }: { shape: OutlineShape; onPress?: (event: ReactPointerEvent) => void; meter?: ReactNode; children: ReactNode }) {
  const { digits, line } = useOutline(shape);
  return (
    <div data-ui="TimerOutline" className="to" style={{ '--to-ratio': shape.height / shape.width, '--to-digits': digits, '--to-line': line, '--to-under': shape.bar ? (shape.bar.y - shape.height / 2) / shape.width : 0 } as CSSProperties}>
      <svg viewBox={`0 0 ${shape.width} ${shape.height}`} className="to-path to-area" aria-hidden>
        <path data-ui="TimerOutline.area" data-press-near d={shape.d} onPointerDown={onPress} className={onPress ? 'cursor-pointer' : ''} />
      </svg>
      {shape.bar && <OutlineWhole shape={shape} className="to-base" />}
      {meter}
      <div className="to-inside">{children}</div>
    </div>
  );
}
