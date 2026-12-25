// A cube in any state, made of a video's own frames, for verify-read-state.mts
// (as numbers) and verify-camera-guide.mts (as pictures): how the cube stood on
// each frame is known, so each of its cells can be given the colour another
// cube has there, taken from the nearest cell of the video in that colour. A
// cell the network misread (a finger, a turning layer) stays as it was.
import sharp from 'sharp';
import { CELL_FACELET, CELLS, COLOURS, COMPOSE, FACELETS, STANDINGS } from '@/lib/video-reader/cube-tables';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';
import { fourPointMap } from '@/lib/video-reader/picture';
import { FRAME_COLOURS, soften } from '@/lib/video-reader/read-colours';

/** Each frame's faces and colours, and the true state. */
export interface Filmed { facing: Int8Array; logs: Float32Array; states: Uint8Array; frames: number; second: number }
/** One frame of a view: the cube tipped over by `tipped` from how it stood; `sides` seen since the first view. */
export interface View { frame: number; tipped: number; salt: number; sides: number; i: number }

const PLACES = MOST_SEEN * CELLS;

/** `byLight`: a colour is taken for another by the light, not by what lies on it, so every cell of it is as good as another. `long`: seconds a side is looked at. `misreads`: the share of the misread cells that stay so (1), as many as a fast solve has; fewer lie under a finger on a cube held up to be seen. `clear`: how sure the network must be of a cell for it to stand in for another, for pictures, where one half under a finger looks like nothing there is. */
export function createShownCube({ facing, logs, states, frames, second }: Filmed, { byLight, long, misreads = 1, clear = 0, chance }: { byLight: boolean; long: number; misreads?: number; clear?: number; chance: () => number }) {
  const softened = soften(logs), pick = (n: number) => Math.floor(chance() * n);
  const stateAt = (frame: number) => states.subarray(frame * FACELETS, (frame + 1) * FACELETS);
  const facesOn = (frame: number) => facing.subarray(frame * MOST_SEEN, (frame + 1) * MOST_SEEN).filter((face) => face >= 0).length;
  const facelet = (standing: number, frame: number, cell: number) => CELL_FACELET[COMPOSE[standing * STANDINGS + facing[frame * MOST_SEEN + Math.floor(cell / CELLS)]] * CELLS + (cell % CELLS)];
  /** How the cube stood on each frame, by the true state; -1 without a face. */
  const stood = Int8Array.from({ length: frames }, (_, frame) => {
    let best = -1, most = -Infinity;
    if (facesOn(frame)) for (let standing = 0; standing < STANDINGS; standing++) {
      let sum = 0;
      for (let cell = 0; cell < PLACES; cell++) if (facing[frame * MOST_SEEN + Math.floor(cell / CELLS)] >= 0) sum += softened[frame * FRAME_COLOURS + cell * COLOURS + stateAt(frame)[facelet(standing, frame, cell)]];
      if (sum > most) [best, most] = [standing, sum];
    }
    return best;
  });
  /** The video's cells of each colour, by the frame they are on, and how many were read as another. */
  const cellsOf = Array.from({ length: COLOURS }, () => new Map<number, number[]>());
  let cells = 0, misread = 0;
  const likeliestOn = (frame: number, cell: number) => { const own = logs.subarray(frame * FRAME_COLOURS + cell * COLOURS, frame * FRAME_COLOURS + (cell + 1) * COLOURS); return own.indexOf(Math.max(...own)); };
  for (let frame = 0; frame < frames; frame++) if (stood[frame] >= 0) for (let cell = 0; cell < PLACES; cell++) {
    if (facing[frame * MOST_SEEN + Math.floor(cell / CELLS)] < 0) continue;
    const colour = stateAt(frame)[facelet(stood[frame], frame, cell)], right = likeliestOn(frame, cell) === colour;
    cells++;
    if (!right) misread++;
    if ((right && Math.exp(logs[frame * FRAME_COLOURS + cell * COLOURS + colour]) >= clear) || byLight) cellsOf[colour].set(frame, [...(cellsOf[colour].get(frame) ?? []), cell]);
  }
  /** Where each cell of that frame is taken from for a cube in `state`, tipped over by `tipped`; null where no face is. */
  const sources = (frame: number, state: Uint8Array, tipped: number, salt: number) => Array.from({ length: PLACES }, (_, cell): [frame: number, cell: number] | null => {
    if (facing[frame * MOST_SEEN + Math.floor(cell / CELLS)] < 0) return null;
    const was = stateAt(frame)[facelet(stood[frame], frame, cell)], wanted = state[facelet(COMPOSE[tipped * STANDINGS + stood[frame]], frame, cell)];
    const right = byLight || likeliestOn(frame, cell) === was;
    if (right ? was === wanted : ((cell * 7919 + salt * 40503) % 997) / 997 < misreads) return [frame, cell];
    for (let away = 0; ; away++) {
      const near = [frame + away, frame - away].find((other) => cellsOf[wanted].has(other));
      if (near === undefined) continue;
      const theirs = cellsOf[wanted].get(near)!;
      return [near, theirs[(cell * 7 + salt) % theirs.length]];
    }
  });
  /** Frames looked at from one side in one show, on which the cube stood the same way, or was not seen well for a moment. */
  const LONG = Math.round(long * second);
  const runs = Array.from({ length: frames - LONG }, (_, from) => from).filter((from) => facesOn(from) >= 2 && Array.from({ length: LONG }, (_, i) => from + i).every((frame, i) => (facesOn(frame) >= 2 || i % 3) && (stood[frame] === stood[from] || facesOn(frame) < 2)));
  const sidesOf = (frame: number, tipped: number) => [0, 1, 2].filter((place) => facing[frame * MOST_SEEN + place] >= 0).map((place) => Math.floor(facelet(COMPOSE[tipped * STANDINGS + stood[frame]], frame, place * CELLS) / CELLS));
  /** One side of the cube after another, in any order, each after the next out of sight for a moment (null). */
  function* views(): Generator<View | null, never> {
    const shown = new Set<number>();
    for (let salt = 0; ; salt++) {
      const run = runs[pick(runs.length)], news = (tipped: number) => sidesOf(run, tipped).filter((side) => !shown.has(side)).length;
      // As anyone does who is asked for the other sides.
      const ways = Array.from({ length: STANDINGS }, (_, tipped) => tipped), most = salt % 2 ? Math.max(...ways.map(news)) : 0, may = ways.filter((tipped) => news(tipped) >= most), tipped = may[pick(may.length)];
      for (let i = Math.round((0.2 + chance() * 0.4) * second); i > 0; i--) yield null;
      for (let i = 0; i < LONG; i++) {
        if (stood[run + i] < 0) {
          yield null;
          continue;
        }
        sidesOf(run + i, tipped).forEach((side) => shown.add(side));
        yield { frame: run + i, tipped, salt, sides: shown.size, i };
      }
    }
  }
  /** The colours truly on the cells of that frame; -1 where no face is. */
  const truth = (frame: number, state: Uint8Array, tipped: number) => Array.from({ length: PLACES }, (_, cell) => (facing[frame * MOST_SEEN + Math.floor(cell / CELLS)] < 0 ? -1 : state[facelet(COMPOSE[tipped * STANDINGS + stood[frame]], frame, cell)]));
  return { LONG, runs, stateAt, sources, views, truth, misread: misread / cells };
}

