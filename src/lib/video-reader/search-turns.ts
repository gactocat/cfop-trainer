// Step 4: the turns of a filmed solve. The cube is solved on the last frame;
// from there the search goes back in time, one frame at a time, over the
// states a cube can be in, and keeps the likeliest few by the colours seen.
// The scramble need not be known: it is where the search ends.
//
// From Cube Researcher's search.mjs (written for this app). Pure.

import {
  CELL_FACELET, CELLS, COLOURS, COMPOSE, FACELETS, inverseTurn, isFar, SOLVED_FACELETS, STANDINGS, turnFacelets, TURN_FROM, TURNS,
} from '@/lib/video-reader/cube-tables';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';
import { FRAME_COLOURS } from '@/lib/video-reader/read-colours';

/** The states kept on each frame. */
export const KEPT_STATES = 1500;

/** What a change between two frames costs, in the unit of the softened likelihoods. */
const COST = {
  quarterTurn: 4.5,
  halfTurn: 5.5,
  /** The tracked frame taken for another a quarter turn away, or further. */
  standing: 7,
  farStanding: 10,
};

export interface FoundTurns {
  /** Per frame: the turn made between it and the next (cube-tables.ts), -1 for none. */
  turns: Int8Array;
  /** Per frame: how the tracked frame stands in the cube's own (white U, green F). */
  standings: Uint8Array;
  score: number;
  /** The facelets on the first frame. */
  start: Uint8Array;
}

/** Hashes that differ for each colour on each facelet and for each standing; two of them make one 64-bit key. */
function hashes() {
  let seed = 123456789;
  const next = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return seed >>> 0;
  };
  const table = (length: number) => Uint32Array.from({ length }, next);
  return { facelets: [table(FACELETS * COLOURS), table(FACELETS * COLOURS)], standings: [table(STANDINGS), table(STANDINGS)] };
}

/** Scores are ranked in bins this wide apart: 60 below the best is out of any search. */
const BINS = 4096;
const RANGE = 60;
/** A score and a candidate's number in one float, so that numbers can be sorted: 2^18 candidates. */
const NUMBER = 262144;

/**
 * @param facing per frame and place, how the face there points in the tracked frame; -1 for none
 * @param likelihoods per frame, place, cell and colour: read-colours.ts' `soften`
 */
