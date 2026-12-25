// The likeliest cubes that can exist, by how likely each colour is on each
// facelet: every corner and edge once, twists and flips that add up, and the
// corners as oddly placed as the edges. Exact, over all 4.3e19 of them: one
// position after another, by which pieces are used up, how they are turned
// together and whether they are placed evenly. A side never seen counts for
// nothing, and the pieces left over say what is there. Pure.

import { COLOURS, FACELET_AT, SOLVED_FACELETS } from '@/lib/video-reader/cube-tables';

/** The facelets of each corner clockwise, and of each edge: that of U or D first, on the edges of the middle that of F or B. */
const { corners: CORNERS, edges: EDGES } = (() => {
  const cubies = new Map<string, number[]>();
  FACELET_AT.forEach(({ cubie }, i) => cubies.set(String(cubie), [...(cubies.get(String(cubie)) ?? []), i]));
  const normal = (i: number) => FACELET_AT[i].normal;
  const all = [...cubies.values()].filter(({ length }) => length > 1).map((facelets) => {
    const first = facelets.find((i) => normal(i)[1] !== 0) ?? facelets.find((i) => normal(i)[2] !== 0)!;
    const rest = facelets.filter((i) => i !== first);
    if (rest.length < 2) return [first, ...rest];
    // Clockwise, seen from outside: the first, second and third ways out are left-handed.
    const [a, b, c] = [first, ...rest].map(normal);
    const determinant = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    return determinant < 0 ? [first, ...rest] : [first, rest[1], rest[0]];
  });
  return { corners: all.filter(({ length }) => length === 3), edges: all.filter(({ length }) => length === 2) };
})();

/** The pieces' places, for what is known of them. */
export const PIECES: readonly (readonly number[])[] = [...CORNERS, ...EDGES];

const NONE = -1e9;

/**
 * The two best ways to put `places.length` pieces in their places, by whether
 * the pieces are placed evenly. `best[parity * 2 + rank]` is a score, and
 * `placed` the piece and its turn at each place.
 */
function createPlacing(places: readonly (readonly number[])[]) {
  const count = places.length, ways = places[0].length, masks = 1 << count, states = ways * 2;
  const score = new Float32Array(masks * states * 2), via = new Int16Array(masks * states * 2);
  const worth = new Float32Array(count * count * ways);
  const used = Uint8Array.from({ length: masks }, (_, mask) => { let n = 0; for (let m = mask; m; m &= m - 1) n++; return n; });
  /** Whether a piece put after those of `mask` changes how evenly they lie. */
  const odd = new Uint8Array(masks * count);
  for (let mask = 0; mask < masks; mask++) for (let piece = 0; piece < count; piece++) odd[mask * count + piece] = used[mask >> (piece + 1)] & 1;
  const best = new Float32Array(4);
  return {
    best,
    run(logs: Float32Array) {
      for (let place = 0; place < count; place++) for (let piece = 0; piece < count; piece++) for (let way = 0; way < ways; way++) {
        let sum = 0;
        for (let i = 0; i < ways; i++) sum += logs[places[place][i] * COLOURS + SOLVED_FACELETS[places[piece][(i + way) % ways]]];
        worth[(place * count + piece) * ways + way] = sum;
      }
      score.fill(NONE);
      score[0] = 0;
      for (let mask = 0; mask < masks - 1; mask++) {
        const place = used[mask];
        for (let state = 0; state < states; state++) {
          const from = (mask * states + state) * 2, first = score[from], second = score[from + 1];
          if (first <= NONE / 2) continue;
          const turned = state >> 1, parity = state & 1;
          for (let piece = 0; piece < count; piece++) {
            if (mask & (1 << piece)) continue;
            const next = (mask | (1 << piece)) * states, evenly = parity ^ odd[mask * count + piece], at = (place * count + piece) * ways;
            for (let way = 0; way < ways; way++) {
              const to = (next + (((turned + way) % ways) << 1) + evenly) * 2, more = worth[at + way], step = (piece * ways + way) << 6;
              const a = first + more;
              if (a > score[to + 1]) {
                if (a > score[to]) {
                  score[to + 1] = score[to];
                  via[to + 1] = via[to];
                  score[to] = a;
                  via[to] = step | (state << 1);
                } else {
                  score[to + 1] = a;
                  via[to + 1] = step | (state << 1);
                }
                const b = second + more;
                if (b > score[to + 1]) {
                  score[to + 1] = b;
                  via[to + 1] = step | (state << 1) | 1;
                }
              }
            }
          }
        }
      }
      for (let i = 0; i < 4; i++) best[i] = score[(masks - 1) * states * 2 + i];
    },
    /** The facelets of one of the four, written into `facelets`. */
    write(which: number, facelets: Uint8Array) {
      let mask = masks - 1, at = mask * states * 2 + which;
      for (let place = count - 1; place >= 0; place--) {
        const step = via[at] >> 6, piece = Math.floor(step / ways), way = step % ways;
        for (let i = 0; i < ways; i++) facelets[places[place][i]] = SOLVED_FACELETS[places[piece][(i + way) % ways]];
        mask ^= 1 << piece;
        at = mask * states * 2 + (via[at] & 63);
      }
    },
  };
}

export interface Likely { facelets: Uint8Array; score: number }

export function createLikeliest() {
  const corners = createPlacing(CORNERS), edges = createPlacing(EDGES);
  /** The best two, by the logs of each colour on each facelet. The centres are not looked at. */
  return (logs: Float32Array): [Likely, Likely] => {
    corners.run(logs);
    edges.run(logs);
    const all: { score: number; corner: number; edge: number }[] = [];
    for (const parity of [0, 1]) for (const [a, b] of [[0, 0], [0, 1], [1, 0]]) {
      const corner = parity * 2 + a, edge = parity * 2 + b;
      all.push({ score: corners.best[corner] + edges.best[edge], corner, edge });
    }
    all.sort((a, b) => b.score - a.score);
    return [0, 1].map((i) => {
      const facelets = SOLVED_FACELETS.slice();
      corners.write(all[i].corner, facelets);
      edges.write(all[i].edge, facelets);
      return { facelets, score: all[i].score };
    }) as [Likely, Likely];
  };
}
