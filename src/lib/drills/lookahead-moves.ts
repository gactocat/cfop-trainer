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
import type { CubeState } from '@/lib/smart-cube/cube-state';
import type { Frame } from '@/lib/smart-cube/holding';
import { stageEnds, type SolveStage } from '@/lib/solve/cfop-split';
import { modeHasStage } from '@/lib/solve/solve-modes';
import { readModeRecord } from '@/lib/solve/mode-record';
import { replayRecord, type SolveRecord } from '@/lib/solve/solve-record';
import { recordStageSlots, type F2LStage } from '@/lib/solve/stage-colours';
import type { DrillMove, LookaheadReading, MetronomeReading } from './lookahead';

export type DrillItem =
  /** A move, by its place among the drill's moves; `onBeat` null without a metronome. */
  | { kind: 'move'; index: number; text: string; onBeat: boolean | null }
  /** A stop between the moves either side of it, `before` the one after it. */
  | { kind: 'stop'; ms: number; before: number }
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

/** Each of the drill's moves in the user's notation, "U D'" when both sides turned at once, and how the cube is held after it. */
function writeMoves(moves: readonly DrillMove[], turns: Turns, start: Frame): { text: string; frame: Frame }[] {
  let frame = start;
  return moves.map((move) => {
    const own = turns.slice(move.first, move.last + 1);
    const read = readTurns(own, frame);
    // Turns that came to nothing (U U' in one motion) are still a move made: as turned.
    const shown = read.moves.length > 0 ? read.moves : readTurns(own, frame, { merge: false }).moves;
    frame = read.frame;
    return { text: shown.map((m) => m.move).join(' '), frame };
  });
}

/** The record's turns the drill's moves were read from (its last ones), how many came before them, and the moves written. Null when they do not match. */
function written(record: SolveRecord, moves: readonly DrillMove[]) {
  const read = readModeRecord(record);
  if (!read || !record.turns || moves.length === 0) return null;
  const skipped = record.turns.length - (moves[moves.length - 1].last + 1);
  if (skipped < 0) return null;
  const start = readTurns(record.turns.slice(0, skipped), read.frame).frame;
  return { read, skipped, moves: writeMoves(moves, record.turns.slice(skipped), start) };
}

/**
 * An attempt's moves by pair. `record` is the attempt as F2L Solve would
 * keep it; `moves` were read from its last turns (all of them, but for an
 * attempt longer than the drill keeps). Null when its turns were not
 * recorded.
 */
export function drillParts(record: SolveRecord, moves: readonly DrillMove[], reading: LookaheadReading): DrillPart[] | null {
  const source = written(record, moves);
  if (!source) return null;
  const { read, skipped } = source;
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
      if (stop) items.push({ kind: 'stop', ms: stop.to - stop.from, before: next });
      // The beats passed since the move before: the stop says those inside it.
      for (; beat < missed.length && missed[beat] < move.at; beat++) if (!stop) items.push({ kind: 'missed', beat: missed[beat] });
      items.push({ kind: 'move', index: next, text: source.moves[next].text, onBeat: metronome ? !!metronome.onBeat[next] : null });
      time = move.end;
    }
    parts.push({ stage, from, to: time, items });
  });
  // An early last move leaves its own beat empty after it.
  for (; beat < missed.length; beat++) parts[parts.length - 1].items.push({ kind: 'missed', beat: missed[beat] });
  return parts;
}

/** The cube while the hands stood still before a move. */
export interface StopScene {
  state: CubeState;
  /** How it is held, as the moves around the stop are written. */
  frame: Frame;
  /** Where the corner and the edge of the pair that went in next were (cube-state.ts' places), the one being made for a stop inside a pair; null for a layer made piece by piece. */
  pair: { corner: number; edge: number } | null;
}

/**
 * The cube at the stop before the drill's move `before`, `stage` the part
 * that move is in: the turns made until then replayed from the scramble.
 * Worked out when it is asked for. Null when the turns do not replay to the
 * stages (the cube resynced on the way), so nothing false is drawn.
 */
export function stopScene(record: SolveRecord, moves: readonly DrillMove[], before: number, stage: SolveStage): StopScene | null {
  const source = written(record, moves);
  const slots = recordStageSlots(record);
  const replay = replayRecord(record);
  if (!source || !slots || !replay || before < 1 || before >= moves.length) return null;
  const state = replay.states[source.skipped + moves[before - 1].last];
  const slot = slots.slots[stage as F2LStage];
  return {
    state,
    frame: source.moves[before - 1].frame,
    pair: slot ? { corner: state.cp.indexOf(slot.corner), edge: state.ep.indexOf(slot.edge) } : null,
  };
}