export interface Pixels { data: Uint8ClampedArray; width: number; height: number }
const SQUARE = [0, 0, 3, 0, 3, 3, 0, 3];
const mapped = (m: readonly number[], x: number, y: number) => { const w = m[6] * x + m[7] * y + m[8]; return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]; };

/** The same as pictures: the video's frames with the stickers painted over. `corners`: of each frame's faces, as they were found. */
export function createPainter({ corners, pictures, sources }: { corners: Float32Array; pictures: readonly string[]; sources: ReturnType<typeof createShownCube>['sources'] }) {
  const decoded = new Map<number, Promise<Pixels>>();
  /** One of the video's frames; the last ones used are kept. */
  function pixelsOf(frame: number): Promise<Pixels> {
    let its = decoded.get(frame);
    if (its) decoded.delete(frame);
    else its = sharp(pictures[frame]).removeAlpha().raw().toBuffer({ resolveWithObject: true }).then(({ data, info: { width, height } }) => ({ data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), width, height }));
    decoded.set(frame, its);
    if (decoded.size > 150) decoded.delete(decoded.keys().next().value!);
    return its;
  }
  const cornersOf = (frame: number, place: number) => corners.subarray((frame * MOST_SEEN + place) * 8, (frame * MOST_SEEN + place + 1) * 8);

  /** `state` as the camera would see it on that frame. */
  async function painted({ frame, tipped, salt }: View, state: Uint8Array): Promise<Pixels> {
    const { data, width, height } = await pixelsOf(frame), out = new Uint8ClampedArray(data), from = sources(frame, state, tipped, salt);
    for (let place = 0; place < MOST_SEEN; place++) {
      if (!from[place * CELLS]) continue;
      const to = cornersOf(frame, place), square = fourPointMap(to, SQUARE), xs = [0, 2, 4, 6].map((i) => to[i]), ys = [1, 3, 5, 7].map((i) => to[i]);
      if (!square) continue;
      const their = await Promise.all(from.slice(place * CELLS, (place + 1) * CELLS).map(async (source) => {
        const [other, cell] = source!;
        return { same: other === frame && cell >= place * CELLS && cell < (place + 1) * CELLS && source === from[cell], cell: cell % CELLS, pixels: await pixelsOf(other), map: fourPointMap(SQUARE, cornersOf(other, Math.floor(cell / CELLS)))! };
      }));
      for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(height, Math.max(...ys)); y++) for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(width, Math.max(...xs)); x++) {
        const [u, v] = mapped(square, x, y);
        if (u < 0 || v < 0 || u >= 3 || v >= 3) continue;
        const { same, cell, pixels, map } = their[Math.floor(v) * 3 + Math.floor(u)];
        if (same) continue;
        const [sx, sy] = mapped(map, (cell % 3) + (u % 1), Math.floor(cell / 3) + (v % 1)), left = Math.max(0, Math.min(width - 2, Math.floor(sx))), top = Math.max(0, Math.min(height - 2, Math.floor(sy))), a = Math.min(1, Math.max(0, sx - left)), b = Math.min(1, Math.max(0, sy - top));
        for (let plane = 0; plane < 3; plane++) {
          const p = (top * width + left) * 3 + plane, d = pixels.data;
          out[(y * width + x) * 3 + plane] = (d[p] * (1 - a) + d[p + 3] * a) * (1 - b) + (d[p + width * 3] * (1 - a) + d[p + width * 3 + 3] * a) * b;
        }
      }
    }
    return { data: out, width, height };
  }
  return { pixelsOf, painted };
}
