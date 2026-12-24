// The F2L lookahead drill's moves in notation, for its result: the moves
// the drill scored (lookahead.ts), written as the solve's stages write
// theirs (readTurns) and split into the pairs as those are (stageEnds, a
// layer at a time included), with the stops and the beats without a move
// where they were among them.
//
// The drill's moves are not a stage's: two U a beat apart are two moves
// here (each had its beat) and one U2 there, and a face turned on both
// sides at once (U D') is one move here and two there. So each of the
// drill's moves is written on its own, a slice turning how the cube is
// held for those after it.
//
// The notation is of the holding the solve is read in, the cross at the
// bottom (record.holding). A cube reports no rotation, so one made on the
// way is not seen, as in the solves' stages.
//
// Pure: no React, no storage.

import { readTurns } from '@/lib/smart-cube/slice-moves';
import type { Frame } from '@/lib/smart-cube/holding';
import { stageEnds, type SolveStage } from '@/lib/solve/cfop-split';
import { modeHasStage } from '@/lib/solve/solve-modes';
import { readModeRecord } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import type { DrillMove, LookaheadReading, MetronomeReading } from './lookahead';

export type DrillItem =
  /** A move, by its place among the drill's moves; `onBeat` null without a metronome. */
  | { kind: 'move'; index: number; text: string; onBeat: boolean | null }
  /** A stop between the moves either side of it. */
  | { kind: 'stop'; ms: number }
  /** A beat without a move, outside the stops. */
  | { kind: 'missed'; beat: number };

/** A pair (or a layer): its moves, with the stop before its first, and when it ran, from the end of the one before (page clock). */
export interface DrillPart {
  stage: SolveStage;
  from: number;
  to: number;
  /** Empty when the pair was in already, or came with the one before. */
  items: DrillItem[];
}

type Turns = NonNullable<SolveRecord['turns']>;

/** Each of the drill's moves in the user's notation, "U D'" when both sides turned at once. */
function writeMoves(moves: readonly DrillMove[], turns: Turns, start: Frame): string[] {
  let frame = start;
  return moves.map((move) => {
    const own = turns.slice(move.first, move.last + 1);
    const read = readTurns(own, frame);
    // Turns that came to nothing (U U' in one motion) are still a move made: as turned.
    const shown = read.moves.length > 0 ? read.moves : readTurns(own, frame, { merge: false }).moves;
    frame = read.frame;
    return shown.map((m) => m.move).join(' ');
  });
}

/**
 * An attempt's moves by pair. `record` is the attempt as F2L Solve would
 * keep it; `moves` were read from its last turns (all of them, but for an
 * attempt longer than the drill keeps). Null when its turns were not
 * recorded.
 */
export function drillParts(record: SolveRecord, moves: readonly DrillMove[], reading: LookaheadReading): DrillPart[] | null {
  const read = readModeRecord(record);
  if (!read || !record.turns || moves.length === 0) return null;
  const skipped = record.turns.length - (moves[moves.length - 1].last + 1);
  if (skipped < 0) return null;
  const turns = record.turns.slice(skipped);
  const texts = writeMoves(moves, turns, readTurns(record.turns.slice(0, skipped), read.frame).frame);
  const metronome = 'beats' in reading ? reading as MetronomeReading : null;
  const missed = metronome ? metronome.beats.filter((_, i) => metronome.missed[i]) : [];
  const stops = new Map(reading.stops.map((stop) => [stop.to, stop]));

  const stages = stageEnds(read.split, read.layers).filter((s) => modeHasStage(record.event, s.stage));
  if (stages.length === 0) return null;
  const parts: DrillPart[] = [];
  let next = 0;
  let beat = 0;
  let time = moves[0].at;
  stages.forEach(({ stage, end }, s) => {
    const items: DrillItem[] = [];
    const from = time;
    // A move belongs to the pair being made as it began; what is left, to the last.
    for (; next < moves.length && (moves[next].first <= end - skipped || s === stages.length - 1); next++) {
      const move = moves[next];
      const stop = stops.get(move.at);
      if (stop) items.push({ kind: 'stop', ms: stop.to - stop.from });
      // The beats passed since the move before: the stop says those inside it.
      for (; beat < missed.length && missed[beat] < move.at; beat++) if (!stop) items.push({ kind: 'missed', beat: missed[beat] });
      items.push({ kind: 'move', index: next, text: texts[next], onBeat: metronome ? !!metronome.onBeat[next] : null });
      time = move.end;
    }
    parts.push({ stage, from, to: time, items });
  });
  // An early last move leaves its own beat empty after it.
  for (; beat < missed.length; beat++) parts[parts.length - 1].items.push({ kind: 'missed', beat: missed[beat] });
  return parts;
}