export function searchTurns(facing: Int8Array, likelihoods: Float32Array, kept = KEPT_STATES, onProgress?: (part: number) => void): FoundTurns {
  const frames = facing.length / MOST_SEEN;
  const room = Math.max(kept, STANDINGS);
  const perState = 1 + TURNS + STANDINGS - 1;
  const hash = hashes();
  const standingCost = Float64Array.from({ length: STANDINGS * STANDINGS }, (_, i) => (isFar(Math.floor(i / STANDINGS), i % STANDINGS) ? COST.farStanding : COST.standing));

  // The states kept, and the next frame's being gathered.
  let now = { states: new Uint8Array(room * FACELETS), score: new Float32Array(room), standing: new Uint8Array(room), count: STANDINGS };
  let next = { states: new Uint8Array(room * FACELETS), score: new Float32Array(room), standing: new Uint8Array(room), count: 0 };
  for (let i = 0; i < STANDINGS; i++) {
    now.states.set(SOLVED_FACELETS, i * FACELETS);
    now.standing[i] = i;
  }
  // The changes tried on one frame.
  const most = room * perState;
  const tried = { score: new Float32Array(most), from: new Int32Array(most), turn: new Int8Array(most), standing: new Uint8Array(most) };
  const ranked = new Float64Array(most);
  const bins = new Int32Array(BINS);
  let slots = 2;
  while (slots < kept * 4) slots *= 2;
  const taken = new Int32Array(slots);
  const hashA = new Uint32Array(room), hashB = new Uint32Array(room);
  // The cells seen on the frame, and the facelet each is for every standing.
  const cells = new Int32Array(MOST_SEEN * CELLS);
  const facelet = new Int32Array(STANDINGS * MOST_SEEN * CELLS);
  const back: { from: Int32Array; turn: Int8Array; standing: Uint8Array }[] = [];

  for (let frame = frames - 1; frame >= 0; frame--) {
    let seen = 0;
    for (let place = 0; place < MOST_SEEN; place++) {
      const face = facing[frame * MOST_SEEN + place];
      if (face < 0) continue;
      for (let cell = 0; cell < CELLS; cell++) {
        cells[seen] = (frame * FRAME_COLOURS) + (place * CELLS + cell) * COLOURS;
        for (let standing = 0; standing < STANDINGS; standing++) facelet[standing * MOST_SEEN * CELLS + seen] = CELL_FACELET[COMPOSE[standing * STANDINGS + face] * CELLS + cell];
        seen++;
      }
    }

    // Each kept state as it is, after each turn and as each other standing,
    // scored on this frame as it would look: without that, the 18 turns look
    // alike. Only the best 4 * kept matter, so one that falls below the
    // worst of them (`floor`) is dropped at once, its sum cut short:
    // likelihoods only lower it.
    const { states, score, standing: standingOfState } = now;
    let count = 0, best = -Infinity;
    for (let i = 0; i < now.count; i++) {
      const state = i * FACELETS, seenAt = standingOfState[i] * MOST_SEEN * CELLS;
      let sum = score[i];
      for (let k = 0; k < seen; k++) sum += likelihoods[cells[k] + states[state + facelet[seenAt + k]]];
      tried.score[count] = sum;
      tried.from[count] = i;
      tried.turn[count] = -1;
      tried.standing[count++] = standingOfState[i];
      if (sum > best) best = sum;
    }
    const bestUnchanged = best;
    bins.fill(0);
    let edge = BINS - 2, inBins = 0, floor = -Infinity;
    const rank = (sum: number) => {
      const bin = sum >= bestUnchanged ? 0 : ((bestUnchanged - sum) * ((BINS - 1) / RANGE)) | 0;
      if (bin > edge) return;
      bins[bin]++;
      inBins++;
      while (inBins - bins[edge] >= kept * 4) {
        inBins -= bins[edge--];
        floor = bestUnchanged - (edge + 1) / ((BINS - 1) / RANGE);
      }
    };
    for (let i = 0; i < now.count; i++) rank(tried.score[i]);
    for (let i = 0; i < now.count; i++) {
      if (score[i] - COST.quarterTurn < floor) continue;
      const standing = standingOfState[i], state = i * FACELETS, seenAt = standing * MOST_SEEN * CELLS;
      for (let turn = 0; turn < TURNS; turn++) {
        let sum = score[i] - (turn % 3 === 1 ? COST.halfTurn : COST.quarterTurn);
        const from = turn * FACELETS;
        for (let k = 0; k < seen && sum >= floor; k++) sum += likelihoods[cells[k] + states[state + TURN_FROM[from + facelet[seenAt + k]]]];
        if (sum < floor) continue;
        tried.score[count] = sum;
        tried.from[count] = i;
        tried.turn[count] = turn;
        tried.standing[count++] = standing;
        rank(sum);
      }
      if (!seen || score[i] - COST.standing < floor) continue;
      for (let other = 0; other < STANDINGS; other++) {
        if (other === standing) continue;
        let sum = score[i] - standingCost[standing * STANDINGS + other];
        const otherAt = other * MOST_SEEN * CELLS;
        for (let k = 0; k < seen && sum >= floor; k++) sum += likelihoods[cells[k] + states[state + facelet[otherAt + k]]];
        if (sum < floor) continue;
        tried.score[count] = sum;
        tried.from[count] = i;
        tried.turn[count] = -1;
        tried.standing[count++] = other;
        rank(sum);
      }
    }

    // The best `kept` of them that differ.
    for (let i = 0; i < count; i++) if (tried.score[i] > best) best = tried.score[i];
    let left = 0;
    for (let i = 0; i < count; i++) if (tried.score[i] >= floor) ranked[left++] = Math.round(Math.min(best - tried.score[i], RANGE) * 1e6) * NUMBER + i;
    const order = ranked.subarray(0, left).sort();
    taken.fill(-1);
    const step = { from: new Int32Array(Math.min(kept, left)), turn: new Int8Array(Math.min(kept, left)), standing: new Uint8Array(Math.min(kept, left)) };
    let found = 0;
    for (let j = 0; j < left && found < kept; j++) {
      const i = order[j] % NUMBER;
      const state = tried.from[i] * FACELETS, turn = tried.turn[i], standing = tried.standing[i], to = found * FACELETS;
      let a = hash.standings[0][standing], b = hash.standings[1][standing];
      for (let k = 0; k < FACELETS; k++) {
        const colour = states[state + (turn < 0 ? k : TURN_FROM[turn * FACELETS + k])];
        next.states[to + k] = colour;
        a ^= hash.facelets[0][k * COLOURS + colour];
        b ^= hash.facelets[1][k * COLOURS + colour];
      }
      a >>>= 0;
      b >>>= 0;
      let slot = a & (slots - 1), known = false;
      for (; taken[slot] >= 0; slot = (slot + 1) & (slots - 1)) {
        if (hashA[taken[slot]] === a && hashB[taken[slot]] === b) { known = true; break; }
      }
      if (known) continue;
      taken[slot] = found;
      hashA[found] = a;
      hashB[found] = b;
      next.score[found] = tried.score[i];
      next.standing[found] = standing;
      step.from[found] = tried.from[i];
      step.turn[found] = turn;
      step.standing[found++] = standing;
    }
    next.count = found;
    back.push(step);
    [now, next] = [next, now];
    if (onProgress && frame % 30 === 0) onProgress(1 - frame / frames);
  }

  // The likeliest state on the first frame, followed forward to the solved cube.
  const turns = new Int8Array(frames).fill(-1);
  const standings = new Uint8Array(frames);
  for (let frame = 0, i = 0; frame < frames; frame++) {
    const step = back[frames - 1 - frame];
    // Undone going back, so made the other way in the video.
    if (step.turn[i] >= 0) turns[frame] = inverseTurn(step.turn[i]);
    standings[frame] = step.standing[i];
    i = step.from[i];
  }
  return { turns, standings, score: now.score[0], start: now.states.slice(0, FACELETS) };
}

