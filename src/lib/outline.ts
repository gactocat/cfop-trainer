// The timer's outline as one closed path, whatever its shape: read once into
// points, and from them how a meter runs along it and where it begins.
// SAMPLE, this branch only so far.
//
// A meter is drawn by turning edges round the shape's middle (TimerOutline),
// which transforms alone can do. So that it goes along the path at one pace
// whatever the shape, the angle for each share of the path's length is worked
// out here. It asks one thing of a shape: seen from its middle, the path is
// met once in every direction (a circle, a rounded panel, a hexagon, a cube's
// outline; not a crescent or a spiral).

export interface OutlineShape {
  /** One closed path in a box of `width` x `height`, begun at its top's middle, clockwise. */
  d: string;
  width: number;
  height: number;
}

export type Point = readonly [x: number, y: number];

export interface OutlineTrace {
  /** Clockwise from straight above the middle, `length` the share of the whole, `angle` in degrees; from 0, 0 to 1, 360. */
  steps: readonly { length: number; angle: number }[];
  points: readonly Point[];
}

const SAMPLES = 360;

/** The path's points, evenly along it (in the browser: SVG's own reading of the path). */
export function pointsOf({ d }: OutlineShape): Point[] {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  const total = path.getTotalLength();
  return Array.from({ length: SAMPLES }, (_, i) => {
    const { x, y } = path.getPointAtLength((total * i) / SAMPLES);
    return [x, y] as const;
  });
}

/** Points along a closed path as a meter runs over them: clockwise, from straight above the middle. */
export function traceOf(points: readonly Point[], [cx, cy]: Point): OutlineTrace {
  const turns = (list: readonly Point[]) => list.reduce((sum, [x, y], i) => {
    const [u, v] = list[(i + 1) % list.length];
    return sum + (x * v - u * y);
  }, 0);
  const way = turns(points) >= 0 ? points : [...points].reverse();
  const angle = ([x, y]: Point) => (Math.atan2(x - cx, cy - y) * 180) / Math.PI;
  // The last point before straight above; the path is cut there, between it and the next.
  const at = way.findIndex((p, i) => angle(p) <= 0 && angle(p) > -90 && angle(way[(i + 1) % way.length]) > 0 && angle(way[(i + 1) % way.length]) < 90);
  if (at < 0) throw new Error('the outline does not go round its middle once');
  const [from, to] = [way[at], way[(at + 1) % way.length]];
  const share = -angle(from) / (angle(to) - angle(from) || 1);
  const top: Point = [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share];
  const ordered = [top, ...way.slice(at + 1), ...way.slice(0, at + 1)];
  let length = 0;
  let last = 0;
  const steps = [{ length: 0, angle: 0 }];
  ordered.slice(1).concat([top]).forEach((p, i, all) => {
    const [a, b] = i === 0 ? ordered[0] : all[i - 1];
    length += Math.hypot(p[0] - a, p[1] - b);
    last = i === all.length - 1 ? 360 : Math.max(last, (angle(p) + 360) % 360);
    steps.push({ length, angle: last });
  });
  return { steps: steps.map((s) => ({ length: s.length / length, angle: s.angle })), points: ordered };
}

/**
 * Fewer steps along the same way: those between which a straight line stays
 * within `off` degrees, and always the one straight under the middle, where
 * a meter's first half ends and its second begins (a circle has no other).
 */
export function keySteps({ steps: read }: OutlineTrace, off = 0.4): { length: number; angle: number }[] {
  const under = read.findIndex((s) => s.angle >= 180);
  const [a, b] = [read[under - 1], read[under]];
  const half = { angle: 180, length: a.length + ((b.length - a.length) * (180 - a.angle)) / (b.angle - a.angle) };
  return [...straightened([...read.slice(0, under), half], off), ...straightened([half, ...read.slice(under)], off).slice(1)];
}

function straightened(steps: OutlineTrace['steps'], off: number): { length: number; angle: number }[] {
  const kept = [steps[0]];
  let from = 0;
  for (let to = 2; to < steps.length; to++) {
    const [a, b] = [steps[from], steps[to]];
    const straight = steps.slice(from + 1, to).every((s) => Math.abs(a.angle + ((b.angle - a.angle) * (s.length - a.length)) / (b.length - a.length || 1) - s.angle) <= off);
    if (straight) continue;
    from = to - 1;
    kept.push(steps[from]);
  }
  return [...kept, steps[steps.length - 1]];
}
