// The F2L lookahead drill's reading of one attempt: the cube's quarter turns
// grouped into moves (a half turn's two quarters, a slice's two faces), each
// at the time its first quarter was made, on the page's clock, and scored
// against a metronome's beats or for stops.
//
// A turn's time is the cube's clock moved onto the page's
// (performance.now()) by the smallest gap seen between the two over the
// attempt, so Bluetooth's delay does not shift the moves late. Cubes
// without a clock (GoCube, Giiker) give the time a turn arrived, delay and
// all, so their beats allow more (docs/smart-cube.md).
//
// Pure: no React, no storage.

import type { Face } from '@/lib/smart-cube/cube-state';

export type LookaheadMode = 'metronome' | 'flow';

/** A reported quarter turn with both clocks (smart-cube-store's SmartCubeTurn). */
export interface TimedQuarter {
  face: Face;
  cubeTime: number;
  hostTime: number;
}

/** A move's start and end on the page's clock, ms, and the first and last of the quarters it is made of. */
export interface DrillMove { at: number; end: number; first: number; last: number }

/** Quarters this close (ms) on one axis are one move: a half turn, a slice, both hands at once. */
export const MOVE_JOIN_MS = 150;
/** No hand on the cube for this long (ms) is a stop; with a metronome, a beat and a half (a beat skipped) if longer. */
export const STOP_MS = 1000;
export const metronomeStopMs = (bpm: number) => Math.max(STOP_MS, 1.5 * (60_000 / bpm));

export const TEMPO_MIN = 30;
export const TEMPO_MAX = 240;
export const TEMPO_STEP = 5;
export const DEFAULT_TEMPO = 60;
/** A metronome attempt passes with this share of moves on a beat and no beat without one. */
export const PASS_ON_BEAT = 0.9;

const AXIS: Record<Face, number> = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };

/** The quarters as moves, on the page's clock. */
export function drillMoves(quarters: readonly TimedQuarter[]): DrillMove[] {
  if (quarters.length === 0) return [];
  const offset = Math.min(...quarters.map((q) => q.hostTime - q.cubeTime));
  const moves: DrillMove[] = [];
  let lastAxis = -1;
  quarters.forEach((q, i) => {
    const t = q.cubeTime + offset;
    const last = moves[moves.length - 1];
    if (last && AXIS[q.face] === lastAxis && t - last.end <= MOVE_JOIN_MS) Object.assign(last, { end: t, last: i });
    else moves.push({ at: t, end: t, first: i, last: i });
    lastAxis = AXIS[q.face];
  });
  return moves;
}

/** How far from its beat a move may be (ms), for a tempo and a cube with or without a clock. */
export function beatTolerance(bpm: number, cubeClock: boolean): number {
  const period = 60_000 / bpm;
  return Math.round(cubeClock ? Math.min(150, period * 0.2) : Math.min(250, period * 0.3));
}

export interface Stop { from: number; to: number }

export interface LookaheadReading {
  /** First move to last, ms. */
  ms: number;
  moveCount: number;
  tps: number;
  /** Gaps of a stop's length or more between one move's end and the next one's start. */
  stops: Stop[];
  /** The longest gap between moves, ms. */
  longestGapMs: number;
}

export interface MetronomeReading extends LookaheadReading {
  bpm: number;
  toleranceMs: number;
  /** The beats from the first move's to the last's, page clock. */
  beats: number[];
  /** Per move: on a beat or not. */
  onBeat: boolean[];
  /** Per beat: no move on it. */
  missed: boolean[];
  /** Share of the moves on a beat, 0 to 1. */
  onBeatShare: number;
  missedCount: number;
  passed: boolean;
}

export function readLookahead(moves: readonly DrillMove[], stopMs = STOP_MS): LookaheadReading {
  const ms = moves.length ? moves[moves.length - 1].end - moves[0].at : 0;
  const stops: Stop[] = [];
  let longestGapMs = 0;
  for (let i = 1; i < moves.length; i++) {
    const gap = moves[i].at - moves[i - 1].end;
    longestGapMs = Math.max(longestGapMs, gap);
    if (gap >= stopMs) stops.push({ from: moves[i - 1].end, to: moves[i].at });
  }
  return { ms, moveCount: moves.length, tps: ms > 0 ? moves.length / (ms / 1000) : 0, stops, longestGapMs };
}

/**
 * The moves against the beats the metronome gave (page clock). Beats
 * count from the one nearest the first move to the one nearest the last:
 * a move is on a beat when within the tolerance of one, and each beat
 * between wants a move (one taken by an earlier move does not count
 * again).
 */
export function readMetronome(moves: readonly DrillMove[], beatTimes: readonly number[], bpm: number, cubeClock: boolean): MetronomeReading {
  const base = readLookahead(moves, metronomeStopMs(bpm));
  const toleranceMs = beatTolerance(bpm, cubeClock);
  if (moves.length === 0 || beatTimes.length === 0) {
    return { ...base, bpm, toleranceMs, beats: [], onBeat: [], missed: [], onBeatShare: 0, missedCount: 0, passed: false };
  }
  const nearest = (t: number) => beatTimes.reduce((best, b, i) => (Math.abs(b - t) < Math.abs(beatTimes[best] - t) ? i : best), 0);
  const first = nearest(moves[0].at);
  const last = nearest(moves[moves.length - 1].at);
  const beats = beatTimes.slice(first, last + 1);
  const taken = beats.map(() => false);
  const onBeat = moves.map((move) => {
    let k = -1;
    beats.forEach((b, i) => {
      if (!taken[i] && Math.abs(b - move.at) <= toleranceMs && (k < 0 || Math.abs(b - move.at) < Math.abs(beats[k] - move.at))) k = i;
    });
    if (k < 0) return false;
    taken[k] = true;
    return true;
  });
  const missed = taken.map((t) => !t);
  const onBeatShare = onBeat.filter(Boolean).length / moves.length;
  const missedCount = missed.filter(Boolean).length;
  return {
    ...base, bpm, toleranceMs, beats, onBeat, missed, onBeatShare, missedCount,
    passed: onBeatShare >= PASS_ON_BEAT && missedCount === 0,
  };
}

export const clampTempo = (bpm: number) => Math.min(TEMPO_MAX, Math.max(TEMPO_MIN, Math.round(bpm / TEMPO_STEP) * TEMPO_STEP));
