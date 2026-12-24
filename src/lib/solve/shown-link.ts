// What a solve's or a practice attempt's link and post carry when developer
// mode shows times scaled (shown-time.ts): the times as the screen shows
// them, written into the record, so the link reads back at scale 1 as the
// screen showed it (its stages, the recognition's share, TPS and replay all
// from the turns). At 1 and 1 it is the record measured, so the link is the
// same bytes. The inspection stays as measured, as on the screen. Saved
// records never go through here.
//
// A turn's time also decides whether it reads with another as a slice
// (slice-moves.ts), so where scaling would change that the turns keep their
// measured gaps (scaledTimes): the moves read as measured. So do the turns
// of a wide turn or slice read with holds, and a change of holding near a
// turn keeps its distance from it (holds.ts' retimeHolds).

import { retimeHolds } from '@/lib/smart-cube/holds';
import { SLICE_WINDOW_MS } from '@/lib/smart-cube/slice-moves';
import type { Face } from '@/lib/smart-cube/cube-state';
import type { SharedAttempt } from '@/lib/practice-link';
import { measuredRecord } from '@/lib/solve/measured-record';
import { recognitionTurns, stretchedSolve } from '@/lib/solve/shown-solve';
import { recordHoldPlan, type SolveRecord } from '@/lib/solve/solve-record';
import type { ShownScales } from '@/lib/shown-time';

const OPPOSITE: Record<Face, Face> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };
const sameAxis = (a: Face, b: Face) => a === b || OPPOSITE[a] === b;

/**
 * Times `at` (measured) with each gap the one shown, `scaledGap(k)` before
 * turn `k`, from `first`. Slices pair within a run of turns on one axis
 * (slice-moves.ts), so a run where scaling would carry two opposite faces
 * across the window keeps its gaps as measured; what that adds is taken back
 * from the stage's gaps between turns on different axes in proportion (a
 * stage runs from one `fixed` gap, its recognition, to the next), so each
 * stage and the last turn come where the times shown put them.
 */
function scaledTimes(turns: readonly { face: Face }[], at: readonly number[], first: number, scaledGap: (k: number) => number, fixed: (k: number) => boolean = () => false, joined: (k: number) => boolean = () => false): number[] {
  const gaps = at.map((_, k) => (k === 0 ? 0 : scaledGap(k)));
  const kept = at.map(() => false);
  for (let a = 0; a < at.length;) {
    let b = a;
    while (b + 1 < at.length && sameAxis(turns[b].face, turns[b + 1].face)) b++;
    // A run with a move read with holds keeps its gaps, as one that would carry a slice across the window.
    let crosses = false;
    for (let k = a; k <= b && !crosses; k++) crosses = joined(k);
    for (let i = a; i < b && !crosses; i++) {
      let scaled = 0;
      for (let j = i + 1; j <= b; j++) {
        scaled += gaps[j];
        if (OPPOSITE[turns[i].face] === turns[j].face && (at[j] - at[i] <= SLICE_WINDOW_MS) !== (scaled <= SLICE_WINDOW_MS)) crosses = true;
      }
    }
    if (crosses) for (let k = a + 1; k <= b; k++) kept[k] = true;
    a = b + 1;
  }
  // What the kept gaps add, taken back in proportion from the free ones of
  // the same stage (between two `fixed` gaps), so each stage keeps its time.
  const free = (k: number) => !kept[k] && !sameAxis(turns[k - 1].face, turns[k].face);
  const out = gaps.slice();
  for (let from = 1; from < at.length;) {
    let to = from + 1;
    while (to < at.length && !fixed(to)) to++;
    let debt = 0;
    let room = 0;
    for (let k = from; k < to; k++) {
      if (kept[k]) debt += at[k] - at[k - 1] - gaps[k];
      else if (free(k) && !fixed(k)) room += gaps[k];
    }
    const factor = room > 0 ? Math.max(0.5, Math.min(1.5, (room - debt) / room)) : 1;
    for (let k = from; k < to; k++) {
      if (kept[k]) out[k] = at[k] - at[k - 1];
      else if (free(k) && !fixed(k)) out[k] = gaps[k] * factor;
    }
    from = to;
  }
  let t = first;
  return out.map((gap, k) => (t += k === 0 ? 0 : gap));
}

const isOne = (scales: ShownScales) => scales.recog === 1 && scales.exec === 1;
/** A time to the millisecond as the formatters write it: cut, not rounded. */
const toMs = (ms: number) => Math.max(0, Math.floor(ms + 1e-6));

/** A solve with its times as shown at `scales`, for its link and post; the measured record at 1 and 1. */
export function linkedSolve(record: SolveRecord, scales: ShownScales): SolveRecord {
  const base = measuredRecord(record);
  if (isOne(scales)) return base;
  const { exec } = scales;
  // Each stage's recognition in Exec's terms, as the screen has it; then all at Exec's.
  const shown = stretchedSolve(base, scales.recog / exec);
  const scaledMs = shown.penalty === 'plus2' ? Math.max(0, (shown.ms + 2000) * exec - 2000) : shown.ms * exec;
  const out: SolveRecord = { ...base, ms: toMs(scaledMs) };
  if (base.turns && shown.turns) {
    const from = shown.turns;
    const firsts = recognitionTurns(base);
    const plan = recordHoldPlan(base);
    const joined = (k: number) => !!plan && (plan.joinOf[k] !== k || !!plan.joins[k]);
    const times = scaledTimes(base.turns, base.turns.map((turn) => turn.t), from[0].t * exec, (k) => (from[k].t - from[k - 1].t) * exec, (k) => firsts.has(k), joined);
    out.turns = base.turns.map((turn, k) => ({ ...turn, t: Math.round(times[k]) }));
    if (base.holds) {
      out.holds = retimeHolds(base.holds, base.turns.map((turn) => turn.t), out.turns.map((turn) => turn.t)).map((h) => ({ ...h, t: Math.round(h.t) }));
    }
  }
  return out;
}

/** A practice attempt with its times as shown at `scales`, for its link and post; as it is at 1 and 1. */
export function linkedAttempt(attempt: SharedAttempt, scales: ShownScales): SharedAttempt {
  if (isOne(scales)) return attempt;
  const { recog, exec } = scales;
  const recognitionMs = attempt.recognitionMs === null ? null : toMs(attempt.recognitionMs * recog);
  const out: SharedAttempt = { ...attempt, ms: toMs(attempt.ms * exec), recognitionMs };
  if (attempt.cube) {
    const { turns } = attempt.cube;
    const at = turns.map((turn) => turn.cubeTime);
    const times = scaledTimes(turns, at, at[0], (k) => (at[k] - at[k - 1]) * exec);
    const scaled = turns.map((turn, k) => ({ ...turn, cubeTime: Math.round(times[k]) }));
    out.cube = {
      ...attempt.cube, turns: scaled,
      recognitionMs: attempt.cube.recognitionMs === null ? null : toMs(attempt.cube.recognitionMs * recog),
      executionMs: scaled[scaled.length - 1].cubeTime - scaled[0].cubeTime,
    };
  }
  return out;
}
