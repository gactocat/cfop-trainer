'use client';

import { useT } from '@/hooks/useT';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import { faceAxes, FLAT_HALF, FLAT_STICKER, playerProjector, roundedHull, roundedSquare, toPath, type Vec } from '@/lib/flat-cube';
import { cornerPlace, edgePlace, FLAT_VIEWS, seenFrom, stateStickers, type FlatView, type StateSticker } from '@/lib/flat-state';
import type { StopScene } from '@/lib/drills/lookahead-moves';

// The cube at a stop of the F2L lookahead drill, drawn flat (no WebGL, so
// nothing to load or let go): held as the moves are written, from the front
// right as the app's 3D cubes are, and beside it from the corner opposite,
// so the two show every side once. The pair that went in next has a line
// round each of its pieces in the view that shows it, the rest is faint: a
// piece the front view has no line for was out of sight.

const VERTICES: Vec[] = [-1.5, 1.5].flatMap((x) => [-1.5, 1.5].flatMap((y) => [-1.5, 1.5].map((z): Vec => [x, y, z])));
/** Half the picture's side: the player's view cut to the cube, which fills less of it. */
const HALF = 2.65;
const same = (a: Vec, b: Vec) => a.every((v, i) => v === b[i]);

export function StopCube({ scene }: { scene: StopScene }) {
  const stickers = stateStickers(scene.state, scene.frame);
  const marked = scene.pair ? [cornerPlace(scene.pair.corner, scene.frame), edgePlace(scene.pair.edge, scene.frame)] : [];
  return (
    <div className="flex justify-center gap-4 sm:gap-10">
      {(['front', 'back'] as const).map((view) => <View key={view} view={view} stickers={stickers} marked={marked} />)}
    </div>
  );
}

function View({ view, stickers, marked }: { view: FlatView; stickers: readonly StateSticker[]; marked: readonly Vec[] }) {
  const { t } = useT();
  const { latitude, longitude, sides } = FLAT_VIEWS[view];
  const project = playerProjector(FLAT_HALF, latitude, longitude);
  const name = t(view === 'front' ? 'drills.lookahead.stop.front' : 'drills.lookahead.stop.back');
  const cells = stickers.filter((sticker) => sides.some((side) => same(side, sticker.normal))).map((sticker) => {
    const [a, b] = faceAxes(sticker.normal);
    // A sticker lies on the cube's side, half a cell out from its piece's middle.
    const centre = sticker.pos.map((v, i) => v + sticker.normal[i] / 2) as Vec;
    const square = (half: number, radius: number) => toPath(roundedSquare(centre, a, b, half, radius).map(project));
    return { d: square(FLAT_STICKER.size / 2, FLAT_STICKER.radius), ring: square(0.5, FLAT_STICKER.radius), colour: STICKER_COLOURS[sticker.colour], on: marked.some((place) => same(place, sticker.pos)) };
  });
  // The pieces' places by the sides they are on, for a screen reader.
  const seen = marked.filter((place) => seenFrom(view, place)).map(placeName);
  return (
    <figure data-ui={`StopCube.${view}`} data-marked={seen.join(' ')} className="flex min-w-0 max-w-32 flex-1 flex-col items-center gap-1 sm:max-w-40">
      <svg viewBox={`${-HALF} ${-HALF} ${2 * HALF} ${2 * HALF}`} role="img" aria-label={[name, ...seen].join(', ')} className="aspect-square w-full">
        <path d={roundedHull(VERTICES.map(project), 0.07)} className="fill-zinc-500 dark:fill-zinc-700" />
        {cells.map((cell, i) => <path key={i} d={cell.d} fill={cell.colour} opacity={marked.length > 0 && !cell.on ? 0.35 : 1} />)}
        {cells.map((cell, i) => cell.on && <path key={`ring${i}`} d={cell.ring} fill="none" strokeWidth={0.18} strokeLinejoin="round" className="stroke-zinc-950 dark:stroke-white" />)}
        {/* Over the line, with a dark edge, so a white sticker is told from a white line. */}
        {cells.map((cell, i) => cell.on && <path key={`on${i}`} d={cell.d} fill={cell.colour} strokeWidth={0.07} className="stroke-zinc-950" />)}
      </svg>
      <figcaption aria-hidden className="text-xs text-zinc-500 dark:text-zinc-400">{name}</figcaption>
    </figure>
  );
}

/** A place by the sides it is on, as the moves name them: UFR, BL. */
const placeName = ([x, y, z]: Vec) => [['D', '', 'U'][y + 1], ['B', '', 'F'][z + 1], ['L', '', 'R'][x + 1]].join('');
