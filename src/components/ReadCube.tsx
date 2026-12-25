'use client';

// The cube as the camera has read it so far (docs/camera-solve.md): flat, as
// the lists' cases are, from the front corner and from the one behind it, so
// that all six sides are there. What was not read is grey, so a side that is
// still to be shown is seen at a glance.

import { useMemo } from 'react';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import { faceAxes, FLAT_HALF, FLAT_STICKER, playerProjector, roundedHull, roundedSquare, toPath, type Vec } from '@/lib/flat-cube';
import { FACE_COLOUR, type Frame } from '@/lib/smart-cube/holding';
import { CELLS, FACELET_AT, FACELET_FACES } from '@/lib/video-reader/cube-tables';
import { UNKNOWN } from '@/lib/video-reader/read-state';

const SIDES = [[0, 1, 0], [0, 0, 1], [1, 0, 0]] as const satisfies readonly Vec[];
const CORNERS: Vec[] = [-1.5, 1.5].flatMap((x) => [-1.5, 1.5].flatMap((y) => [-1.5, 1.5].map((z): Vec => [x, y, z])));
/** The same place on the cube tipped over so that the corner behind comes to the front. */
const behind = ([x, y, z]: Vec): Vec => [-z || 0, -y || 0, -x || 0];
const project = playerProjector(FLAT_HALF);
const BODY = roundedHull(CORNERS.map(project), 0.07);
const facelets = new Map(FACELET_AT.map(({ cubie, normal }, i) => [String([cubie, normal]), i]));

/** Both views' stickers: where they are drawn, and what they are on a cube held white up, green in front. */
const STICKERS = [false, true].map((back) => SIDES.flatMap((n) => {
  const [a, b] = faceAxes(n);
  return [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => {
    const at = (depth: number): Vec => [n[0] * depth + a[0] * i + b[0] * j, n[1] * depth + a[1] * i + b[1] * j, n[2] * depth + a[2] * i + b[2] * j];
    return {
      d: toPath(roundedSquare(at(1.5), a, b, 0.5 * FLAT_STICKER.size, FLAT_STICKER.radius).map(project)),
      cubie: back ? behind(at(1)) : at(1), normal: back ? behind([...n]) : [...n] as Vec,
    };
  }));
}));

/** The way a face points, on a cube held white up, green in front. */
const POINTS: Record<string, Vec> = { U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1] };

export function ReadCube({ read, frame, className = '' }: { read: Uint8Array | null; frame: Frame; className?: string }) {
  // Held as the scramble is: which of the cube's own places each drawn one is.
  const views = useMemo(() => {
    const [x, y, z] = [POINTS[frame.R], POINTS[frame.U], POINTS[frame.F]];
    const own = (v: Vec): Vec => [0, 1, 2].map((i) => x[i] * v[0] + y[i] * v[1] + z[i] * v[2] || 0) as Vec;
    return STICKERS.map((view) => view.map(({ d, cubie, normal }) => ({ d, facelet: facelets.get(String([own(cubie), own(normal)]))! })));
  }, [frame]);
  const sides = read ? Array.from({ length: 6 }, (_, face) => read.subarray(face * CELLS, (face + 1) * CELLS)).filter((cells) => cells.filter((colour) => colour !== UNKNOWN).length > CELLS / 2).length : 0;
  return (
    <svg data-ui="ReadCube" data-sides={sides} role="img" aria-label={`読み取った並び。6 面のうち ${sides} 面。`} viewBox={`${-FLAT_HALF} ${-FLAT_HALF} ${4 * FLAT_HALF} ${2 * FLAT_HALF}`} className={`max-h-full w-full ${className}`}>
      {views.map((view, i) => (
        <g key={i} transform={i ? `translate(${2 * FLAT_HALF} 0)` : undefined}>
          <path d={BODY} className="fill-zinc-500 dark:fill-zinc-700" />
          {view.map(({ d, facelet }) => {
            // Which face it is, its centre tells before it was seen.
            const colour = facelet % CELLS === 4 ? Math.floor(facelet / CELLS) : read?.[facelet] ?? UNKNOWN;
            return <path key={facelet} d={d} fill={colour === UNKNOWN ? undefined : STICKER_COLOURS[FACE_COLOUR[FACELET_FACES[colour]]]} className={colour === UNKNOWN ? 'fill-[#babac1] dark:fill-zinc-500' : undefined} />;
          })}
        </g>
      ))}
    </svg>
  );
}
