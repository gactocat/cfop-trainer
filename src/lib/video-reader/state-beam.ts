// One frame's step over the states a cube can be in: each kept state as it
// is, after each turn and standing each other way, scored by the colours seen,
// and the likeliest few kept. The search (search-turns.ts) takes it back in
// time from the solved cube, the live tracker (track-cube.ts) forward from the
// scramble.
//
// From Cube Researcher's search.mjs and track.mjs (written for this app). Pure.

import {
  CELL_FACELET, CELLS, COLOURS, COMPOSE, FACELETS, isFar, STANDINGS, TURN_FROM, TURNS,
} from '@/lib/video-reader/cube-tables';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';
import { FRAME_COLOURS } from '@/lib/video-reader/read-colours';

/** The states kept on each frame. */
export const KEPT_STATES = 1500;
/** Where that few lost the right ones: as many as the reference keeps, nearly three times as slow. */
export const MORE_STATES = 4000;

/** What a change between two frames costs, in the unit of the softened likelihoods. */
export const COST = {
  quarterTurn: 4.5,
  halfTurn: 5.5,
  /** The tracked frame taken for another a quarter turn away, or further. */
  standing: 7,
  farStanding: 10,
};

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
/** A score and a candidate's number in one float, so that numbers can be sorted: 2^20 candidates, as many as 24,000 states have. */
const NUMBER = 1048576;

/** How each state kept came from the one before. */
export interface BeamStep {
  /** Which of the last frame's. */
  from: Int32Array;
  /** The turn made to it (cube-tables.ts), -1 for none. */
  turn: Int8Array;
  standing: Uint8Array;
}

/** The states kept, the likeliest first. */
export interface KeptStates {
  /** 54 facelets each. */
  states: Uint8Array;
  score: Float32Array;
  /** How the tracked frame stands in the cube's own (white U, green F). */
  standing: Uint8Array;
  /** Two halves of a key of the facelets alone, the same in every beam. */
  keys: [Uint32Array, Uint32Array];
  count: number;
}

export const STANDING_COST = Float64Array.from({ length: STANDINGS * STANDINGS }, (_, i) => (isFar(Math.floor(i / STANDINGS), i % STANDINGS) ? COST.farStanding : COST.standing));

/** From one state, standing any way. */
export function createBeam(start: Uint8Array, kept = KEPT_STATES) {
  const room = Math.max(kept, STANDINGS);
  const perState = 1 + TURNS + STANDINGS - 1;
  const hash = hashes();
  // The states kept, and the next frame's being gathered.
  let now: KeptStates = { states: new Uint8Array(room * FACELETS), score: new Float32Array(room), standing: new Uint8Array(room), keys: [new Uint32Array(room), new Uint32Array(room)], count: STANDINGS };
  let next: KeptStates = { states: new Uint8Array(room * FACELETS), score: new Float32Array(room), standing: new Uint8Array(room), keys: [new Uint32Array(room), new Uint32Array(room)], count: 0 };
  const put = (i: number, facelets: Uint8Array, standing: number, score: number) => {
    now.states.set(facelets, i * FACELETS);
    now.score[i] = score;
    now.standing[i] = standing;
    for (const half of [0, 1]) now.keys[half][i] = facelets.reduce((key, colour, k) => key ^ hash.facelets[half][k * COLOURS + colour], 0);
  };
  const restart = () => {
    now.count = STANDINGS;
    for (let i = 0; i < STANDINGS; i++) put(i, start, i, 0);
  };
  restart();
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

  return {
    /** The states kept as of the last step. */
    kept: () => now,
    /** Back to the one state. */
    restart,
    /** From several states at once, the likeliest first: what the kept ones become. */
    seed(states: readonly { facelets: Uint8Array; standing: number; score: number }[]): void {
      now.count = Math.min(states.length, room);
      for (let i = 0; i < now.count; i++) put(i, states[i].facelets, states[i].standing, states[i].score);
    },
    /**
     * The next frame, `frame` counting in `facing` and `likelihoods`. With
     * `relative`, scores are kept as how far below the best, so that they
     * never lose precision however long it goes on. With `still`, no turn is
     * made on the way to it.
     */
    step(facing: Int8Array, likelihoods: Float32Array, frame: number, { relative = false, still = false } = {}): BeamStep {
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
        for (let turn = 0; turn < TURNS && !still; turn++) {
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
          let sum = score[i] - STANDING_COST[standing * STANDINGS + other];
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
      const step: BeamStep = { from: new Int32Array(Math.min(kept, left)), turn: new Int8Array(Math.min(kept, left)), standing: new Uint8Array(Math.min(kept, left)) };
      let found = 0;
      for (let j = 0; j < left && found < kept; j++) {
        const i = order[j] % NUMBER;
        const state = tried.from[i] * FACELETS, turn = tried.turn[i], standing = tried.standing[i], to = found * FACELETS;
        let a = 0, b = 0;
        for (let k = 0; k < FACELETS; k++) {
          const colour = states[state + (turn < 0 ? k : TURN_FROM[turn * FACELETS + k])];
          next.states[to + k] = colour;
          a ^= hash.facelets[0][k * COLOURS + colour];
          b ^= hash.facelets[1][k * COLOURS + colour];
        }
        next.keys[0][found] = a;
        next.keys[1][found] = b;
        a = (a ^ hash.standings[0][standing]) >>> 0;
        b = (b ^ hash.standings[1][standing]) >>> 0;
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
      if (relative) for (let i = 0; i < found; i++) next.score[i] -= best;
      next.count = found;
      [now, next] = [next, now];
      return step;
    },
  };
}
