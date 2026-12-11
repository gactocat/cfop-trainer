// The light theme's body under a last layer's side strips (developer note
// 39d0dfb1): a cross whose arms carry each side's strips, its rim one width
// all round (the top face's frame, between a strip and the top face, outside
// a strip and at its ends), 1.25 times the gap between stickers. Drawn by the
// lists' flat cases (components/FlatCase.tsx) and the share image's last
// layer (lib/share-image/card.tsx). The dark theme keeps its strips floating.
//
// Coordinates are centred on the top face, y down, in the caller's units.

/** The rim as a multiple of the gap between stickers. */
export const LEDGE_RIM_OF_GAP = 1.25;

export interface LedgeInput {
  /** Half the top face's stickers, edge to edge (and half a side's row of strips). */
  length: number;
  /** The rim's width. */
  rim: number;
  /** A strip's thickness. */
  strip: number;
  /** A strip's corner radius. */
  stripRadius: number;
}

export interface Ledge {
  /** The body's outline, drawn under the top face's stickers and the strips. */
  path: string;
  /** How far from the centre a strip's inner edge is. */
  inner: number;
  /** The farthest the drawing reaches from the centre. */
  extent: number;
}

const f = (n: number) => n.toFixed(4);

/** A polygon with each corner cut by its radius and rounded. */
function roundedPolygon(pts: [number, number][], radii: number[]): string {
  const toward = (p: number[], q: number[], d: number): [number, number] => {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [p[0] + ((q[0] - p[0]) * d) / len, p[1] + ((q[1] - p[1]) * d) / len];
  };
  let d = '';
  pts.forEach((p, i) => {
    const r = radii[i];
    const a = toward(p, pts[(i + pts.length - 1) % pts.length], r);
    const b = toward(p, pts[(i + 1) % pts.length], r);
    // A cubic whose handles reach 0.552 of the way to the corner is a quarter circle.
    const k = 0.5523;
    const c1 = [a[0] + (p[0] - a[0]) * k, a[1] + (p[1] - a[1]) * k];
    const c2 = [b[0] + (p[0] - b[0]) * k, b[1] + (p[1] - b[1]) * k];
    d += `${i ? 'L' : 'M'}${f(a[0])} ${f(a[1])}C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(b[0])} ${f(b[1])}`;
  });
  return `${d}Z`;
}

/** A rectangle with circular corners. */
export function roundedRect(x0: number, y0: number, x1: number, y1: number, r: number): string {
  return roundedPolygon([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], [r, r, r, r]);
}

/**
 * The cross: its arms end round the strips' corners, grown by the rim; the
 * corners between arms are sharp but for a small fillet.
 */
export function stripLedge({ length, rim, strip, stripRadius }: LedgeInput): Ledge {
  const a = length + rim;
  const c = a + strip + rim;
  const out = stripRadius + rim;
  const fillet = rim * 0.5;
  const pts: [number, number][] = [
    [-a, -c], [a, -c], [a, -a], [c, -a], [c, a], [a, a], [a, c], [-a, c], [-a, a], [-c, a], [-c, -a], [-a, -a],
  ];
  const radii = [out, out, fillet, out, out, fillet, out, out, fillet, out, out, fillet];
  return { path: roundedPolygon(pts, radii), inner: a, extent: c };
}