/**
 * The same turns, each on its likeliest frame, with the likeliest standings:
 * the search drops all but a few states, and with them now and then the
 * right moment of a turn or a standing. With the turns known there are few
 * enough ways left to try them all, so this gives what a search that kept
 * every state would have, for a fraction of its time.
 */
export function timeTurns(facing: Int8Array, likelihoods: Float32Array, found: FoundTurns): FoundTurns {
  const frames = facing.length / MOST_SEEN;
  const made = found.turns.filter((turn) => turn >= 0);
  const states = [found.start];
  for (const turn of made) states.push(turnFacelets(states[states.length - 1], turn));
  // best[made * 24 + standing]: the likelihood of the frames after this one,
  // with that many turns made before it. After the last frame, all of them.
  const size = states.length * STANDINGS;
  let after = new Float64Array(size).fill(-Infinity).fill(0, size - STANDINGS);
  let here = new Float64Array(size);
  /** Per frame, what came next: a turn, or the standing changed to (or kept). */
  const TURNED = STANDINGS;
  const back = new Uint8Array(frames * size);
  const cells = new Int32Array(MOST_SEEN * CELLS), facelet = new Uint8Array(MOST_SEEN * CELLS);
  const standingCost = Float64Array.from({ length: STANDINGS * STANDINGS }, (_, i) => (isFar(Math.floor(i / STANDINGS), i % STANDINGS) ? COST.farStanding : COST.standing));
  for (let frame = frames - 1; frame >= 0; frame--) {
    for (let standing = 0; standing < STANDINGS; standing++) {
      let seen = 0;
      for (let place = 0; place < MOST_SEEN; place++) {
        const face = facing[frame * MOST_SEEN + place];
        if (face < 0) continue;
        for (let cell = 0; cell < CELLS; cell++) {
          cells[seen] = frame * FRAME_COLOURS + (place * CELLS + cell) * COLOURS;
          facelet[seen++] = CELL_FACELET[COMPOSE[standing * STANDINGS + face] * CELLS + cell];
        }
      }
      for (let turn = 0; turn < states.length; turn++) {
        const at = turn * STANDINGS + standing;
        let best = after[at], next = standing;
        if (turn < made.length) {
          const turned = after[at + STANDINGS] - (made[turn] % 3 === 1 ? COST.halfTurn : COST.quarterTurn);
          if (turned > best) [best, next] = [turned, TURNED];
        }
        for (let other = 0; seen && other < STANDINGS; other++) {
          const changed = after[turn * STANDINGS + other] - standingCost[standing * STANDINGS + other];
          if (changed > best && other !== standing) [best, next] = [changed, other];
        }
        if (best > -Infinity) for (let k = 0; k < seen; k++) best += likelihoods[cells[k] + states[turn][facelet[k]]];
        here[at] = best;
        back[frame * size + at] = next;
      }
    }
    [after, here] = [here, after];
  }
  const turns = new Int8Array(frames).fill(-1), standings = new Uint8Array(frames);
  const score = Math.max(...after.subarray(0, STANDINGS));
  let turn = 0, standing = after.indexOf(score);
  for (let frame = 0; frame < frames; frame++) {
    standings[frame] = standing;
    const next = back[frame * size + turn * STANDINGS + standing];
    if (next === TURNED) turns[frame] = made[turn++];
    else standing = next;
  }
  return { turns, standings, score, start: found.start };
}
