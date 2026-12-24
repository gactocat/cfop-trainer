// A cube solve as developer mode shows it (shown-time.ts): each stage's
// recognition (from the stage before's last turn to its first) stretched by
// Recog's percent over Exec's, so the formatters' Exec scale gives each part
// its own percent. Everything read from the record follows: the stages'
// times (recognition plus execution), the solve's time (their sum), the
// recognition's share, TPS, averages and the replay's pace, and the holds'
// times (holds.ts' retimeHolds). A solve timed by hand, or with the two
// percents equal, is shown as it is.
//
// The shown record is for the screen only: measuredRecord gives back the one
// to save; a link or a post is written by shown-link.ts.

import { retimeHolds } from '@/lib/smart-cube/holds';
import { stageEnds } from '@/lib/solve/cfop-split';
import { markShown, measuredRecord } from '@/lib/solve/measured-record';
import { readModeRecord } from '@/lib/solve/mode-record';
import type { RecordFacts } from '@/lib/solve/record-facts';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { recogStretch } from '@/lib/shown-time';

const shownOf = new WeakMap<SolveRecord, { stretch: number; shown: SolveRecord }>();

/** The turns that begin a stage after another: the time before each is that stage's recognition. */
export function recognitionTurns(record: SolveRecord): Set<number> {
  const reading = readModeRecord(record);
  const turns = record.turns ?? [];
  if (!reading) return new Set();
  const ends = stageEnds(reading.split, reading.layers);
  return new Set(ends.slice(0, -1).map(({ end }) => end + 1).filter((k) => k > 0 && k < turns.length));
}

/** `record` as shown, with recognition stretched by `stretch` (Recog's scale over Exec's). */
export function stretchedSolve(record: SolveRecord, stretch: number): SolveRecord {
  const base = measuredRecord(record);
  const turns = base.turns;
  if (stretch === 1 || !turns || turns.length < 2) return base;
  const hit = shownOf.get(base);
  if (hit?.stretch === stretch) return hit.shown;
  const firsts = recognitionTurns(base);
  if (firsts.size === 0) return base;
  let t = turns[0].t;
  const shownTurns = turns.map((turn, k) => {
    if (k > 0) t += (turn.t - turns[k - 1].t) * (firsts.has(k) ? stretch : 1);
    return t === turn.t ? turn : { ...turn, t };
  });
  const last = turns.length - 1;
  const shown: SolveRecord = { ...base, turns: shownTurns, ms: base.ms + shownTurns[last].t - turns[last].t };
  if (base.holds) shown.holds = retimeHolds(base.holds, turns.map((turn) => turn.t), shownTurns.map((turn) => turn.t));
  markShown(shown, base);
  shownOf.set(base, { stretch, shown });
  return shown;
}

/** `record` as developer mode shows it now. */
export const shownSolve = (record: SolveRecord): SolveRecord => stretchedSolve(record, recogStretch());

const factsShown = new WeakMap<RecordFacts, { stretch: number; shown: RecordFacts }>();

/**
 * What the Stats page read of a solve (record-facts.ts, from the record
 * measured) as shown: each stage's recognition stretched as stretchedSolve
 * stretches it, its time recognition plus execution.
 */
export function stretchedFacts(facts: RecordFacts | undefined, stretch: number): RecordFacts | undefined {
  if (!facts?.stages || stretch === 1) return facts;
  const hit = factsShown.get(facts);
  if (hit?.stretch === stretch) return hit.shown;
  const stages = facts.stages.map((s) => {
    const recognitionMs = s.recognitionMs * stretch;
    return { ...s, recognitionMs, ms: recognitionMs + s.executionMs };
  });
  const shown = { ...facts, stages };
  factsShown.set(facts, { stretch, shown });
  return shown;
}

/** What the Stats page read of a solve, as developer mode shows it now. */
export const shownFacts = (facts: RecordFacts | undefined): RecordFacts | undefined => stretchedFacts(facts, recogStretch());

/**
 * A running cube solve's clock as shown, in Exec's terms (for the
 * formatters): `elapsed` since its first turn, with the recognition so far
 * stretched as its record's will be: the time before each stage's first
 * turn, and the wait since the last stage ended while the next has not
 * begun. `record` is the solve as recorded up to now (modeCubeSolve on its
 * turns so far), so the clock reads at its last turn what the result does.
 */
export function runningShownMs(record: SolveRecord, elapsed: number, stretch = recogStretch()): number {
  const turns = record.turns;
  if (stretch === 1 || !turns?.length) return elapsed;
  const reading = readModeRecord(record);
  if (!reading) return elapsed;
  const ends = new Set(stageEnds(reading.split, reading.layers).map(({ end }) => end));
  let recognition = 0;
  for (const end of ends) {
    const k = end + 1;
    if (k > 0 && k < turns.length) recognition += turns[k].t - turns[k - 1].t;
  }
  const last = turns.length - 1;
  if (ends.has(last)) recognition += Math.max(0, elapsed - turns[last].t);
  return elapsed + (stretch - 1) * recognition;
}
